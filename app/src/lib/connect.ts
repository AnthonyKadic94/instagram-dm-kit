import "server-only";
import { db } from "./supabase/admin";
import { clearCredsCache, getTokenAccount, subscribeApp } from "./instagram";

/**
 * "Connect Instagram" button: Meta's login window for this app's own Meta app.
 * Only offered when the Meta app id, login configuration id and app secret are set.
 * Docs: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
 */
const VERSION = process.env.META_GRAPH_VERSION || "v27.0";

export const canConnect = () => !!(process.env.APP_URL && process.env.IG_APP_ID && process.env.IG_CONFIG_ID && process.env.IG_APP_SECRET);
export const callbackUrl = () => `${(process.env.APP_URL || "").replace(/\/$/, "")}/api/meta/callback`;

export function loginUrl(state: string) {
  const q = new URLSearchParams({ client_id: process.env.IG_APP_ID!, config_id: process.env.IG_CONFIG_ID!, redirect_uri: callbackUrl(), response_type: "code", state });
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${q}`;
}

/** Swaps the one-time code from the login window for the access token. */
async function exchangeCode(code: string): Promise<string> {
  const ask = async (extra: Record<string, string>) => {
    const body = new URLSearchParams({ client_id: process.env.IG_APP_ID!, client_secret: process.env.IG_APP_SECRET!, code, ...extra });
    const res = await fetch(`https://graph.facebook.com/${VERSION}/oauth/access_token`, { method: "POST", body, cache: "no-store" });
    return (await res.json().catch(() => ({}))) as { access_token?: string; error?: { message?: string } };
  };
  // Meta's guide leaves redirect_uri out, its general login guide requires it: try both.
  let r = await ask({ redirect_uri: callbackUrl() });
  if (!r.access_token) r = await ask({});
  if (!r.access_token) throw new Error(r.error?.message || "Meta didn't return an access token.");
  return r.access_token;
}

/** Finishes the login: checks and saves the token, then switches on the notifications. Returns the username. */
export async function finishConnect(code: string): Promise<string> {
  const token = await exchangeCode(code);
  const account = await getTokenAccount(token);
  const { error } = await db()
    .from("settings")
    .update({ access_token: token, ig_user_id: account.id, ig_username: account.username, token_expires_at: null, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw new Error(error.message);
  clearCredsCache();
  await subscribeApp();
  return account.username;
}
