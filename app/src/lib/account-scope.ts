import { AsyncLocalStorage } from "node:async_hooks";

/**
 * One app, several Instagram accounts, strictly apart. The split is made here and nowhere else: every request to the database passes
 * scopedFetch, which adds the account to it. A page or a new feature can't forget it.
 *   account 1       has its settings in the table `settings`
 *   every other one has them in `account_settings`; the code just asks for `settings` with id 1
 * No "server-only" here: the Claude tools (mcp/server.mts) use this too.
 */
const inside = new AsyncLocalStorage<number>();

/** Does the work for this account, whatever account the owner is looking at. For everything that doesn't come from a page. */
export const withAccount = <T>(account: number, work: () => T | PromiseLike<T>): Promise<T> => inside.run(account, async () => await work());
export const fixedAccount = () => inside.getStore();

/** Not split: what comes in from Instagram (it says itself for which account it is) and the list of database steps. */
export const SHARED = ["webhook_events", "app_migrations", "account_settings"];

/** An Instagram user has one number per account. In case Instagram ever gives the same one twice: `igsid` is unique in the database. */
const mark = (account: number) => `${account}~`;

/** The same request, for one account only. */
export function scopeRequest(address: string, init: RequestInit | undefined, account: number): { url: string; init: RequestInit | undefined } {
  const url = new URL(address);
  const [, path] = url.pathname.match(/\/rest\/v1\/(.+)$/) || [];
  if (!path) return { url: address, init }; // files and logging in
  const same = (to: string) => { url.pathname = url.pathname.slice(0, -path.length) + to; };
  const method = (init?.method || "GET").toUpperCase();
  const body = () => (typeof init?.body === "string" ? JSON.parse(init.body) : {});

  if (path.startsWith("rpc/")) {
    if (!path.startsWith("rpc/stats_")) throw new Error(`${path} doesn't know about accounts.`);
    same(path.replace("rpc/", "rpc/account_"));
    return { url: url.href, init: { ...init, method: "POST", body: JSON.stringify({ ...body(), for_account: account }) } };
  }
  if (SHARED.includes(path)) return { url: address, init };
  if (path === "settings") {
    if (account === 1) return { url: address, init };
    if (method === "POST" || url.searchParams.get("id") !== "eq.1") throw new Error("Settings are read and changed with id 1.");
    same("account_settings");
    url.searchParams.set("id", `eq.${account}`);
    return { url: url.href, init };
  }
  const own = (row: Record<string, unknown>) => (account > 1 && typeof row.igsid === "string" ? { ...row, igsid: mark(account) + row.igsid } : row);
  const id = url.searchParams.get("igsid");
  if (id && account > 1) {
    if (!id.startsWith("eq.")) throw new Error("Look up igsid with eq.");
    url.searchParams.set("igsid", `eq.${mark(account)}${id.slice(3)}`);
  }
  if (method === "POST") {
    const rows = body();
    const add = (row: Record<string, unknown>) => ({ ...own(row), account });
    const columns = url.searchParams.get("columns");
    if (columns) url.searchParams.set("columns", `${columns},"account"`);
    return { url: url.href, init: { ...init, body: JSON.stringify(Array.isArray(rows) ? rows.map(add) : add(rows)) } };
  }
  url.searchParams.append("account", `eq.${account}`);
  return { url: url.href, init: method === "PATCH" ? { ...init, body: JSON.stringify(own(body())) } : init };
}

/** `which` gives the account, or null for a database that doesn't know accounts yet: there is only one then. */
export function scopedFetch(which: () => Promise<number | null>): typeof fetch {
  return async (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    if (!address.includes("/rest/v1/")) return fetch(input, init);
    const shared = SHARED.includes(new URL(address).pathname.split("/rest/v1/")[1]);
    const account = shared ? null : await which();
    if (account === null) return fetch(input, init);
    const ask = scopeRequest(address, init, account);
    const res = await fetch(ask.url, ask.init);
    if (account === 1 || !res.body) return res;
    const text = await res.text(); // a quote inside somebody's message is written as \", so this only finds the column itself
    const headers = new Headers(res.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    return new Response(text ? text.replaceAll(`"igsid":"${mark(account)}`, '"igsid":"') : null, { status: res.status, statusText: res.statusText, headers });
  };
}
