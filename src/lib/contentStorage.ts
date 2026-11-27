/**
 * Santa Towing - Content Storage Abstraction (Supabase `public.site_content`)
 *
 * Maintains an in-memory reactive cache synchronized with Supabase `site_content`
 * so all components can read synchronously while writes persist directly to Postgres.
 */

import defaultSiteContent from '../data/site-content.json';
import { supabase, isSupabaseConfigured } from './supabase';
import {
  MAX_BACKUP_BYTES,
  isDangerousKey,
  safeJsonParse,
  sanitizeObjectTree,
} from './security';

const AUTH_ACCOUNTS_KEY = 'admin.auth.accounts';

type StorageListener = () => void;
const listeners = new Set<StorageListener>();

let memoryCache: Record<string, any> = {};
let hydrated = false;

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error('[contentStorage] Listener error:', e);
    }
  });
}

/**
 * Loads all readable `site_content` key-value pairs from Supabase.
 * Public visitors receive non-`admin.*` keys; authenticated staff also receive `admin.*` keys.
 */
export async function hydrateContentFromSupabase(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) {
    hydrated = true;
    return;
  }

  try {
    const { data, error } = await supabase
      .from('site_content')
      .select('key, value');

    if (error) {
      console.warn('[contentStorage] Failed to hydrate from Supabase:', error.message);
      return;
    }

    const nextCache: Record<string, any> = {};
    for (const row of data || []) {
      const key = typeof row.key === 'string' ? row.key : '';
      if (!key || key === AUTH_ACCOUNTS_KEY || isDangerousKey(key)) continue;
      nextCache[key] = sanitizeObjectTree(row.value);
    }

    memoryCache = nextCache;
    hydrated = true;
    notifyListeners();
  } catch (err) {
    console.warn('[contentStorage] Hydration exception:', err);
  }
}

export function isContentHydrated(): boolean {
  return hydrated;
}

/**
 * Returns all custom saved overrides currently cached from Supabase.
 */
export function getContent(): Record<string, any> {
  return memoryCache;
}

async function upsertRowsInSupabase(entries: Record<string, any>): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;

  const upsertRows: Array<{ key: string; value: any }> = [];
  const deleteKeys: string[] = [];

  for (const [key, value] of Object.entries(entries)) {
    if (!key || key === AUTH_ACCOUNTS_KEY || isDangerousKey(key)) continue;
    if (value === undefined) {
      deleteKeys.push(key);
    } else {
      upsertRows.push({ key, value: sanitizeObjectTree(value) });
    }
  }

  if (upsertRows.length > 0) {
    const { error } = await supabase
      .from('site_content')
      .upsert(upsertRows, { onConflict: 'key' });
    if (error) {
      console.error('[contentStorage] Supabase upsert failed:', error.message);
    }
  }

  if (deleteKeys.length > 0) {
    const { error } = await supabase
      .from('site_content')
      .delete()
      .in('key', deleteKeys);
    if (error) {
      console.error('[contentStorage] Supabase delete failed:', error.message);
    }
  }
}

/**
 * Saves a single key-value content override.
 */
export function saveContent(key: string, value: any): boolean {
  if (!key || key === AUTH_ACCOUNTS_KEY || isDangerousKey(key)) {
    return false;
  }
  try {
    const sanitized = sanitizeObjectTree(value);
    memoryCache = {
      ...memoryCache,
      [key]: sanitized,
    };
    notifyListeners();
    void upsertRowsInSupabase({ [key]: sanitized });
    return true;
  } catch (error) {
    console.error('[contentStorage] saveContent failed:', error);
    return false;
  }
}

/**
 * Saves multiple key-value content overrides in a single batch.
 */
export function saveMultiple(entries: Record<string, any>): boolean {
  try {
    const nextCache = { ...memoryCache };
    const toPersist: Record<string, any> = {};

    for (const [key, value] of Object.entries(entries)) {
      if (!key || key === AUTH_ACCOUNTS_KEY || isDangerousKey(key)) continue;
      if (value === undefined) {
        delete nextCache[key];
        toPersist[key] = undefined;
      } else {
        const sanitized = sanitizeObjectTree(value);
        nextCache[key] = sanitized;
        toPersist[key] = sanitized;
      }
    }

    memoryCache = nextCache;
    notifyListeners();
    void upsertRowsInSupabase(toPersist);
    return true;
  } catch (error) {
    console.error('[contentStorage] saveMultiple failed:', error);
    return false;
  }
}

/**
 * Calculates current serialized content size metrics.
 */
export function getStorageStats(): {
  usedBytes: number;
  quotaBytes: number;
  percentage: number;
  isNearlyFull: boolean;
} {
  try {
    const json = JSON.stringify(memoryCache);
    const usedBytes = typeof Blob !== 'undefined' ? new Blob([json]).size : json.length;
    const quotaBytes = 5 * 1024 * 1024;
    const percentage = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
    const isNearlyFull = usedBytes >= 3.5 * 1024 * 1024 || percentage >= 70;
    return { usedBytes, quotaBytes, percentage, isNearlyFull };
  } catch {
    return { usedBytes: 0, quotaBytes: 5242880, percentage: 0, isNearlyFull: false };
  }
}

/**
 * Backup and Restore helper types & functions
 */
export interface BackupFileStructure {
  schema: 'santa-towing-backup-v1';
  version: string;
  exportedAt: string;
  app: string;
  stats: {
    totalKeys: number;
    sizeBytes: number;
  };
  metadata?: {
    adminDisplayName?: string;
    businessName?: string;
    tagline?: string;
    contactPerson?: string;
  };
  content: Record<string, any>;
}

/**
 * Exports all custom stored overrides as a formatted JSON backup string
 */
export function exportBackupData(metadata?: Record<string, any>): string {
  const overrides: Record<string, any> = {};
  for (const [k, v] of Object.entries(memoryCache)) {
    if (k === AUTH_ACCOUNTS_KEY || isDangerousKey(k)) continue;
    overrides[k] = v;
  }
  const keys = Object.keys(overrides);
  const jsonContent = JSON.stringify(overrides, null, 2);
  const sizeBytes = typeof Blob !== 'undefined' ? new Blob([jsonContent]).size : jsonContent.length;

  const backup: BackupFileStructure = {
    schema: 'santa-towing-backup-v1',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    app: 'Santa Towing & Garage Services Ltd.',
    stats: {
      totalKeys: keys.length,
      sizeBytes,
    },
    metadata: metadata ? sanitizeObjectTree(metadata) : undefined,
    content: overrides,
  };
  return JSON.stringify(backup, null, 2);
}

/**
 * Imports and applies backup data from a JSON string, persisting to Supabase `site_content`.
 */
export function importBackupData(
  jsonString: string,
  mode: 'merge' | 'replace' = 'merge'
): { success: boolean; count: number; error?: string; metadata?: Record<string, any> } {
  if (!jsonString || jsonString.length > MAX_BACKUP_BYTES) {
    return { success: false, count: 0, error: 'Backup file exceeds the 5 MB limit or is empty.' };
  }

  try {
    const parsed = safeJsonParse<Record<string, any>>(jsonString, MAX_BACKUP_BYTES);
    let rawTarget: Record<string, any> = {};

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.content && typeof parsed.content === 'object' && !Array.isArray(parsed.content)) {
        rawTarget = parsed.content;
      } else {
        rawTarget = parsed;
      }
    } else {
      return { success: false, count: 0, error: 'Invalid JSON format: file root is not an object.' };
    }

    const sanitizedTarget: Record<string, any> = {};
    for (const [k, v] of Object.entries(rawTarget)) {
      if (k === AUTH_ACCOUNTS_KEY || isDangerousKey(k) || v === undefined) {
        continue;
      }
      sanitizedTarget[k] = sanitizeObjectTree(v);
    }

    const keys = Object.keys(sanitizedTarget);
    if (keys.length === 0) {
      return {
        success: false,
        count: 0,
        error: 'The backup file does not contain any valid customization keys.',
      };
    }

    if (mode === 'replace') {
      const removedKeys: Record<string, any> = {};
      for (const oldKey of Object.keys(memoryCache)) {
        if (!(oldKey in sanitizedTarget)) {
          removedKeys[oldKey] = undefined;
        }
      }
      memoryCache = sanitizedTarget;
      notifyListeners();
      void upsertRowsInSupabase({ ...removedKeys, ...sanitizedTarget });
      return { success: true, count: keys.length, metadata: parsed.metadata };
    } else {
      memoryCache = { ...memoryCache, ...sanitizedTarget };
      notifyListeners();
      void upsertRowsInSupabase(sanitizedTarget);
      return { success: true, count: keys.length, metadata: parsed.metadata };
    }
  } catch {
    return { success: false, count: 0, error: 'Failed to parse JSON backup file.' };
  }
}

/**
 * Removes a customized key-value override, reverting back to site-content.json default.
 */
export function resetContent(key: string): boolean {
  if (!key || isDangerousKey(key)) return false;
  if (Object.prototype.hasOwnProperty.call(memoryCache, key)) {
    const nextCache = { ...memoryCache };
    delete nextCache[key];
    memoryCache = nextCache;
    notifyListeners();
    void upsertRowsInSupabase({ [key]: undefined });
  }
  return true;
}

/**
 * Reverts all overrides, restoring the default site-content.json across the entire website.
 */
export function resetAll(): boolean {
  try {
    const keysToDelete = Object.keys(memoryCache);
    memoryCache = {};
    notifyListeners();
    if (isSupabaseConfigured() && supabase && keysToDelete.length > 0) {
      void supabase
        .from('site_content')
        .delete()
        .in('key', keysToDelete)
        .then(({ error }) => {
          if (error) {
            console.error('[contentStorage] resetAll failed in Supabase:', error.message);
          }
        });
    }
    return true;
  } catch (error) {
    console.error('[contentStorage] Failed to clear overrides:', error);
    return false;
  }
}

/**
 * Subscribe to storage updates for React state synchronization
 */
export function subscribeToContent(listener: StorageListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Helper to get initial default value from site-content.json
 */
export function getDefaultSiteContent(): Record<string, any> {
  return defaultSiteContent;
}
