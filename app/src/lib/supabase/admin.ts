import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { scopedFetch } from "../account-scope";
import { accountForDatabase } from "../accounts";

let split: SupabaseClient | null = null, all: SupabaseClient | null = null;

function connect(fetch?: typeof globalThis.fetch) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, ...(fetch ? { global: { fetch } } : {}) });
}

/**
 * Server-only Supabase client using the SECRET key (bypasses RLS). Never import in client components.
 * Only sees the Instagram account that is chosen now, or the one of withAccount().
 */
export const db = (): SupabaseClient => (split ??= connect(scopedFetch(accountForDatabase)));

/** Sees every account. Only for finding out whose something is (accounts.ts). */
export const allDb = (): SupabaseClient => (all ??= connect());
