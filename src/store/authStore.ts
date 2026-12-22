import { create } from 'zustand';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { parseAuthLink } from '../lib/authDeepLink';
import type { StoredUser } from '../types';
import { generateSalt, hashPassword, verifyPassword } from '../lib/hash';
import {
  clearSession,
  getUser,
  loadSessionEmail,
  saveSessionEmail,
  saveUser,
} from '../lib/storage';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { API_URL } from '../lib/api';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
let pendingOAuthCode: string | null = null;
let pendingOAuthExchange: Promise<boolean> | null = null;

function passwordError(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Z]/.test(password)) return 'Password must contain an uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Password must contain a lowercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must contain a number.';
  return null;
}

/** Builds the app-facing user shape from a Supabase Auth user. Fields that only
 *  make sense for the local demo store (password hash, lockout) are inert here —
 *  Supabase Auth owns that. */
function profileFromSupabaseUser(user: {
  id: string;
  email?: string;
  created_at?: string;
  user_metadata?: Record<string, unknown>;
}): StoredUser {
  const meta = user.user_metadata ?? {};
  return {
    firstName: (meta.first_name as string) ?? '',
    lastName: (meta.last_name as string) ?? '',
    email: user.email ?? '',
    passwordHash: null,
    passwordSalt: null,
    createdAt: user.created_at ?? new Date().toISOString(),
    failedLoginAttempts: 0,
    lockoutUntil: null,
  };
}

interface AuthState {
  isLoggedIn: boolean;
  isLoading: boolean;
  bootstrapped: boolean;
  errorMessage: string | null;
  currentUser: StoredUser | null;
  /** Shown on the Sign In screen after a successful sign-up. */
  signUpNotice: string | null;
  /** True while signUp runs, so the auth listener doesn't open the app before
   *  the customer's profile row is saved. */
  signingUp: boolean;

  restoreSession: () => Promise<void>;
  clearError: () => void;
  clearSignUpNotice: () => void;
  /** Resolves true when the account was created. The user is signed in, unless
   *  the project requires an email confirmation first. */
  signUp: (input: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => Promise<boolean>;
  login: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  completeSocialSignIn: (url: string) => Promise<boolean>;
  /** Changes the name shown on the account and on new orders. */
  updateName: (firstName: string, lastName: string) => Promise<string | null>;
  logout: () => Promise<void>;
  /** Requests a LocalGO-owned reset email from the FastAPI backend. */
  requestPasswordReset: (email: string) => Promise<boolean>;
  /** Exchanges the tokens from that deep link for a live (recovery) session,
   *  which the subsequent resetPassword() call updates the password against. */
  beginPasswordRecovery: (accessToken: string, refreshToken: string) => Promise<boolean>;
  /** Sets a new password on the session established by beginPasswordRecovery. */
  resetPassword: (newPassword: string, confirmPassword: string) => Promise<boolean>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isLoggedIn: false,
  isLoading: false,
  bootstrapped: false,
  errorMessage: null,
  currentUser: null,
  signUpNotice: null,
  signingUp: false,

  clearError: () => set({ errorMessage: null }),
  clearSignUpNotice: () => set({ signUpNotice: null }),

  restoreSession: async () => {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.auth.getSession();
      set({
        currentUser: data.session?.user ? profileFromSupabaseUser(data.session.user) : null,
        isLoggedIn: Boolean(data.session?.user),
        bootstrapped: true,
      });
      supabase.auth.onAuthStateChange((_event, session) => {
        if (session && get().signingUp) return;
        set({
          currentUser: session?.user ? profileFromSupabaseUser(session.user) : null,
          isLoggedIn: Boolean(session?.user),
        });
      });
      return;
    }

    const email = await loadSessionEmail();
    if (email) {
      const user = await getUser(email);
      if (user) {
        set({ currentUser: user, isLoggedIn: true });
      }
    }
    set({ bootstrapped: true });
  },

  signUp: async ({ firstName, lastName, email, password, confirmPassword }) => {
    set({ errorMessage: null });
    const first = firstName.trim();
    const last = lastName.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!first || !last) {
      set({ errorMessage: 'Please enter your first and last name.' });
      return false;
    }
    if (!EMAIL_RE.test(normalizedEmail)) {
      set({ errorMessage: 'Please enter a valid email address.' });
      return false;
    }
    const pwIssue = passwordError(password);
    if (pwIssue) {
      set({ errorMessage: pwIssue });
      return false;
    }
    if (password !== confirmPassword) {
      set({ errorMessage: 'Passwords do not match.' });
      return false;
    }

    if (isSupabaseConfigured && supabase) {
      set({ isLoading: true, signingUp: true });
      try {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { data: { first_name: first, last_name: last } },
        });
        if (error) {
          const message = /already registered|already exists/i.test(error.message)
            ? 'An account with this email already exists.'
            : error.message;
          set({ errorMessage: message });
          return false;
        }
        if (data.user) {
          await supabase.from('customers').insert({
            id: data.user.id,
            first_name: first,
            last_name: last,
          });
        }
        // Projects without email confirmation return a live session here: the
        // customer just proved who they are, so take them straight in.
        set(data.session && data.user
          ? { isLoggedIn: true, currentUser: profileFromSupabaseUser(data.user), signUpNotice: null }
          : { isLoggedIn: false, currentUser: null,
              signUpNotice: 'Account created. Check your email to confirm it, then sign in.' });
        return true;
      } finally {
        set({ isLoading: false, signingUp: false });
      }
    }

    if (await getUser(normalizedEmail)) {
      set({ errorMessage: 'An account with this email already exists.' });
      return false;
    }

    set({ isLoading: true });
    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);
    const user: StoredUser = {
      firstName: first,
      lastName: last,
      email: normalizedEmail,
      passwordHash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
      failedLoginAttempts: 0,
      lockoutUntil: null,
    };
    await saveUser(user);
    await saveSessionEmail(normalizedEmail);
    set({ isLoading: false, currentUser: user, isLoggedIn: true, signUpNotice: null });
    return true;
  },

  login: async (email, password) => {
    set({ errorMessage: null });
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      set({ errorMessage: 'Please fill in all fields.' });
      return;
    }
    if (!EMAIL_RE.test(normalizedEmail)) {
      set({ errorMessage: 'Please enter a valid email address.' });
      return;
    }

    if (isSupabaseConfigured && supabase) {
      set({ isLoading: true });
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      // Self-heal: if signup's profile-row insert ever failed (e.g. the
      // customers table didn't exist yet at signup time), backfill it here so
      // the account isn't permanently stuck without a profile row. Harmless
      // no-op once the row already exists.
      if (data.user) {
        const meta = data.user.user_metadata ?? {};
        await supabase.from('customers').upsert({
          id: data.user.id,
          first_name: (meta.first_name as string) ?? '',
          last_name: (meta.last_name as string) ?? '',
        });
      }
      set({
        isLoading: false,
        errorMessage: !error ? null
          : error.name === 'AuthRetryableFetchError' || !error.status
            ? "We couldn't reach LocalGO. Check your connection and try again."
            : error.status === 429 ? 'Too many tries. Wait a minute, then try again.'
              : 'Invalid email or password.',
      });
      return;
    }

    const user = await getUser(normalizedEmail);
    if (!user) {
      // Same message as a wrong password so we don't reveal whether the email exists.
      set({ errorMessage: 'Invalid email or password.' });
      return;
    }
    if (user.lockoutUntil && new Date(user.lockoutUntil) > new Date()) {
      const remaining = Math.max(
        1,
        Math.ceil((new Date(user.lockoutUntil).getTime() - Date.now()) / 1000),
      );
      set({ errorMessage: `Too many attempts. Try again in ${remaining}s.` });
      return;
    }
    if (!user.passwordSalt || !user.passwordHash) {
      set({ errorMessage: 'This account uses a social sign-in method.' });
      return;
    }

    set({ isLoading: true });
    const valid = await verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (valid) {
      user.failedLoginAttempts = 0;
      user.lockoutUntil = null;
      await saveUser(user);
      await saveSessionEmail(normalizedEmail);
      set({ currentUser: user, isLoading: false, isLoggedIn: true });
    } else {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockoutUntil = new Date(Date.now() + LOCKOUT_SECONDS * 1000).toISOString();
        user.failedLoginAttempts = 0;
      }
      await saveUser(user);
      set({ isLoading: false, errorMessage: 'Invalid email or password.' });
    }
  },

  signInWithGoogle: async () => {
    set({ errorMessage: null });
    if (!isSupabaseConfigured || !supabase) {
      set({ errorMessage: "Google sign-in requires LocalGO's account service." });
      return;
    }
    set({ isLoading: true });
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const settings = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
          headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '' },
          signal: controller.signal,
        });
        if (settings.ok) {
          const data = await settings.json() as { external?: Record<string, boolean> };
          if (data.external?.google === false) {
            set({ errorMessage: 'Google sign-in is not enabled for LocalGO yet.' });
            return;
          }
        }
      } catch {
        // Provider itself gives the authoritative result if settings is offline.
      } finally {
        clearTimeout(timer);
      }
      const redirectTo = Platform.OS === 'web'
        ? `${window.location.origin}/auth-callback`
        : 'localgo://auth-callback';
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error || !data.url) throw error ?? new Error('No sign-in URL was returned.');
      if (Platform.OS === 'web') {
        window.location.assign(data.url);
        return;
      }
      await Linking.openURL(data.url);
    } catch {
      set({ errorMessage: 'Could not start Google sign-in. Please try again.' });
    } finally {
      set({ isLoading: false });
    }
  },

  completeSocialSignIn: async (url) => {
    if (!supabase) return false;
    const { code } = parseAuthLink(url);
    if (!code) {
      set({ errorMessage: 'Sign-in link was invalid or expired. Please try again.' });
      return false;
    }
    // Android can deliver the callback through both Expo Router and the auth
    // browser result. Exchange the one-time PKCE code only once.
    if (pendingOAuthCode === code && pendingOAuthExchange) return pendingOAuthExchange;
    pendingOAuthCode = code;
    pendingOAuthExchange = (async () => {
      try {
        const result = await supabase.auth.exchangeCodeForSession(code);
        if (!result || result.error || !result.data.user) {
          set({ errorMessage: 'Sign-in link was invalid or expired. Please try again.' });
          return false;
        }
        const user = result.data.user;
        const meta = user.user_metadata ?? {};
        const fullName = String(meta.full_name ?? meta.name ?? '').trim();
        const parts = fullName.split(/\s+/);
        // OAuth accounts need the same customer profile that email sign-up creates.
        await supabase.from('customers').upsert({
          id: user.id,
          first_name: String(meta.given_name ?? parts[0] ?? ''),
          last_name: String(meta.family_name ?? parts.slice(1).join(' ')),
        }, { onConflict: 'id', ignoreDuplicates: true });
        set({ isLoggedIn: true, currentUser: profileFromSupabaseUser(user), errorMessage: null });
        return true;
      } catch {
        set({ errorMessage: 'Could not finish sign-in. Please try again.' });
        return false;
      }
    })();
    return pendingOAuthExchange;
  },

  updateName: async (firstName, lastName) => {
    const first = firstName.trim();
    const last = lastName.trim();
    const user = get().currentUser;
    if (!user) return 'Sign in again to change your name.';
    if (!first || !last) return 'Enter your first and last name.';
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.updateUser({ data: { first_name: first, last_name: last } });
      if (error) return error.message;
    } else {
      await saveUser({ ...user, firstName: first, lastName: last });
    }
    set({ currentUser: { ...user, firstName: first, lastName: last } });
    return null;
  },

  logout: async () => {
    pendingOAuthCode = null;
    pendingOAuthExchange = null;
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
      // Flip state here too rather than waiting on the onAuthStateChange
      // callback, so the navigation guard releases immediately and reliably.
      set({ isLoggedIn: false, currentUser: null, errorMessage: null });
      return;
    }
    await clearSession();
    set({ isLoggedIn: false, currentUser: null, errorMessage: null });
  },

  requestPasswordReset: async (email) => {
    set({ errorMessage: null });
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(normalizedEmail)) {
      set({ errorMessage: 'Please enter a valid email address.' });
      return false;
    }
    if (!isSupabaseConfigured || !API_URL) {
      set({ errorMessage: "Password reset requires LocalGO's account service." });
      return false;
    }

    set({ isLoading: true });
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      let response: Response;
      try {
        response = await fetch(`${API_URL}/auth/password-reset/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: normalizedEmail }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (response.status !== 202) {
        set({ errorMessage: response.status === 503
          ? 'Password reset is temporarily unavailable. Please try later.'
          : 'Could not send a reset link. Please try again.' });
        return false;
      }
      return true;
    } catch {
      set({ errorMessage: 'Could not connect to LocalGO. Check your connection and try again.' });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  beginPasswordRecovery: async (accessToken, refreshToken) => {
    if (!isSupabaseConfigured || !supabase) return false;
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      set({ errorMessage: 'That reset link is invalid or expired. Please request a new one.' });
      return false;
    }
    return true;
  },

  resetPassword: async (newPassword, confirmPassword) => {
    set({ errorMessage: null });
    const pwIssue = passwordError(newPassword);
    if (pwIssue) {
      set({ errorMessage: pwIssue });
      return false;
    }
    if (newPassword !== confirmPassword) {
      set({ errorMessage: 'Passwords do not match.' });
      return false;
    }
    if (!isSupabaseConfigured || !supabase) {
      set({ errorMessage: "Password reset isn't available in demo mode." });
      return false;
    }

    set({ isLoading: true });
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    set({ isLoading: false });
    if (error) {
      set({ errorMessage: error.message });
      return false;
    }
    return true;
  },
}));
