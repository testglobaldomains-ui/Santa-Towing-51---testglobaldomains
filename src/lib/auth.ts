/**
 * Admin & Staff Portal Authentication (Supabase Auth + public.profiles)
 *
 * Uses Supabase Auth for credential verification and `public.profiles` for
 * role-based access control (`admin` | `staff`). New staff registrations are
 * active immediately and can log in to the Staff Portal independently.
 */

import { supabase, isSupabaseConfigured } from './supabase';
import { isDangerousKey, isValidEmail } from './security';

export type RegistrationRole = 'admin' | 'staff';

export interface AdminUser {
  id?: string;
  email: string;
  role: RegistrationRole;
  name: string;
  active?: boolean;
}

export interface ProfileRecord {
  id: string;
  email: string;
  name: string;
  role: RegistrationRole;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export const AUTH_NOTICE =
  'Authentication and role permissions are enforced by Supabase Auth and PostgreSQL Row Level Security.';

export const CONVENIENCE_LOCK_NOTE = AUTH_NOTICE;

// In-memory authenticated profile cache (no credentials or tokens stored in localStorage)
let currentUser: AdminUser | null = null;
let authReady = false;
let initPromise: Promise<AdminUser | null> | null = null;
let authSubscriptionAttached = false;

function emitAuthChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('santa_admin_auth_changed'));
  }
}

async function fetchActiveProfileForUserId(userId: string): Promise<{
  profile: ProfileRecord | null;
  error?: string;
}> {
  if (!supabase) return { profile: null, error: 'Supabase is not configured.' };

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, name, role, active, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { profile: null, error: error.message };
  }
  return { profile: (data as ProfileRecord | null) ?? null };
}

async function syncUserFromSession(userId: string | null | undefined): Promise<AdminUser | null> {
  if (!userId || !supabase) {
    const changed = currentUser !== null;
    currentUser = null;
    if (changed) emitAuthChanged();
    return null;
  }

  const { profile } = await fetchActiveProfileForUserId(userId);
  if (!profile || !profile.active) {
    currentUser = null;
    // Sign out inactive sessions so RLS & UI stay aligned
    await supabase.auth.signOut().catch(() => {});
    emitAuthChanged();
    return null;
  }

  const nextUser: AdminUser = {
    id: profile.id,
    email: profile.email,
    role: profile.role === 'admin' ? 'admin' : 'staff',
    name: profile.name || profile.email.split('@')[0] || 'Staff',
    active: profile.active,
  };

  const changed =
    !currentUser ||
    currentUser.id !== nextUser.id ||
    currentUser.email !== nextUser.email ||
    currentUser.role !== nextUser.role ||
    currentUser.name !== nextUser.name;

  currentUser = nextUser;
  if (changed) emitAuthChanged();
  return nextUser;
}

/**
 * Initializes Supabase Auth session and profile synchronization.
 * Safe to call multiple times; deduplicates concurrent initialization calls.
 */
export async function initAuth(): Promise<AdminUser | null> {
  if (!isSupabaseConfigured() || !supabase) {
    authReady = true;
    currentUser = null;
    return null;
  }

  if (!authSubscriptionAttached) {
    authSubscriptionAttached = true;
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        const hadUser = currentUser !== null;
        currentUser = null;
        authReady = true;
        if (hadUser) emitAuthChanged();
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void syncUserFromSession(session.user.id).finally(() => {
          authReady = true;
        });
      }
    });
  }

  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.user) {
        currentUser = null;
        return null;
      }
      return await syncUserFromSession(data.session.user.id);
    } catch {
      currentUser = null;
      return null;
    } finally {
      authReady = true;
      initPromise = null;
    }
  })();

  return initPromise;
}

export function isAuthReady(): boolean {
  return authReady;
}

/**
 * Authenticates an email and password via Supabase Auth and verifies active profile status.
 */
export async function authenticate(
  email: string,
  password: string
): Promise<{ success: boolean; error?: string; user?: AdminUser }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPassword = password.trim();

  if (!cleanEmail) {
    return { success: false, error: 'Please enter your email address.' };
  }
  if (!cleanPassword) {
    return { success: false, error: 'Please enter your password.' };
  }
  if (isDangerousKey(cleanEmail) || !isValidEmail(cleanEmail)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  if (!supabase) {
    return {
      success: false,
      error: 'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPassword,
    });

    if (error || !data.user) {
      return {
        success: false,
        error: error?.message || 'Invalid email address or password. Please verify and try again.',
      };
    }

    const { profile, error: profileError } = await fetchActiveProfileForUserId(data.user.id);
    if (profileError || !profile) {
      await supabase.auth.signOut().catch(() => {});
      currentUser = null;
      emitAuthChanged();
      return {
        success: false,
        error:
          'Your user profile was not found. Please ensure the database schema has been applied.',
      };
    }

    if (!profile.active) {
      await supabase.auth.signOut().catch(() => {});
      currentUser = null;
      emitAuthChanged();
      return {
        success: false,
        error:
          'This account has been deactivated. Please contact an administrator if you need access restored.',
      };
    }

    const user: AdminUser = {
      id: profile.id,
      email: profile.email,
      role: profile.role === 'admin' ? 'admin' : 'staff',
      name: profile.name || profile.email.split('@')[0] || 'Staff',
      active: true,
    };

    currentUser = user;
    authReady = true;
    emitAuthChanged();
    return { success: true, user };
  } catch {
    return {
      success: false,
      error: 'An unexpected error occurred while signing in. Please try again.',
    };
  }
}

/**
 * Checks whether at least one active Administrator already exists in Supabase.
 * Used on registration so the first Administrator can bootstrap without an invite code,
 * while subsequent Administrator registrations require an admin-issued invite code.
 */
export async function hasRegisteredAdmin(): Promise<boolean> {
  if (!isSupabaseConfigured() || !supabase) return false;
  try {
    const { data, error } = await supabase.rpc('has_registered_admin');
    if (error) {
      return false;
    }
    return Boolean(data);
  } catch {
    return false;
  }
}

/**
 * Admin-only: Generates a single-use Administrator Invite Code (stored hashed in Postgres).
 */
export async function createAdminInvite(expiresHours: number = 24): Promise<{
  code?: string;
  expiresAt?: string;
  error?: string;
}> {
  if (!supabase || !isAdmin()) {
    return { error: 'Administrator privileges required.' };
  }

  const safeHours = Math.max(1, Math.min(168, Math.floor(Number(expiresHours) || 24)));
  try {
    const { data, error } = await supabase.rpc('create_admin_invite', {
      expires_hours: safeHours,
    });
    if (error) {
      return { error: error.message || 'Failed to create administrator invite code.' };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.invite_code !== 'string') {
      return { error: 'Invite code could not be generated. Ensure the latest SQL migration was run.' };
    }
    return {
      code: row.invite_code,
      expiresAt: typeof row.expires_at === 'string' ? row.expires_at : undefined,
    };
  } catch {
    return { error: 'Unexpected error while creating administrator invite code.' };
  }
}

/**
 * Registers a new portal account via Supabase Auth as either Administrator or Staff Portal.
 * - `staff`: always created active immediately with zero admin approval required.
 * - `admin`: bootstraps the initial Administrator automatically, or verifies a single-use
 *   Administrator Invite Code once an Administrator already exists.
 */
export async function registerAccount(params: {
  name: string;
  email: string;
  password: string;
  role: RegistrationRole;
  adminInviteCode?: string;
}): Promise<{
  success: boolean;
  error?: string;
  user?: AdminUser;
  emailVerificationRequired?: boolean;
  message?: string;
}> {
  const cleanName = params.name.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPassword = params.password.trim();
  const selectedRole: RegistrationRole = params.role === 'admin' ? 'admin' : 'staff';
  const cleanInviteCode = (params.adminInviteCode || '').trim();

  if (cleanName.length < 2 || cleanName.length > 80) {
    return { success: false, error: 'Please enter your full name (2 to 80 characters).' };
  }

  if (!isValidEmail(cleanEmail) || isDangerousKey(cleanEmail)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  if (cleanPassword.length < 8 || cleanPassword.length > 128) {
    return {
      success: false,
      error: 'Password must be between 8 and 128 characters long.',
    };
  }

  if (!supabase) {
    return {
      success: false,
      error: 'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const metadata: Record<string, string> = {
      name: cleanName,
      selected_role: selectedRole,
    };
    if (selectedRole === 'admin' && cleanInviteCode) {
      metadata.admin_invite_code = cleanInviteCode;
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password: cleanPassword,
      options: {
        data: metadata,
      },
    });

    if (error) {
      return {
        success: false,
        error: error.message || 'Unable to create account. Please try again.',
      };
    }

    if (data.session && data.user) {
      const { profile, error: profileError } = await fetchActiveProfileForUserId(data.user.id);
      if (profile && profile.active) {
        if (selectedRole === 'admin' && profile.role !== 'admin') {
          await supabase.auth.signOut().catch(() => {});
          currentUser = null;
          emitAuthChanged();
          return {
            success: false,
            error:
              'Account was created without Administrator privileges. Please apply the latest Supabase SQL migration so Administrator registration assigns the admin role.',
          };
        }

        const user: AdminUser = {
          id: profile.id,
          email: profile.email,
          role: profile.role === 'admin' ? 'admin' : 'staff',
          name: profile.name || cleanName,
          active: true,
        };
        currentUser = user;
        authReady = true;
        emitAuthChanged();
        return { success: true, user };
      }

      await supabase.auth.signOut().catch(() => {});
      currentUser = null;
      emitAuthChanged();
      return {
        success: false,
        error: profileError
          ? 'Your profile could not be initialized. Please verify the Supabase database schema.'
          : 'Your profile was created as inactive. Please run the latest Supabase SQL migration so new accounts activate automatically.',
      };
    }

    return {
      success: true,
      emailVerificationRequired: true,
      message:
        selectedRole === 'admin'
          ? 'Administrator account created! Please check your email to confirm your address, then sign in.'
          : 'Staff Portal account created! Please check your email to confirm your address, then sign in.',
    };
  } catch {
    return {
      success: false,
      error: 'An unexpected error occurred while creating your account. Please try again.',
    };
  }
}

/**
 * Sends a Supabase password recovery email.
 */
export async function requestPasswordReset(
  email: string
): Promise<{ success: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  if (!supabase) {
    return { success: false, error: 'Supabase is not configured.' };
  }

  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/nanadmin` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

/**
 * Ends the authenticated admin/staff session in Supabase Auth and clears in-memory cache.
 */
export async function logoutSession(): Promise<void> {
  currentUser = null;
  initPromise = null;
  authReady = true;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem('santa_owner_edit_mode_active');
  }
  emitAuthChanged();
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
    emitAuthChanged();
  }
}

export function isAuthenticated(): boolean {
  return currentUser !== null && currentUser.active !== false;
}

export function getCurrentUser(): AdminUser | null {
  return isAuthenticated() ? currentUser : null;
}

export function hasRole(role: 'admin' | 'staff'): boolean {
  const user = getCurrentUser();
  if (!user) return false;
  if (role === 'staff') return true;
  return user.role === 'admin';
}

export function isAdmin(): boolean {
  return hasRole('admin');
}

export function isStaff(): boolean {
  const user = getCurrentUser();
  return user?.role === 'staff';
}

/**
 * Updates the current authenticated user's password in Supabase Auth.
 */
export async function updatePassword(
  email: string,
  oldPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanOld = oldPassword.trim();
  const cleanNew = newPassword.trim();

  if (!cleanNew || cleanNew.length < 8 || cleanNew.length > 128) {
    return { success: false, error: 'New password must be between 8 and 128 characters long.' };
  }

  if (!supabase) {
    return { success: false, error: 'Supabase is not configured.' };
  }

  try {
    if (cleanEmail && cleanOld) {
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanOld,
      });
      if (verifyErr) {
        return { success: false, error: 'Current password is incorrect.' };
      }
    }

    const { error } = await supabase.auth.updateUser({ password: cleanNew });
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Failed to update password. Please try again.' };
  }
}

/**
 * Admin-only: Lists all registered user profiles from `public.profiles`.
 */
export async function listProfiles(): Promise<{
  profiles: ProfileRecord[];
  error?: string;
}> {
  if (!supabase || !isAdmin()) {
    return { profiles: [], error: 'Administrator privileges required.' };
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, name, role, active, created_at, updated_at')
    .order('created_at', { ascending: false });

  if (error) {
    return { profiles: [], error: error.message };
  }
  return { profiles: (data as ProfileRecord[]) || [] };
}

/**
 * Admin-only: Updates a user's active status, role, or name in `public.profiles`.
 */
export async function updateProfileAccess(
  profileId: string,
  updates: { role?: 'admin' | 'staff'; active?: boolean; name?: string }
): Promise<{ success: boolean; error?: string }> {
  if (!supabase || !isAdmin()) {
    return { success: false, error: 'Administrator privileges required.' };
  }

  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', profileId);

  if (error) {
    return { success: false, error: error.message };
  }

  if (currentUser?.id === profileId) {
    await syncUserFromSession(profileId);
  }
  return { success: true };
}
