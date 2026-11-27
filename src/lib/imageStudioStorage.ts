// Santa Towing Image Studio & Library Storage (Supabase Postgres + Private Storage Bucket)
import { supabase, isSupabaseConfigured, ensureUuid, dataUrlToBlob, isValidUuid } from './supabase';
import { isAuthenticated } from './auth';
import { sanitizeImageUrl } from '@/lib/security';

export type ImageCategory = 'Fleet' | 'Towing' | 'Haulage' | 'Garage' | 'Documents' | 'General';
export type ImageFormat = 'image/jpeg' | 'image/png' | 'image/webp';

export interface StudioImage {
  id: string;
  name: string;
  dataUrl: string;
  storagePath?: string;
  width: number;
  height: number;
  format: ImageFormat;
  size: number; // in bytes
  category: ImageCategory;
  isEdited: boolean;
  originalId?: string;
  originalName?: string;
  createdAt: string;
  updatedAt: string;
}

const BUCKET = 'studio-images';

async function getSignedUrl(storagePath: string): Promise<string> {
  if (!supabase || !storagePath) return '';
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 60 * 60);
  if (error || !data?.signedUrl) {
    return '';
  }
  return data.signedUrl;
}

async function mapStudioRow(row: any): Promise<StudioImage> {
  const signedUrl = await getSignedUrl(row.storage_path);
  return {
    id: row.id,
    name: row.name,
    dataUrl: signedUrl,
    storagePath: row.storage_path,
    width: Number(row.width) || 1,
    height: Number(row.height) || 1,
    format: row.format as ImageFormat,
    size: Number(row.size_bytes) || 0,
    category: row.category as ImageCategory,
    isEdited: Boolean(row.is_edited),
    originalId: row.original_id ?? undefined,
    originalName: row.original_name ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAllStudioImages(): Promise<StudioImage[]> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated()) {
    return [];
  }

  const { data, error } = await supabase
    .from('studio_images')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[imageStudioStorage] Failed to load studio images:', error.message);
    return [];
  }

  const mapped = await Promise.all((data || []).map(mapStudioRow));
  return mapped.filter((img) => Boolean(img.dataUrl));
}

export async function saveStudioImage(image: StudioImage): Promise<StudioImage> {
  const safeDataUrl = sanitizeImageUrl(image.dataUrl, '');
  if (!safeDataUrl) {
    throw new Error('Invalid image URL or unsupported image format.');
  }

  if (!isSupabaseConfigured() || !supabase || !isAuthenticated()) {
    throw new Error('Authentication required to save studio images.');
  }

  const id = ensureUuid(image.id);
  const decoded = dataUrlToBlob(safeDataUrl);
  if (!decoded) {
    throw new Error('Studio upload requires a valid PNG, JPEG, or WebP image.');
  }

  const storagePath = `assets/${id}.${decoded.ext}`;
  const { error: uploadErr } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, decoded.blob, {
      contentType: decoded.mime,
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(`Storage upload failed: ${uploadErr.message}`);
  }

  const row = {
    id,
    name: image.name,
    storage_path: storagePath,
    width: Math.max(1, Math.round(image.width || 1)),
    height: Math.max(1, Math.round(image.height || 1)),
    format: (decoded.mime === 'image/png' || decoded.mime === 'image/webp'
      ? decoded.mime
      : 'image/jpeg') as ImageFormat,
    size_bytes: Math.max(0, Math.round(image.size || decoded.blob.size)),
    category: image.category || 'General',
    is_edited: Boolean(image.isEdited),
    original_id: image.originalId && isValidUuid(image.originalId) ? image.originalId : null,
    original_name: image.originalName || null,
  };

  const { data: savedRow, error: dbErr } = await supabase
    .from('studio_images')
    .upsert(row, { onConflict: 'id' })
    .select('*')
    .single();

  if (dbErr) {
    throw new Error(`Database save failed: ${dbErr.message}`);
  }

  return mapStudioRow(savedRow);
}

export async function deleteStudioImage(id: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated() || !isValidUuid(id)) {
    return false;
  }

  const { data: existing } = await supabase
    .from('studio_images')
    .select('storage_path')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase.from('studio_images').delete().eq('id', id);
  if (error) {
    console.error('[imageStudioStorage] Failed to delete studio image row:', error.message);
    return false;
  }

  if (existing?.storage_path) {
    await supabase.storage.from(BUCKET).remove([existing.storage_path]).catch(() => {});
  }

  return true;
}

export async function updateStudioImage(
  id: string,
  updates: Partial<StudioImage>
): Promise<StudioImage | null> {
  if (!isSupabaseConfigured() || !supabase || !isAuthenticated() || !isValidUuid(id)) {
    return null;
  }

  const { data: existing, error: fetchErr } = await supabase
    .from('studio_images')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return null;
  }

  const patch: Record<string, any> = {};
  if (typeof updates.name === 'string') patch.name = updates.name;
  if (typeof updates.category === 'string') patch.category = updates.category;
  if (typeof updates.isEdited === 'boolean') patch.is_edited = updates.isEdited;
  if (typeof updates.width === 'number') patch.width = Math.max(1, Math.round(updates.width));
  if (typeof updates.height === 'number') patch.height = Math.max(1, Math.round(updates.height));
  if (typeof updates.size === 'number') patch.size_bytes = Math.max(0, Math.round(updates.size));

  if (updates.dataUrl !== undefined && updates.dataUrl.startsWith('data:')) {
    const safeDataUrl = sanitizeImageUrl(updates.dataUrl, '');
    const decoded = safeDataUrl ? dataUrlToBlob(safeDataUrl) : null;
    if (!decoded) {
      throw new Error('Invalid image URL or unsupported image format.');
    }
    const newPath = `assets/${id}-${Date.now()}.${decoded.ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(BUCKET)
      .upload(newPath, decoded.blob, { contentType: decoded.mime, upsert: true });
    if (uploadErr) {
      throw new Error(`Storage upload failed: ${uploadErr.message}`);
    }
    if (existing.storage_path && existing.storage_path !== newPath) {
      await supabase.storage.from(BUCKET).remove([existing.storage_path]).catch(() => {});
    }
    patch.storage_path = newPath;
    patch.format =
      decoded.mime === 'image/png' || decoded.mime === 'image/webp'
        ? decoded.mime
        : 'image/jpeg';
    if (patch.size_bytes === undefined) {
      patch.size_bytes = decoded.blob.size;
    }
  }

  const { data: updatedRow, error: updateErr } = await supabase
    .from('studio_images')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (updateErr || !updatedRow) {
    console.error('[imageStudioStorage] Update failed:', updateErr?.message);
    return null;
  }

  return mapStudioRow(updatedRow);
}
