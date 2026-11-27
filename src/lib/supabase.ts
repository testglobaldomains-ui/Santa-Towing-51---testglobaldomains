import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function ensureUuid(value?: string | number | null): string {
  if (typeof value === 'string' && isValidUuid(value)) {
    return value.trim();
  }
  return generateUuid();
}

export function dataUrlToBlob(
  dataUrl: string
): { blob: Blob; mime: string; ext: string } | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext =
    mime === 'image/png'
      ? 'png'
      : mime === 'image/webp'
      ? 'webp'
      : mime === 'image/gif'
      ? 'gif'
      : 'jpg';

  try {
    const base64 = match[2].replace(/\s+/g, '');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: mime }), mime, ext };
  } catch {
    return null;
  }
}

/**
 * Uploads a raster base64 data URL to the public `site-images` Supabase Storage bucket.
 * Returns the public URL if upload succeeds, or null if not configured / unauthorized.
 */
export async function uploadSiteImageDataUrl(
  dataUrl: string,
  folder = 'uploads'
): Promise<string | null> {
  if (!supabase || !dataUrl.startsWith('data:')) {
    return null;
  }
  const decoded = dataUrlToBlob(dataUrl);
  if (!decoded) return null;

  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
  const filePath = `${safeFolder}/${generateUuid()}.${decoded.ext}`;

  const { error } = await supabase.storage
    .from('site-images')
    .upload(filePath, decoded.blob, {
      contentType: decoded.mime,
      upsert: false,
    });

  if (error) {
    console.warn('[supabase] site-images upload failed:', error.message);
    return null;
  }

  const { data } = supabase.storage.from('site-images').getPublicUrl(filePath);
  return data?.publicUrl || null;
}
