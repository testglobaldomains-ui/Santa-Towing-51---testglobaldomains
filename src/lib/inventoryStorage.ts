/**
 * Santa Towing - Inventory Supabase Storage Layer
 *
 * Persists and hydrates `cars`, `rentals`, `parts`, `gallery_items`, `faqs`,
 * and `careers` directly from their dedicated Supabase PostgreSQL tables.
 * Falls back to `DEFAULT_*` datasets when a table has not been populated yet.
 */

import { supabase, isSupabaseConfigured, ensureUuid, isValidUuid } from './supabase';
import {
  DEFAULT_CARS,
  DEFAULT_RENTALS,
  DEFAULT_PARTS,
  DEFAULT_GALLERY,
  DEFAULT_FAQS,
  DEFAULT_CAREERS,
  InventoryCar,
  InventoryRental,
  InventoryPart,
  InventoryGalleryItem,
  InventoryFaq,
  InventoryCareer,
  generateSlug,
} from '@/data/inventoryDefaults';
import { resolveAssetUrl } from '@/assets/images';

export type InventoryTabKey = 'cars' | 'rentals' | 'parts' | 'gallery' | 'faqs' | 'careers';

type InventoryListener = () => void;
const listeners = new Set<InventoryListener>();

interface InventoryCache {
  cars: InventoryCar[];
  rentals: InventoryRental[];
  parts: InventoryPart[];
  gallery: InventoryGalleryItem[];
  faqs: InventoryFaq[];
  careers: InventoryCareer[];
}

const cache: InventoryCache = {
  cars: DEFAULT_CARS,
  rentals: DEFAULT_RENTALS,
  parts: DEFAULT_PARTS,
  gallery: DEFAULT_GALLERY,
  faqs: DEFAULT_FAQS,
  careers: DEFAULT_CAREERS,
};

let hydrated = false;

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.error('[inventoryStorage] Listener error:', err);
    }
  });
}

export function subscribeToInventory(listener: InventoryListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isInventoryHydrated(): boolean {
  return hydrated;
}

export function getCachedInventory(): InventoryCache {
  return cache;
}

function mapImagesArray(raw: any): Array<{ url: string; alt: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((it) => it && typeof it === 'object' && typeof it.url === 'string')
    .map((it) => ({
      url: resolveAssetUrl(it.url),
      alt: typeof it.alt === 'string' ? it.alt : '',
    }));
}

function mapCarFromDb(row: any): InventoryCar {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    make: row.make ?? undefined,
    model: row.model ?? undefined,
    bodyType: row.body_type ?? undefined,
    type: row.condition,
    price: row.price,
    year: Number(row.year) || new Date().getFullYear(),
    fuel: row.fuel,
    transmission: row.transmission,
    mileage: row.mileage,
    image: resolveAssetUrl(row.image || ''),
    images: mapImagesArray(row.images),
    status: row.status,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    description: row.description ?? undefined,
    specs: row.specs && typeof row.specs === 'object' ? row.specs : undefined,
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapCarToDb(car: InventoryCar, index: number) {
  const id = ensureUuid(car.id);
  const slug = (car.slug || generateSlug(car.name) || id).trim();
  return {
    id,
    slug,
    name: car.name,
    make: car.make ?? null,
    model: car.model ?? null,
    body_type: car.bodyType ?? null,
    condition: car.type,
    price: car.price,
    year: Number(car.year) || new Date().getFullYear(),
    fuel: car.fuel,
    transmission: car.transmission,
    mileage: car.mileage,
    image: car.image || '',
    images: Array.isArray(car.images) ? car.images : [],
    status: car.status,
    hidden: Boolean(car.hidden),
    sort_order: typeof car.order === 'number' ? car.order : index,
    description: car.description ?? null,
    specs: car.specs ?? { engine: [], performance: [], dimensions: [], features: [] },
    seo_title: car.seoTitle ?? null,
    seo_description: car.seoDescription ?? null,
  };
}

function mapRentalFromDb(row: any): InventoryRental {
  return {
    id: row.id,
    slug: row.slug,
    categorySlug: row.category_slug,
    name: row.name,
    type: row.type,
    category: row.category,
    price: row.price,
    daily: row.daily,
    weekly: row.weekly,
    monthly: row.monthly,
    seats: Number(row.seats) || 5,
    transmission: row.transmission,
    trans: row.transmission,
    fuel: row.fuel,
    image: resolveAssetUrl(row.image || ''),
    images: mapImagesArray(row.images),
    status: row.status,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    description: row.description ?? undefined,
    features: Array.isArray(row.features) ? row.features : [],
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapRentalToDb(rental: InventoryRental, index: number) {
  const id = ensureUuid(rental.id);
  const slug = (rental.slug || generateSlug(rental.name) || id).trim();
  return {
    id,
    slug,
    category_slug: rental.categorySlug || generateSlug(rental.category || rental.type || 'general'),
    name: rental.name,
    type: rental.type,
    category: rental.category,
    price: rental.price,
    daily: rental.daily,
    weekly: rental.weekly,
    monthly: rental.monthly,
    seats: Math.max(1, parseInt(String(rental.seats), 10) || 5),
    transmission: rental.transmission || rental.trans || 'Automatic',
    fuel: rental.fuel,
    image: rental.image || '',
    images: Array.isArray(rental.images) ? rental.images : [],
    status: rental.status,
    hidden: Boolean(rental.hidden),
    sort_order: typeof rental.order === 'number' ? rental.order : index,
    description: rental.description ?? null,
    features: Array.isArray(rental.features) ? rental.features : [],
    seo_title: rental.seoTitle ?? null,
    seo_description: rental.seoDescription ?? null,
  };
}

function mapPartFromDb(row: any): InventoryPart {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    brand: row.brand,
    category: row.category,
    price: row.price,
    rating: Number(row.rating) || 5,
    reviews: Number(row.reviews) || 0,
    inStock: Boolean(row.in_stock),
    status: row.status,
    sku: row.sku,
    image: row.image ? resolveAssetUrl(row.image) : undefined,
    images: mapImagesArray(row.images),
    specs: Array.isArray(row.specs) ? row.specs : [],
    compatibility: row.compatibility ?? '',
    warranty: row.warranty ?? '',
    installation: row.installation ?? '',
    description: row.description ?? undefined,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapPartToDb(part: InventoryPart, index: number) {
  const id = ensureUuid(part.id);
  const slug = (part.slug || generateSlug(part.name) || id).trim();
  return {
    id,
    slug,
    name: part.name,
    brand: part.brand,
    category: part.category,
    price: part.price,
    rating: Math.min(5, Math.max(0, Number(part.rating) || 0)),
    reviews: Math.max(0, Number(part.reviews) || 0),
    in_stock: Boolean(part.inStock),
    status: part.status,
    sku: part.sku,
    image: part.image ?? null,
    images: Array.isArray(part.images) ? part.images : [],
    specs: Array.isArray(part.specs) ? part.specs : [],
    compatibility: part.compatibility ?? null,
    warranty: part.warranty ?? null,
    installation: part.installation ?? null,
    description: part.description ?? null,
    hidden: Boolean(part.hidden),
    sort_order: typeof part.order === 'number' ? part.order : index,
    seo_title: part.seoTitle ?? null,
    seo_description: part.seoDescription ?? null,
  };
}

function mapGalleryFromDb(row: any): InventoryGalleryItem {
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    url: resolveAssetUrl(row.url || ''),
    title: row.title,
    alt: row.alt ?? undefined,
    span: row.span ?? undefined,
    description: row.description ?? undefined,
    status: row.status,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    images: mapImagesArray(row.images),
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapGalleryToDb(item: InventoryGalleryItem, index: number) {
  const id = ensureUuid(item.id);
  const slug = (item.slug || generateSlug(item.title) || id).trim();
  return {
    id,
    slug,
    category: item.category,
    url: item.url,
    title: item.title,
    alt: item.alt ?? null,
    span: item.span ?? null,
    description: item.description ?? null,
    status: item.status,
    hidden: Boolean(item.hidden),
    sort_order: typeof item.order === 'number' ? item.order : index,
    images: Array.isArray(item.images) ? item.images : [],
    seo_title: item.seoTitle ?? null,
    seo_description: item.seoDescription ?? null,
  };
}

function mapFaqFromDb(row: any): InventoryFaq {
  return {
    id: row.id,
    slug: row.slug ?? undefined,
    category: row.category,
    q: row.question,
    a: row.answer,
    status: row.status,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapFaqToDb(faq: InventoryFaq, index: number) {
  const id = ensureUuid(faq.id);
  const slug = faq.slug?.trim() ? faq.slug.trim() : null;
  return {
    id,
    slug,
    category: faq.category,
    question: faq.q,
    answer: faq.a,
    status: faq.status,
    hidden: Boolean(faq.hidden),
    sort_order: typeof faq.order === 'number' ? faq.order : index,
    seo_title: faq.seoTitle ?? null,
    seo_description: faq.seoDescription ?? null,
  };
}

function mapCareerFromDb(row: any): InventoryCareer {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    department: row.department,
    location: row.location,
    type: row.type,
    description: row.description,
    responsibilities: Array.isArray(row.responsibilities) ? row.responsibilities : [],
    requirements: Array.isArray(row.requirements) ? row.requirements : [],
    benefits: Array.isArray(row.benefits) ? row.benefits : [],
    status: row.status,
    hidden: Boolean(row.hidden),
    order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    images: mapImagesArray(row.images),
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
  };
}

function mapCareerToDb(career: InventoryCareer, index: number) {
  const id = ensureUuid(career.id);
  const slug = (career.slug || generateSlug(career.title) || id).trim();
  return {
    id,
    slug,
    title: career.title,
    department: career.department,
    location: career.location,
    type: career.type,
    description: career.description,
    responsibilities: Array.isArray(career.responsibilities) ? career.responsibilities : [],
    requirements: Array.isArray(career.requirements) ? career.requirements : [],
    benefits: Array.isArray(career.benefits) ? career.benefits : [],
    status: career.status,
    hidden: Boolean(career.hidden),
    sort_order: typeof career.order === 'number' ? career.order : index,
    images: Array.isArray(career.images) ? career.images : [],
    seo_title: career.seoTitle ?? null,
    seo_description: career.seoDescription ?? null,
  };
}

/**
 * Hydrates all 6 inventory collections from Supabase PostgreSQL tables.
 */
export async function hydrateInventoryFromSupabase(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) {
    hydrated = true;
    return;
  }

  try {
    const [carsRes, rentalsRes, partsRes, galleryRes, faqsRes, careersRes] = await Promise.all([
      supabase.from('cars').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('rentals').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('parts').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('gallery_items').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('faqs').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('careers').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
    ]);

    if (!carsRes.error && carsRes.data && carsRes.data.length > 0) {
      cache.cars = carsRes.data.map(mapCarFromDb);
    }
    if (!rentalsRes.error && rentalsRes.data && rentalsRes.data.length > 0) {
      cache.rentals = rentalsRes.data.map(mapRentalFromDb);
    }
    if (!partsRes.error && partsRes.data && partsRes.data.length > 0) {
      cache.parts = partsRes.data.map(mapPartFromDb);
    }
    if (!galleryRes.error && galleryRes.data && galleryRes.data.length > 0) {
      cache.gallery = galleryRes.data.map(mapGalleryFromDb);
    }
    if (!faqsRes.error && faqsRes.data && faqsRes.data.length > 0) {
      cache.faqs = faqsRes.data.map(mapFaqFromDb);
    }
    if (!careersRes.error && careersRes.data && careersRes.data.length > 0) {
      cache.careers = careersRes.data.map(mapCareerFromDb);
    }

    hydrated = true;
    notifyListeners();
  } catch (err) {
    console.warn('[inventoryStorage] Failed to hydrate inventory from Supabase:', err);
  }
}

const TABLE_MAP: Record<InventoryTabKey, string> = {
  cars: 'cars',
  rentals: 'rentals',
  parts: 'parts',
  gallery: 'gallery_items',
  faqs: 'faqs',
  careers: 'careers',
};

/**
 * Persists an entire inventory tab collection to Supabase (upserts active rows and deletes removed ones).
 */
export async function saveInventoryCollection(
  tab: InventoryTabKey,
  items: any[]
): Promise<{ success: boolean; error?: string; items?: any[] }> {
  const tableName = TABLE_MAP[tab];

  const mappedRows = items.map((item, idx) => {
    switch (tab) {
      case 'cars':
        return mapCarToDb(item as InventoryCar, idx);
      case 'rentals':
        return mapRentalToDb(item as InventoryRental, idx);
      case 'parts':
        return mapPartToDb(item as InventoryPart, idx);
      case 'gallery':
        return mapGalleryToDb(item as InventoryGalleryItem, idx);
      case 'faqs':
        return mapFaqToDb(item as InventoryFaq, idx);
      case 'careers':
        return mapCareerToDb(item as InventoryCareer, idx);
    }
  });

  // Ensure unique slugs within the payload to prevent unique constraint violations
  const seenSlugs = new Set<string>();
  for (const row of mappedRows) {
    if (row.slug) {
      let candidate = row.slug;
      let suffix = 2;
      while (seenSlugs.has(candidate)) {
        candidate = `${row.slug}-${suffix++}`;
      }
      row.slug = candidate;
      seenSlugs.add(candidate);
    }
  }

  // Update in-memory cache immediately
  const normalizedItems = mappedRows.map((row) => {
    switch (tab) {
      case 'cars':
        return mapCarFromDb(row);
      case 'rentals':
        return mapRentalFromDb(row);
      case 'parts':
        return mapPartFromDb(row);
      case 'gallery':
        return mapGalleryFromDb(row);
      case 'faqs':
        return mapFaqFromDb(row);
      case 'careers':
        return mapCareerFromDb(row);
    }
  });

  (cache as any)[tab] = normalizedItems;
  notifyListeners();

  if (!isSupabaseConfigured() || !supabase) {
    return { success: true, items: normalizedItems };
  }

  try {
    const { data: existingRows, error: fetchErr } = await supabase
      .from(tableName)
      .select('id');

    if (fetchErr) {
      return { success: false, error: fetchErr.message };
    }

    const incomingIds = new Set(mappedRows.map((r) => r.id));
    const idsToDelete = (existingRows || [])
      .map((r: { id: string }) => r.id)
      .filter((id: string) => isValidUuid(id) && !incomingIds.has(id));

    if (idsToDelete.length > 0) {
      const { error: delErr } = await supabase
        .from(tableName)
        .delete()
        .in('id', idsToDelete);
      if (delErr) {
        return { success: false, error: delErr.message };
      }
    }

    if (mappedRows.length > 0) {
      const { error: upsertErr } = await supabase
        .from(tableName)
        .upsert(mappedRows, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }
    }

    return { success: true, items: normalizedItems };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to save inventory to Supabase.' };
  }
}

/**
 * Resets an inventory collection back to factory defaults by clearing custom Supabase rows.
 */
export async function resetInventoryCollectionToDefaults(
  tab: InventoryTabKey
): Promise<{ success: boolean; error?: string }> {
  const defaultsMap: InventoryCache = {
    cars: DEFAULT_CARS,
    rentals: DEFAULT_RENTALS,
    parts: DEFAULT_PARTS,
    gallery: DEFAULT_GALLERY,
    faqs: DEFAULT_FAQS,
    careers: DEFAULT_CAREERS,
  };

  (cache as any)[tab] = defaultsMap[tab];
  notifyListeners();

  if (!isSupabaseConfigured() || !supabase) {
    return { success: true };
  }

  try {
    const tableName = TABLE_MAP[tab];
    const { data: existingRows, error: fetchErr } = await supabase.from(tableName).select('id');
    if (fetchErr) {
      return { success: false, error: fetchErr.message };
    }

    const ids = (existingRows || []).map((r: { id: string }) => r.id);
    if (ids.length > 0) {
      const { error: delErr } = await supabase.from(tableName).delete().in('id', ids);
      if (delErr) {
        return { success: false, error: delErr.message };
      }
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reset inventory table.' };
  }
}
