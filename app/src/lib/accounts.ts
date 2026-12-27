import "server-only";
import { fixedAccount } from "./account-scope";
import { allDb } from "./supabase/admin";

/** The Instagram accounts in this app, and which one it is about now. */
export type Account = { id: number; igUserId: string | null; username: string | null };
export const ACCOUNT_COOKIE = "ig_account";

const FRESH = 60_000;
/** `removed` = taken out of the app by the owner. Account 1 can be one of them, so never count on it being there. */
type Known = { list: Account[]; removed: { id: number; at: number }[]; ready: boolean; at: number };
let known: Known | null = null;
let asking: Promise<Known> | null = null;
export const forgetAccounts = () => { known = null; asking = null; };

async function read(): Promise<Known> {
  const [first, more] = await Promise.all([
    allDb().from("settings").select("*").eq("id", 1).maybeSingle(),
    allDb().from("account_settings").select("id, ig_user_id, ig_username, removed_at").order("id"),
  ]);
  const missing = !!more.error && ["42P01", "PGRST205"].includes(more.error.code); // before the database step of this version
  if (more.error && !missing) throw new Error(more.error.message); // never guess: that could mix two accounts
  type Row = { id: number; ig_user_id?: string | null; ig_username?: string | null; removed_at?: string | null };
  const account = (r: Row): Account => ({ id: r.id, igUserId: r.ig_user_id ?? null, username: r.ig_username ?? null });
  if (first.error && !missing) throw new Error(first.error.message);
  const rows: Row[] = [first.data ?? { id: 1 }, ...(more.data || [])];
  const list = rows.filter((r) => !r.removed_at).map(account).map((a) => (a.id === 1 ? { ...a, igUserId: a.igUserId || process.env.IG_USER_ID || null } : a));
  const removed = rows.flatMap((r) => (r.removed_at ? [{ id: r.id, at: Date.parse(r.removed_at) }] : []));
  return { list, removed, ready: !missing, at: Date.now() };
}

async function load(fresh = false): Promise<Known> {
  if (!fresh && known && Date.now() - known.at < (known.ready ? FRESH : 10_000)) return known;
  asking ??= read().then((r) => (known = r)).finally(() => { asking = null; });
  return asking;
}

export const accounts = async (fresh = false) => (await load(fresh)).list;
/** False until the database step of this version was done: then there is only one account. */
export const canHaveMore = async () => (await load()).ready;
export const removedAccounts = async () => (await load()).removed;

async function chosen(): Promise<number> {
  let value: string | undefined, action = false;
  try {
    const { cookies, headers } = await import("next/headers");
    value = (await cookies()).get(ACCOUNT_COOKIE)?.value;
    action = (await headers()).has("next-action");
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // Next.js: this page has to be made per visit
    const list = await accounts();
    if (list.length > 1) throw new Error("This has to say which Instagram account it is for (withAccount).");
    return list[0].id;
  }
  const { list, removed } = await load();
  if (!/^\d{1,6}$/.test(value || "")) return list[0].id;
  const id = Number(value), has = (l: Account[]) => l.some((a) => a.id === id);
  if (has(list) || (!removed.some((r) => r.id === id) && has(await accounts(true)))) return id;
  // A window that was still open with an account that is gone: what is saved there must not end up in the other account.
  if (action) throw new Error("This account is no longer in the app. Reload the page.");
  return list[0].id;
}

/** The account of withAccount(), else the one the owner chose in the menu. */
export const currentAccount = async (): Promise<number> => fixedAccount() ?? chosen();
export const accountForDatabase = async () => ((await canHaveMore()) ? currentAccount() : null);

/** Settings in Vercel are from the time of one account, and belong to that one. */
export const firstAccountOnly = async (value: string | undefined) => ((await currentAccount()) === 1 ? value : undefined);

/** Something for an Instagram account that isn't in the app (any more). */
export class UnknownAccount extends Error {}

/** For which account Instagram sent something. Never a guess when there are more, or were more. */
export async function accountOfInstagram(igUserId: string | undefined): Promise<number> {
  const find = (list: Account[]) => list.find((a) => a.igUserId === igUserId)?.id;
  let list = await accounts();
  let id = igUserId ? find(list) : undefined;
  if (id === undefined && igUserId && (await canHaveMore())) id = find((list = await accounts(true))); // connected a moment ago
  if (id !== undefined) return id;
  if (list.length === 1 && !(await removedAccounts()).length) return list[0].id;
  throw new UnknownAccount("This came in for an Instagram account that isn't in this app.");
}

/** Whose row this is, for public links: a visitor hasn't chosen an account. Null when there is no such row. */
export async function accountOfRow(table: "runs" | "contacts", column: string, value: string): Promise<number | null> {
  const ready = await canHaveMore();
  const { data, error } = await allDb().from(table).select(ready ? "account" : "id").eq(column, value).maybeSingle();
  if (error || !data) return null;
  return ready ? (data as unknown as { account: number }).account : 1;
}
