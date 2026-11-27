// Santa Towing Document & Financial Records Management Storage (Supabase Postgres)
import { santaLogo } from '@/assets/images';
import { supabase, isSupabaseConfigured, ensureUuid, generateUuid, isValidUuid } from './supabase';
import { getCurrentUser, isAuthenticated } from './auth';
import {
  MAX_BACKUP_BYTES,
  safeJsonParse,
  sanitizeCsvCell,
  sanitizeHexColor,
  sanitizeImageUrl,
  sanitizeObjectTree,
} from './security';

export interface Customer {
  id: string;
  name: string;
  company?: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export type InvoiceStatus = 'Draft' | 'Issued' | 'Accepted' | 'Cancelled';

export interface CustomField {
  id: string;
  label: string;
  value: string;
  type?: 'text' | 'number' | 'date' | 'select' | 'textarea';
  options?: string[];
  section?: string;
  visible?: boolean;
}

export interface AdditionalCharge {
  id: string;
  label: string;
  amount: number;
  enabled?: boolean;
}

export interface CustomSection {
  id: string;
  title: string;
  content: string;
  visible?: boolean;
}

export interface ProFormaInvoice {
  id: string;
  docNumber: string; // e.g. PFI-202610-0001
  issueDate: string; // YYYY-MM-DD
  validUntil: string; // YYYY-MM-DD
  customerId?: string;
  customerName: string;
  customerCompany?: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string;
  items: InvoiceItem[];
  subtotal: number;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  discountAmount: number;
  taxRate: number; // e.g. 15 for 15% VAT
  taxAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentInstructions: string;
  termsAndConditions: string;
  notes?: string;
  status: InvoiceStatus;
  createdAt: string;
  updatedAt: string;
  // Customization & Form Settings
  docTitle?: string;
  taxEnabled?: boolean;
  taxLabel?: string;
  discountEnabled?: boolean;
  discountLabel?: string;
  shippingEnabled?: boolean;
  shippingLabel?: string;
  shippingAmount?: number;
  additionalCharges?: AdditionalCharge[];
  customFields?: CustomField[];
  customSections?: CustomSection[];
  hiddenFields?: string[];
  fieldLabels?: Record<string, string>;
  sectionTitles?: Record<string, string>;
  sectionOrder?: string[];
}

export type ReceiptStatus = 'Issued' | 'Corrected' | 'Cancelled';

export type PaymentMethod =
  | 'Cash'
  | 'Bank Transfer'
  | 'Mobile Money (MoMo)'
  | 'Cheque'
  | 'Credit/Debit Card'
  | 'Other';

export interface Receipt {
  id: string;
  receiptNumber: string; // e.g. REC-202610-0001
  receiptDate: string; // YYYY-MM-DD
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  amountReceived: number;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  invoiceTotal?: number;
  remainingBalance?: number;
  notes?: string;
  status: ReceiptStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentSettings {
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  phoneSecondary?: string;
  email: string;
  website: string;
  taxRegistrationNumber: string;
  logoUrl: string;
  primaryColor: string;
  currency: string;
  defaultValidityDays: number;
  defaultTaxRate: number;
  defaultPaymentInstructions: string;
  defaultTerms: string;
  defaultNotes: string;
  footerText: string;
}

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  action: 'create' | 'edit' | 'delete' | 'status_change' | 'duplicate' | 'export' | 'import';
  entityType: 'invoice' | 'receipt' | 'customer' | 'image' | 'settings';
  entityId: string;
  entityTitle: string;
  user: string;
  details: string;
}

export const DEFAULT_SETTINGS: DocumentSettings = {
  companyName: 'Santa Towing & Garage Services Ltd.',
  tagline: '24/7 Rapid Emergency Towing, Inter-City Haulage & Auto Garage',
  address: 'Spintex Road, Near Coca-Cola Roundabout, P.O. Box SK 450, Accra, Ghana',
  phone: '0244753849',
  phoneSecondary: '0501234567',
  email: 'dispatch@santatowing.com',
  website: 'www.santatowing.com',
  taxRegistrationNumber: 'P0028475910',
  logoUrl: santaLogo,
  primaryColor: '#015557',
  currency: 'GH₵',
  defaultValidityDays: 14,
  defaultTaxRate: 15,
  defaultPaymentInstructions:
    '1. MTN Mobile Money (Merchant ID): 0244753849 (Santa Towing & Garage Services)\n2. Ecobank Ghana: Account No: 1441002384920, Spintex Branch\n3. Cash payments accepted with verified stamped receipt.',
  defaultTerms:
    '1. This Pro Forma Invoice is valid for 14 calendar days from the date of issue.\n2. Roadside dispatch commences upon confirmed payment or purchase order acceptance.\n3. Fuel surcharges or statutory toll fees outside Greater Accra are included where itemized.\n4. Santa Towing warrants vehicle handling with comprehensive recovery insurance.',
  defaultNotes:
    'Thank you for trusting Santa Towing & Garage Services. For urgent dispatch updates, contact our 24/7 hotline at 0244753849.',
  footerText: 'Santa Towing & Garage Services Ltd. • Licensed Automobile Towing & Recovery Fleet • Accra, Ghana',
};

// Reactive In-Memory Caches synchronized with Supabase
type DocumentListener = () => void;
const listeners = new Set<DocumentListener>();

let settingsCache: DocumentSettings = { ...DEFAULT_SETTINGS };
let customersCache: Customer[] = [];
let invoicesCache: ProFormaInvoice[] = [];
let receiptsCache: Receipt[] = [];
let logsCache: ActivityLogItem[] = [];
let documentsHydrated = false;

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.error('[documentStorage] Listener error:', err);
    }
  });
}

export function subscribeToDocuments(listener: DocumentListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isDocumentsHydrated(): boolean {
  return documentsHydrated;
}

export function clearDocumentsCache(): void {
  settingsCache = { ...DEFAULT_SETTINGS };
  customersCache = [];
  invoicesCache = [];
  receiptsCache = [];
  logsCache = [];
  documentsHydrated = false;
  notifyListeners();
}

// ----------------------------------------------------------------------------
// Row Mappers (snake_case <-> camelCase)
// ----------------------------------------------------------------------------
function mapCustomerFromDb(row: any): Customer {
  return {
    id: row.id,
    name: row.name,
    company: row.company ?? undefined,
    phone: row.phone,
    email: row.email ?? undefined,
    address: row.address ?? undefined,
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvoiceItemFromDb(row: any): InvoiceItem {
  return {
    id: row.id,
    description: row.description,
    quantity: Number(row.quantity) || 0,
    unitPrice: Number(row.unit_price) || 0,
    total: Number(row.total) || 0,
  };
}

function mapInvoiceFromDb(row: any, itemsByInvoiceId: Map<string, InvoiceItem[]>): ProFormaInvoice {
  return {
    id: row.id,
    docNumber: row.doc_number,
    issueDate: row.issue_date,
    validUntil: row.valid_until,
    customerId: row.customer_id ?? undefined,
    customerName: row.customer_name,
    customerCompany: row.customer_company ?? undefined,
    customerPhone: row.customer_phone,
    customerEmail: row.customer_email ?? undefined,
    customerAddress: row.customer_address ?? undefined,
    items: itemsByInvoiceId.get(row.id) || [],
    subtotal: Number(row.subtotal) || 0,
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percentage',
    discountValue: Number(row.discount_value) || 0,
    discountAmount: Number(row.discount_amount) || 0,
    taxRate: Number(row.tax_rate) || 0,
    taxAmount: Number(row.tax_amount) || 0,
    grandTotal: Number(row.grand_total) || 0,
    amountPaid: Number(row.amount_paid) || 0,
    balanceDue: Number(row.balance_due) || 0,
    shippingAmount: Number(row.shipping_amount) || 0,
    paymentInstructions: row.payment_instructions || '',
    termsAndConditions: row.terms_and_conditions || '',
    notes: row.notes ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    docTitle: row.doc_title ?? undefined,
    taxEnabled: row.tax_enabled ?? true,
    taxLabel: row.tax_label ?? undefined,
    discountEnabled: row.discount_enabled ?? true,
    discountLabel: row.discount_label ?? undefined,
    shippingEnabled: row.shipping_enabled ?? false,
    shippingLabel: row.shipping_label ?? undefined,
    additionalCharges: Array.isArray(row.additional_charges) ? row.additional_charges : [],
    customFields: Array.isArray(row.custom_fields) ? row.custom_fields : [],
    customSections: Array.isArray(row.custom_sections) ? row.custom_sections : [],
    hiddenFields: Array.isArray(row.hidden_fields) ? row.hidden_fields : [],
    fieldLabels: row.field_labels && typeof row.field_labels === 'object' ? row.field_labels : {},
    sectionTitles: row.section_titles && typeof row.section_titles === 'object' ? row.section_titles : {},
    sectionOrder: Array.isArray(row.section_order) ? row.section_order : [],
  };
}

function mapReceiptFromDb(row: any): Receipt {
  return {
    id: row.id,
    receiptNumber: row.receipt_number,
    receiptDate: row.receipt_date,
    customerId: row.customer_id ?? undefined,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerEmail: row.customer_email ?? undefined,
    customerAddress: row.customer_address ?? undefined,
    invoiceId: row.invoice_id ?? undefined,
    invoiceNumber: row.invoice_number ?? undefined,
    amountReceived: Number(row.amount_received) || 0,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference || '',
    invoiceTotal: row.invoice_total !== null && row.invoice_total !== undefined ? Number(row.invoice_total) : undefined,
    remainingBalance: row.remaining_balance !== null && row.remaining_balance !== undefined ? Number(row.remaining_balance) : undefined,
    notes: row.notes ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSettingsFromDb(row: any): DocumentSettings {
  return {
    companyName: row.company_name || DEFAULT_SETTINGS.companyName,
    tagline: row.tagline || DEFAULT_SETTINGS.tagline,
    address: row.address || DEFAULT_SETTINGS.address,
    phone: row.phone || DEFAULT_SETTINGS.phone,
    phoneSecondary: row.phone_secondary ?? DEFAULT_SETTINGS.phoneSecondary,
    email: row.email || DEFAULT_SETTINGS.email,
    website: row.website || DEFAULT_SETTINGS.website,
    taxRegistrationNumber: row.tax_registration_number || DEFAULT_SETTINGS.taxRegistrationNumber,
    logoUrl: row.logo_url ? sanitizeImageUrl(row.logo_url, DEFAULT_SETTINGS.logoUrl) : DEFAULT_SETTINGS.logoUrl,
    primaryColor: sanitizeHexColor(row.primary_color, DEFAULT_SETTINGS.primaryColor),
    currency: row.currency || DEFAULT_SETTINGS.currency,
    defaultValidityDays: Number(row.default_validity_days) || DEFAULT_SETTINGS.defaultValidityDays,
    defaultTaxRate: Number(row.default_tax_rate ?? DEFAULT_SETTINGS.defaultTaxRate),
    defaultPaymentInstructions: row.default_payment_instructions || DEFAULT_SETTINGS.defaultPaymentInstructions,
    defaultTerms: row.default_terms || DEFAULT_SETTINGS.defaultTerms,
    defaultNotes: row.default_notes || DEFAULT_SETTINGS.defaultNotes,
    footerText: row.footer_text || DEFAULT_SETTINGS.footerText,
  };
}

function mapLogFromDb(row: any): ActivityLogItem {
  return {
    id: row.id,
    timestamp: row.created_at,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityTitle: row.entity_title,
    user: row.user_name || 'Staff',
    details: row.details || '',
  };
}

/**
 * Hydrates customers, invoices, invoice_items, receipts, document_settings, and activity_logs
 * from Supabase for authenticated active staff/admins.
 */
export async function hydrateDocumentsFromSupabase(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated()) {
    return;
  }

  try {
    const [custRes, invRes, itemsRes, recRes, settingsRes, logsRes] = await Promise.all([
      supabase.from('customers').select('*').order('created_at', { ascending: false }),
      supabase.from('invoices').select('*').order('created_at', { ascending: false }),
      supabase.from('invoice_items').select('*').order('position', { ascending: true }),
      supabase.from('receipts').select('*').order('created_at', { ascending: false }),
      supabase.from('document_settings').select('*').eq('id', true).maybeSingle(),
      supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(200),
    ]);

    if (!custRes.error && custRes.data) {
      customersCache = custRes.data.map(mapCustomerFromDb);
    }

    const itemsByInvoice = new Map<string, InvoiceItem[]>();
    if (!itemsRes.error && itemsRes.data) {
      for (const row of itemsRes.data) {
        const list = itemsByInvoice.get(row.invoice_id) || [];
        list.push(mapInvoiceItemFromDb(row));
        itemsByInvoice.set(row.invoice_id, list);
      }
    }

    if (!invRes.error && invRes.data) {
      invoicesCache = invRes.data.map((row: any) => mapInvoiceFromDb(row, itemsByInvoice));
    }

    if (!recRes.error && recRes.data) {
      receiptsCache = recRes.data.map(mapReceiptFromDb);
    }

    if (!settingsRes.error && settingsRes.data) {
      settingsCache = mapSettingsFromDb(settingsRes.data);
    }

    if (!logsRes.error && logsRes.data) {
      logsCache = logsRes.data.map(mapLogFromDb);
    }

    documentsHydrated = true;
    notifyListeners();
  } catch (err) {
    console.warn('[documentStorage] Failed to hydrate from Supabase:', err);
  }
}

// ----------------------------------------------------------------------------
// Calculation Helper
// ----------------------------------------------------------------------------
export function calculateInvoiceTotals(
  items: InvoiceItem[],
  discountType: 'percentage' | 'fixed',
  discountValue: number,
  taxRate: number,
  taxEnabled: boolean = true,
  discountEnabled: boolean = true,
  shippingAmount: number = 0,
  additionalCharges: { amount: number; enabled?: boolean }[] = []
) {
  const subtotal = items.reduce((sum, item) => sum + (Number(item.quantity) * Number(item.unitPrice) || 0), 0);

  let discountAmount = 0;
  if (discountEnabled) {
    if (discountType === 'percentage') {
      discountAmount = (subtotal * Math.max(0, Math.min(100, Number(discountValue) || 0))) / 100;
    } else {
      discountAmount = Math.max(0, Math.min(subtotal, Number(discountValue) || 0));
    }
  }

  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const taxAmount = taxEnabled ? (taxableAmount * Math.max(0, Number(taxRate) || 0)) / 100 : 0;

  const additionalChargesTotal = additionalCharges
    .filter((c) => c.enabled !== false)
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

  const shipping = Number(shippingAmount) || 0;
  const grandTotal = Math.round((taxableAmount + taxAmount + shipping + additionalChargesTotal) * 100) / 100;

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    discountAmount: Math.round(discountAmount * 100) / 100,
    taxAmount: Math.round(taxAmount * 100) / 100,
    shippingAmount: Math.round(shipping * 100) / 100,
    additionalChargesTotal: Math.round(additionalChargesTotal * 100) / 100,
    grandTotal,
  };
}

// ----------------------------------------------------------------------------
// Document Settings
// ----------------------------------------------------------------------------
export function getStoredSettings(): DocumentSettings {
  return settingsCache;
}

export function saveStoredSettings(settings: DocumentSettings): void {
  const sanitized = sanitizeObjectTree(settings);
  settingsCache = sanitized;
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated()) {
    void supabase
      .from('document_settings')
      .upsert(
        {
          id: true,
          company_name: sanitized.companyName,
          tagline: sanitized.tagline,
          address: sanitized.address,
          phone: sanitized.phone,
          phone_secondary: sanitized.phoneSecondary || null,
          email: sanitized.email,
          website: sanitized.website,
          tax_registration_number: sanitized.taxRegistrationNumber,
          logo_url: sanitized.logoUrl || '',
          primary_color: sanitized.primaryColor,
          currency: sanitized.currency,
          default_validity_days: sanitized.defaultValidityDays,
          default_tax_rate: sanitized.defaultTaxRate,
          default_payment_instructions: sanitized.defaultPaymentInstructions,
          default_terms: sanitized.defaultTerms,
          default_notes: sanitized.defaultNotes,
          footer_text: sanitized.footerText,
        },
        { onConflict: 'id' }
      )
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to save settings:', error.message);
      });
  }

  addActivityLog('edit', 'settings', 'settings', 'Document Settings', 'Updated company profile, billing terms, and branding');
}

// ----------------------------------------------------------------------------
// Customers
// ----------------------------------------------------------------------------
export function getStoredCustomers(): Customer[] {
  return customersCache;
}

export function saveCustomer(
  customerData: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Customer {
  const now = new Date().toISOString();

  if (existingId) {
    const idx = customersCache.findIndex((c) => c.id === existingId);
    if (idx !== -1) {
      const updated: Customer = {
        ...customersCache[idx],
        ...customerData,
        updatedAt: now,
      };
      customersCache = customersCache.map((c) => (c.id === existingId ? updated : c));
      notifyListeners();

      if (isSupabaseConfigured() && supabase && isAuthenticated()) {
        void supabase
          .from('customers')
          .update({
            name: updated.name,
            company: updated.company || null,
            phone: updated.phone,
            email: updated.email || null,
            address: updated.address || null,
            notes: updated.notes || null,
          })
          .eq('id', updated.id)
          .then(({ error }) => {
            if (error) console.error('[documentStorage] Failed to update customer:', error.message);
          });
      }

      addActivityLog('edit', 'customer', updated.id, updated.name, `Updated customer profile (${updated.phone})`);
      return updated;
    }
  }

  const newCustomer: Customer = {
    ...customerData,
    id: generateUuid(),
    createdAt: now,
    updatedAt: now,
  };
  customersCache = [newCustomer, ...customersCache];
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated()) {
    void supabase
      .from('customers')
      .insert({
        id: newCustomer.id,
        name: newCustomer.name,
        company: newCustomer.company || null,
        phone: newCustomer.phone,
        email: newCustomer.email || null,
        address: newCustomer.address || null,
        notes: newCustomer.notes || null,
      })
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to insert customer:', error.message);
      });
  }

  addActivityLog('create', 'customer', newCustomer.id, newCustomer.name, `Added new customer (${newCustomer.phone})`);
  return newCustomer;
}

export function deleteCustomer(id: string): { success: boolean; message?: string } {
  const hasLinkedInvoice = invoicesCache.some((inv) => inv.customerId === id);
  if (hasLinkedInvoice) {
    return {
      success: false,
      message: 'Cannot delete customer because active pro forma invoices or receipts are linked to this profile.',
    };
  }

  const target = customersCache.find((c) => c.id === id);
  customersCache = customersCache.filter((c) => c.id !== id);
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated() && isValidUuid(id)) {
    void supabase
      .from('customers')
      .delete()
      .eq('id', id)
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to delete customer:', error.message);
      });
  }

  if (target) {
    addActivityLog('delete', 'customer', id, target.name, 'Removed customer profile');
  }
  return { success: true };
}

// ----------------------------------------------------------------------------
// Pro Forma Invoices & Line Items
// ----------------------------------------------------------------------------
export function getStoredInvoices(): ProFormaInvoice[] {
  return invoicesCache;
}

export function generateDocNumber(prefix: 'PFI' | 'REC'): string {
  const d = new Date();
  const yearMonth = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const prefixFull = `${prefix}-${yearMonth}-`;

  if (prefix === 'PFI') {
    const maxNum = invoicesCache.reduce((max, i) => {
      if (!i.docNumber.startsWith(prefixFull)) return max;
      const parsed = parseInt(i.docNumber.slice(prefixFull.length), 10);
      return Number.isFinite(parsed) && parsed > max ? parsed : max;
    }, 0);
    return `${prefixFull}${String(maxNum + 1).padStart(4, '0')}`;
  } else {
    const maxNum = receiptsCache.reduce((max, r) => {
      if (!r.receiptNumber.startsWith(prefixFull)) return max;
      const parsed = parseInt(r.receiptNumber.slice(prefixFull.length), 10);
      return Number.isFinite(parsed) && parsed > max ? parsed : max;
    }, 0);
    return `${prefixFull}${String(maxNum + 1).padStart(4, '0')}`;
  }
}

async function persistInvoiceToSupabase(invoice: ProFormaInvoice): Promise<void> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated()) return;

  const row = {
    id: invoice.id,
    doc_number: invoice.docNumber,
    issue_date: invoice.issueDate,
    valid_until: invoice.validUntil,
    customer_id: invoice.customerId && isValidUuid(invoice.customerId) ? invoice.customerId : null,
    customer_name: invoice.customerName,
    customer_company: invoice.customerCompany || null,
    customer_phone: invoice.customerPhone,
    customer_email: invoice.customerEmail || null,
    customer_address: invoice.customerAddress || null,
    subtotal: invoice.subtotal,
    discount_type: invoice.discountType,
    discount_value: invoice.discountValue,
    discount_amount: invoice.discountAmount,
    tax_rate: invoice.taxRate,
    tax_amount: invoice.taxAmount,
    grand_total: invoice.grandTotal,
    amount_paid: invoice.amountPaid,
    balance_due: invoice.balanceDue,
    shipping_amount: invoice.shippingAmount || 0,
    payment_instructions: invoice.paymentInstructions || '',
    terms_and_conditions: invoice.termsAndConditions || '',
    notes: invoice.notes || null,
    status: invoice.status,
    doc_title: invoice.docTitle || null,
    tax_enabled: invoice.taxEnabled ?? true,
    tax_label: invoice.taxLabel || null,
    discount_enabled: invoice.discountEnabled ?? true,
    discount_label: invoice.discountLabel || null,
    shipping_enabled: invoice.shippingEnabled ?? false,
    shipping_label: invoice.shippingLabel || null,
    additional_charges: invoice.additionalCharges || [],
    custom_fields: invoice.customFields || [],
    custom_sections: invoice.customSections || [],
    hidden_fields: invoice.hiddenFields || [],
    field_labels: invoice.fieldLabels || {},
    section_titles: invoice.sectionTitles || {},
    section_order: invoice.sectionOrder || [],
  };

  const { error: invErr } = await supabase.from('invoices').upsert(row, { onConflict: 'id' });
  if (invErr) {
    console.error('[documentStorage] Failed to save invoice:', invErr.message);
    return;
  }

  const { error: delErr } = await supabase.from('invoice_items').delete().eq('invoice_id', invoice.id);
  if (delErr) {
    console.error('[documentStorage] Failed to replace invoice items:', delErr.message);
    return;
  }

  if (invoice.items.length > 0) {
    const itemRows = invoice.items.map((it, idx) => ({
      id: ensureUuid(it.id),
      invoice_id: invoice.id,
      position: idx,
      description: it.description,
      quantity: it.quantity,
      unit_price: it.unitPrice,
      total: it.total,
    }));
    const { error: itemsErr } = await supabase.from('invoice_items').insert(itemRows);
    if (itemsErr) {
      console.error('[documentStorage] Failed to insert invoice items:', itemsErr.message);
    }
  }
}

export function saveInvoice(invoice: ProFormaInvoice): ProFormaInvoice {
  const now = new Date().toISOString();
  const existingIdx = invoicesCache.findIndex((i) => i.id === invoice.id);
  const resolvedId = ensureUuid(invoice.id);

  const normalizedItems = (invoice.items || []).map((it) => ({
    ...it,
    id: ensureUuid(it.id),
  }));

  if (existingIdx !== -1) {
    const updated: ProFormaInvoice = {
      ...invoice,
      id: resolvedId,
      items: normalizedItems,
      updatedAt: now,
    };
    invoicesCache = invoicesCache.map((i, idx) => (idx === existingIdx ? updated : i));
    notifyListeners();
    void persistInvoiceToSupabase(updated);
    addActivityLog(
      'edit',
      'invoice',
      updated.id,
      updated.docNumber,
      `Updated invoice for ${updated.customerName} (Total: GH₵ ${updated.grandTotal.toFixed(2)})`
    );
    return updated;
  } else {
    const newInvoice: ProFormaInvoice = {
      ...invoice,
      id: resolvedId,
      items: normalizedItems,
      createdAt: now,
      updatedAt: now,
    };
    invoicesCache = [newInvoice, ...invoicesCache];
    notifyListeners();
    void persistInvoiceToSupabase(newInvoice);
    addActivityLog(
      'create',
      'invoice',
      newInvoice.id,
      newInvoice.docNumber,
      `Generated Pro Forma Invoice for ${newInvoice.customerName} (Total: GH₵ ${newInvoice.grandTotal.toFixed(2)})`
    );
    return newInvoice;
  }
}

export function deleteInvoice(id: string): { success: boolean; message?: string } {
  const hasLinkedReceipt = receiptsCache.some((r) => r.invoiceId === id);
  if (hasLinkedReceipt) {
    return {
      success: false,
      message: 'Cannot delete invoice because official receipts are linked to it. Please cancel or reassign the receipts first.',
    };
  }

  const target = invoicesCache.find((i) => i.id === id);
  invoicesCache = invoicesCache.filter((i) => i.id !== id);
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated() && isValidUuid(id)) {
    void supabase
      .from('invoices')
      .delete()
      .eq('id', id)
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to delete invoice:', error.message);
      });
  }

  if (target) {
    addActivityLog('delete', 'invoice', id, target.docNumber, `Deleted invoice for ${target.customerName}`);
  }
  return { success: true };
}

export function duplicateInvoice(id: string): ProFormaInvoice | null {
  const original = invoicesCache.find((i) => i.id === id);
  if (!original) return null;

  const newDocNumber = generateDocNumber('PFI');
  const now = new Date();
  const issueDate = now.toISOString().split('T')[0];
  const validUntil = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const duplicated: ProFormaInvoice = {
    ...original,
    id: generateUuid(),
    docNumber: newDocNumber,
    issueDate,
    validUntil,
    amountPaid: 0,
    balanceDue: original.grandTotal,
    status: 'Draft',
    items: original.items.map((it) => ({ ...it, id: generateUuid() })),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  invoicesCache = [duplicated, ...invoicesCache];
  notifyListeners();
  void persistInvoiceToSupabase(duplicated);
  addActivityLog('duplicate', 'invoice', duplicated.id, duplicated.docNumber, `Duplicated from ${original.docNumber}`);
  return duplicated;
}

export function updateInvoiceStatus(id: string, status: InvoiceStatus): void {
  const idx = invoicesCache.findIndex((i) => i.id === id);
  if (idx === -1) return;

  const prevStatus = invoicesCache[idx].status;
  const updated = { ...invoicesCache[idx], status, updatedAt: new Date().toISOString() };
  invoicesCache = invoicesCache.map((i) => (i.id === id ? updated : i));
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated() && isValidUuid(id)) {
    void supabase
      .from('invoices')
      .update({ status })
      .eq('id', id)
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to update invoice status:', error.message);
      });
  }

  addActivityLog('status_change', 'invoice', id, updated.docNumber, `Status changed from ${prevStatus} to ${status}`);
}

// ----------------------------------------------------------------------------
// Receipts
// ----------------------------------------------------------------------------
export function getStoredReceipts(): Receipt[] {
  return receiptsCache;
}

export function recalculateInvoicePayments(invoiceId?: string): void {
  if (!invoiceId) return;
  const invIdx = invoicesCache.findIndex((i) => i.id === invoiceId);
  if (invIdx === -1) return;

  const validReceipts = receiptsCache.filter(
    (r) => r.invoiceId === invoiceId && r.status !== 'Cancelled'
  );
  const totalPaid = Math.round(validReceipts.reduce((sum, r) => sum + Number(r.amountReceived || 0), 0) * 100) / 100;
  const balanceDue = Math.round(Math.max(0, invoicesCache[invIdx].grandTotal - totalPaid) * 100) / 100;
  const nextStatus =
    balanceDue === 0 && invoicesCache[invIdx].status === 'Issued'
      ? 'Accepted'
      : invoicesCache[invIdx].status;

  const updatedInv: ProFormaInvoice = {
    ...invoicesCache[invIdx],
    amountPaid: totalPaid,
    balanceDue,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };

  invoicesCache = invoicesCache.map((i) => (i.id === invoiceId ? updatedInv : i));
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated() && isValidUuid(invoiceId)) {
    void supabase
      .from('invoices')
      .update({
        amount_paid: totalPaid,
        balance_due: balanceDue,
        status: nextStatus,
      })
      .eq('id', invoiceId)
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to recalculate invoice payments:', error.message);
      });
  }
}

async function persistReceiptToSupabase(receipt: Receipt): Promise<void> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated()) return;

  const row = {
    id: receipt.id,
    receipt_number: receipt.receiptNumber,
    receipt_date: receipt.receiptDate,
    customer_id: receipt.customerId && isValidUuid(receipt.customerId) ? receipt.customerId : null,
    customer_name: receipt.customerName,
    customer_phone: receipt.customerPhone,
    customer_email: receipt.customerEmail || null,
    customer_address: receipt.customerAddress || null,
    invoice_id: receipt.invoiceId && isValidUuid(receipt.invoiceId) ? receipt.invoiceId : null,
    invoice_number: receipt.invoiceNumber || null,
    amount_received: receipt.amountReceived,
    payment_method: receipt.paymentMethod,
    payment_reference: receipt.paymentReference || '',
    invoice_total: receipt.invoiceTotal ?? null,
    remaining_balance: receipt.remainingBalance ?? null,
    notes: receipt.notes || null,
    status: receipt.status,
  };

  const { error } = await supabase.from('receipts').upsert(row, { onConflict: 'id' });
  if (error) {
    console.error('[documentStorage] Failed to save receipt:', error.message);
  }
}

export function saveReceipt(receipt: Receipt): Receipt {
  const now = new Date().toISOString();
  const idx = receiptsCache.findIndex((r) => r.id === receipt.id);
  const resolvedId = ensureUuid(receipt.id);

  if (idx !== -1) {
    const updated: Receipt = { ...receipt, id: resolvedId, updatedAt: now };
    receiptsCache = receiptsCache.map((r, i) => (i === idx ? updated : r));
    recalculateInvoicePayments(updated.invoiceId);
    notifyListeners();
    void persistReceiptToSupabase(updated);
    addActivityLog(
      'edit',
      'receipt',
      updated.id,
      updated.receiptNumber,
      `Updated receipt for ${updated.customerName} (GH₵ ${updated.amountReceived.toFixed(2)})`
    );
    return updated;
  } else {
    const newReceipt: Receipt = { ...receipt, id: resolvedId, createdAt: now, updatedAt: now };
    receiptsCache = [newReceipt, ...receiptsCache];
    recalculateInvoicePayments(newReceipt.invoiceId);
    notifyListeners();
    void persistReceiptToSupabase(newReceipt);
    addActivityLog(
      'create',
      'receipt',
      newReceipt.id,
      newReceipt.receiptNumber,
      `Issued Official Receipt for ${newReceipt.customerName} (GH₵ ${newReceipt.amountReceived.toFixed(2)})`
    );
    return newReceipt;
  }
}

export function deleteReceipt(id: string): { success: boolean } {
  const target = receiptsCache.find((r) => r.id === id);
  receiptsCache = receiptsCache.filter((r) => r.id !== id);
  if (target) {
    recalculateInvoicePayments(target.invoiceId);
  }
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated() && isValidUuid(id)) {
    void supabase
      .from('receipts')
      .delete()
      .eq('id', id)
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to delete receipt:', error.message);
      });
  }

  if (target) {
    addActivityLog('delete', 'receipt', id, target.receiptNumber, `Deleted receipt for ${target.customerName}`);
  }
  return { success: true };
}

// ----------------------------------------------------------------------------
// Activity Logs
// ----------------------------------------------------------------------------
export function getStoredActivityLogs(): ActivityLogItem[] {
  return logsCache;
}

export function addActivityLog(
  action: ActivityLogItem['action'],
  entityType: ActivityLogItem['entityType'],
  entityId: string,
  entityTitle: string,
  details: string
): void {
  const user = getCurrentUser();
  const userName = user?.name || user?.email || 'Admin Manager';
  const id = generateUuid();
  const timestamp = new Date().toISOString();

  const newLog: ActivityLogItem = {
    id,
    timestamp,
    action,
    entityType,
    entityId,
    entityTitle,
    user: userName,
    details,
  };

  logsCache = [newLog, ...logsCache].slice(0, 200);
  notifyListeners();

  if (isSupabaseConfigured() && supabase && isAuthenticated()) {
    void supabase
      .from('activity_logs')
      .insert({
        id,
        action,
        entity_type: entityType,
        entity_id: String(entityId),
        entity_title: entityTitle,
        user_name: userName,
        details,
      })
      .then(({ error }) => {
        if (error) console.error('[documentStorage] Failed to insert activity log:', error.message);
      });
  }
}

// ----------------------------------------------------------------------------
// Financial Statistics Summary
// ----------------------------------------------------------------------------
export function getFinancialOverviewStats() {
  const invoices = invoicesCache;
  const receipts = receiptsCache;

  const totalInvoiced = invoices.reduce((sum, inv) => sum + (inv.status !== 'Cancelled' ? inv.grandTotal : 0), 0);
  const totalPaid = receipts.reduce((sum, rec) => sum + (rec.status !== 'Cancelled' ? rec.amountReceived : 0), 0);
  const outstandingBalance = Math.max(0, totalInvoiced - totalPaid);

  const statusCounts = {
    Draft: invoices.filter((i) => i.status === 'Draft').length,
    Issued: invoices.filter((i) => i.status === 'Issued').length,
    Accepted: invoices.filter((i) => i.status === 'Accepted').length,
    Cancelled: invoices.filter((i) => i.status === 'Cancelled').length,
  };

  const receiptsCount = receipts.filter((r) => r.status === 'Issued').length;

  return {
    totalInvoices: invoices.length,
    totalInvoiced,
    totalPaid,
    outstandingBalance,
    statusCounts,
    receiptsCount,
  };
}

// ----------------------------------------------------------------------------
// CSV Export Utilities
// ----------------------------------------------------------------------------
function escapeCsvCell(val: string | number | undefined | null): string {
  return sanitizeCsvCell(val);
}

export function exportInvoicesToCsv(): void {
  const invoices = invoicesCache;
  const headers = [
    'Document Number',
    'Issue Date',
    'Valid Until',
    'Customer Name',
    'Customer Company',
    'Customer Phone',
    'Customer Email',
    'Customer Address',
    'Items Summary',
    'Subtotal (GHS)',
    'Discount (GHS)',
    'Tax (GHS)',
    'Grand Total (GHS)',
    'Amount Paid (GHS)',
    'Balance Due (GHS)',
    'Status',
  ];

  const rows = invoices.map((inv) => [
    escapeCsvCell(inv.docNumber),
    escapeCsvCell(inv.issueDate),
    escapeCsvCell(inv.validUntil),
    escapeCsvCell(inv.customerName),
    escapeCsvCell(inv.customerCompany || ''),
    escapeCsvCell(inv.customerPhone),
    escapeCsvCell(inv.customerEmail || ''),
    escapeCsvCell(inv.customerAddress || ''),
    escapeCsvCell(inv.items.map((it) => `${it.quantity}x ${it.description}`).join('; ')),
    escapeCsvCell(inv.subtotal.toFixed(2)),
    escapeCsvCell(inv.discountAmount.toFixed(2)),
    escapeCsvCell(inv.taxAmount.toFixed(2)),
    escapeCsvCell(inv.grandTotal.toFixed(2)),
    escapeCsvCell(inv.amountPaid.toFixed(2)),
    escapeCsvCell(inv.balanceDue.toFixed(2)),
    escapeCsvCell(inv.status),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  downloadBlob(csvContent, `santa-invoices-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
  addActivityLog('export', 'invoice', 'csv', 'Invoices CSV Export', `Exported ${invoices.length} invoices to CSV`);
}

export function exportReceiptsToCsv(): void {
  const receipts = receiptsCache;
  const headers = [
    'Receipt Number',
    'Receipt Date',
    'Customer Name',
    'Customer Phone',
    'Customer Email',
    'Linked Invoice',
    'Amount Received (GHS)',
    'Payment Method',
    'Payment Reference',
    'Remaining Balance (GHS)',
    'Notes',
    'Status',
  ];

  const rows = receipts.map((rec) => [
    escapeCsvCell(rec.receiptNumber),
    escapeCsvCell(rec.receiptDate),
    escapeCsvCell(rec.customerName),
    escapeCsvCell(rec.customerPhone),
    escapeCsvCell(rec.customerEmail || ''),
    escapeCsvCell(rec.invoiceNumber || 'N/A'),
    escapeCsvCell(rec.amountReceived.toFixed(2)),
    escapeCsvCell(rec.paymentMethod),
    escapeCsvCell(rec.paymentReference),
    escapeCsvCell(rec.remainingBalance !== undefined ? rec.remainingBalance.toFixed(2) : '0.00'),
    escapeCsvCell(rec.notes || ''),
    escapeCsvCell(rec.status),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  downloadBlob(csvContent, `santa-receipts-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
  addActivityLog('export', 'receipt', 'csv', 'Receipts CSV Export', `Exported ${receipts.length} receipts to CSV`);
}

export function exportCustomersToCsv(): void {
  const customers = customersCache;
  const headers = ['Customer ID', 'Name', 'Company', 'Phone', 'Email', 'Address', 'Notes', 'Created At'];

  const rows = customers.map((c) => [
    escapeCsvCell(c.id),
    escapeCsvCell(c.name),
    escapeCsvCell(c.company || ''),
    escapeCsvCell(c.phone),
    escapeCsvCell(c.email || ''),
    escapeCsvCell(c.address || ''),
    escapeCsvCell(c.notes || ''),
    escapeCsvCell(c.createdAt),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  downloadBlob(csvContent, `santa-customers-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
  addActivityLog('export', 'customer', 'csv', 'Customers CSV Export', `Exported ${customers.length} customers to CSV`);
}

// ----------------------------------------------------------------------------
// Full Backup & Restore
// ----------------------------------------------------------------------------
export interface FullDocumentBackup {
  version: string;
  exportedAt: string;
  source: string;
  settings: DocumentSettings;
  customers: Customer[];
  invoices: ProFormaInvoice[];
  receipts: Receipt[];
  activityLogs: ActivityLogItem[];
}

export function createFullBackupJson(): string {
  const backup: FullDocumentBackup = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    source: 'Santa Towing Administrative Management Suite',
    settings: settingsCache,
    customers: customersCache,
    invoices: invoicesCache,
    receipts: receiptsCache,
    activityLogs: logsCache,
  };
  return JSON.stringify(backup, null, 2);
}

export function downloadFullBackup(): void {
  const json = createFullBackupJson();
  const filename = `santa-towing-records-backup-${new Date().toISOString().split('T')[0]}.json`;
  downloadBlob(json, filename, 'application/json;charset=utf-8;');
  addActivityLog('export', 'settings', 'backup', 'System Backup', 'Downloaded full system JSON backup');
}

export function restoreFullBackup(jsonContent: string): {
  success: boolean;
  message: string;
  recordCounts?: { invoices: number; receipts: number; customers: number };
} {
  if (!jsonContent || jsonContent.length > MAX_BACKUP_BYTES) {
    return { success: false, message: 'Backup file is empty or exceeds the 5 MB maximum allowed size.' };
  }

  try {
    const data = safeJsonParse<FullDocumentBackup>(jsonContent, MAX_BACKUP_BYTES);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { success: false, message: 'Invalid backup file format.' };
    }
    if (!Array.isArray(data.invoices) || !Array.isArray(data.receipts) || !Array.isArray(data.customers)) {
      return { success: false, message: 'Invalid backup format: document entities must be arrays.' };
    }

    const isPlainObjList = (arr: unknown[]) =>
      arr.every((item) => item && typeof item === 'object' && !Array.isArray(item));

    if (!isPlainObjList(data.invoices) || !isPlainObjList(data.receipts) || !isPlainObjList(data.customers)) {
      return { success: false, message: 'Invalid backup format: corrupted record entries detected.' };
    }

    const customerIdMap = new Map<string, string>();
    const restoredCustomers: Customer[] = data.customers.map((c) => {
      const nextId = ensureUuid(c.id);
      if (c.id) customerIdMap.set(c.id, nextId);
      return { ...c, id: nextId };
    });

    const invoiceIdMap = new Map<string, string>();
    const restoredInvoices: ProFormaInvoice[] = data.invoices.map((inv) => {
      const nextId = ensureUuid(inv.id);
      if (inv.id) invoiceIdMap.set(inv.id, nextId);
      return {
        ...inv,
        id: nextId,
        customerId: inv.customerId ? customerIdMap.get(inv.customerId) || ensureUuid(inv.customerId) : undefined,
        items: Array.isArray(inv.items) ? inv.items.map((it) => ({ ...it, id: ensureUuid(it.id) })) : [],
      };
    });

    const restoredReceipts: Receipt[] = data.receipts.map((rec) => ({
      ...rec,
      id: ensureUuid(rec.id),
      customerId: rec.customerId ? customerIdMap.get(rec.customerId) || ensureUuid(rec.customerId) : undefined,
      invoiceId: rec.invoiceId ? invoiceIdMap.get(rec.invoiceId) || ensureUuid(rec.invoiceId) : undefined,
    }));

    customersCache = restoredCustomers;
    invoicesCache = restoredInvoices;
    receiptsCache = restoredReceipts;

    if (data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)) {
      const mergedSettings = sanitizeObjectTree({ ...DEFAULT_SETTINGS, ...data.settings });
      mergedSettings.logoUrl = sanitizeImageUrl(mergedSettings.logoUrl, DEFAULT_SETTINGS.logoUrl);
      mergedSettings.primaryColor = sanitizeHexColor(
        mergedSettings.primaryColor,
        DEFAULT_SETTINGS.primaryColor
      );
      saveStoredSettings(mergedSettings);
    }

    notifyListeners();

    if (isSupabaseConfigured() && supabase && isAuthenticated()) {
      void (async () => {
        if (restoredCustomers.length > 0) {
          await supabase.from('customers').upsert(
            restoredCustomers.map((c) => ({
              id: c.id,
              name: c.name,
              company: c.company || null,
              phone: c.phone,
              email: c.email || null,
              address: c.address || null,
              notes: c.notes || null,
            })),
            { onConflict: 'id' }
          );
        }
        for (const inv of restoredInvoices) {
          await persistInvoiceToSupabase(inv);
        }
        for (const rec of restoredReceipts) {
          await persistReceiptToSupabase(rec);
        }
      })();
    }

    addActivityLog(
      'import',
      'settings',
      'restore',
      'System Restore',
      `Restored ${restoredInvoices.length} invoices, ${restoredReceipts.length} receipts, and ${restoredCustomers.length} customers.`
    );

    return {
      success: true,
      message: 'System records restored successfully from backup file.',
      recordCounts: {
        invoices: restoredInvoices.length,
        receipts: restoredReceipts.length,
        customers: restoredCustomers.length,
      },
    };
  } catch {
    return { success: false, message: 'Failed to parse backup JSON file. Ensure it is a valid JSON export.' };
  }
}

function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}
