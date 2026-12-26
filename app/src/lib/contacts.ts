/** The contact list and its download use the same filters, so the numbers on the page always match the file. */
export const FILTERS = [
  { key: "all", label: "Everyone" },
  { key: "email", label: "Left their email" },
  { key: "subscribed", label: "Gave consent" },
  { key: "noconsent", label: "No consent" },
  { key: "followers", label: "Follow you" },
] as const;
export type ContactFilter = (typeof FILTERS)[number]["key"];

export const cleanFilter = (f: unknown): ContactFilter => FILTERS.find((x) => x.key === f)?.key ?? "all";

type Query = { eq(k: string, v: unknown): Query; neq(k: string, v: unknown): Query; not(k: string, op: string, v: unknown): Query; or(q: string): Query };

/** Gives back the same query, with the filter and search added. */
export function applyFilter<T>(query: T, filter: ContactFilter, search = ""): T {
  return narrow(query as Query, filter, search) as T;
}

function narrow(query: Query, filter: ContactFilter, search: string): Query {
  const s = search.replace(/[%,()"\\]/g, "").trim();
  if (s) query = query.or(`username.ilike.%${s}%,email.ilike.%${s}%,name.ilike.%${s}%`);
  if (filter === "email") return query.not("email", "is", null);
  if (filter === "subscribed") return query.eq("newsletter_status", "subscribed").not("email", "is", null);
  if (filter === "noconsent") return query.neq("newsletter_status", "subscribed").not("email", "is", null);
  if (filter === "followers") return query.eq("is_follower", true);
  return query;
}

/** May you send them emails? "pending" and "unsubscribed" come from the time when the app sent newsletters itself. */
export const MAY_EMAIL: Record<string, string> = { subscribed: "Yes", pending: "Not confirmed", unsubscribed: "Unsubscribed", none: "No" };

/** Marketing consent: only a clear yes counts. Somebody who unsubscribed or never confirmed is a no. */
export const gaveConsent = (status: string) => status === "subscribed";
