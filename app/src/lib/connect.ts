import "server-only";
import { withAccount } from "./account-scope";
import { accounts, canHaveMore, currentAccount, forgetAccounts } from "./accounts";
import { allDb, db } from "./supabase/admin";
import { saveDetails } from "./details";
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

export type Connected = { account: number; username: string };

/**
 * Checks a token with Instagram and saves it, for the account that is chosen now or (add) as another account in this app.
 * A token of one account never ends up in another: that would mix their contacts and automations.
 */
export async function saveConnection(token: string, add: boolean): Promise<Connected> {
  const more = await canHaveMore();
  if (add && !more) throw new Error("The database needs one step first. Ask Claude Code in the folder of this app: “Finish the database update.”");
  const [list, current] = [await accounts(true), await currentAccount()];
  const me = await getTokenAccount(token, add ? list.map((a) => a.igUserId) : undefined);
  const row = { access_token: token, ig_user_id: me.id, ig_username: me.username, token_expires_at: null, updated_at: new Date().toISOString() };
  const here = list.find((a) => a.id === current);
  const there = list.find((a) => a.igUserId === me.id);
  let account = current;
  if (add && there) account = there.id; // it is in here already: this only renews its access
  else if (add) {
    const { data, error } = await allDb().from("account_settings").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    account = data.id;
  } else if (there && there.id !== current) throw new Error(`This is the access of @${me.username}, but you are looking at @${here?.username || "another account"}. Switch to @${me.username} first.`);
  else if (more && here?.igUserId && !there && here.username !== me.username) throw new Error(`This is the access of @${me.username}, and here is @${here.username}. To have both in this app, use “Add account”.`);

  await withAccount(account, async () => {
    if (add && !there) return saveDetails(db(), {}); // starts empty: who the owner is may be different here
    const { error } = await db().from("settings").update(row).eq("id", 1);
    if (error) throw new Error(error.message);
  });
  forgetAccounts();
  clearCredsCache();
  return { account, username: me.username };
}

/** Finishes the login: checks and saves the token, then switches on the notifications. */
export async function finishConnect(code: string, add = false): Promise<Connected> {
  const done = await saveConnection(await exchangeCode(code), add);
  await withAccount(done.account, subscribeApp);
  return done;
}
