import type { SupabaseClient } from "@supabase/supabase-js";
import { newestRow, storeRow } from "./stored";
import type { Step } from "./types";

/**
 * Who the owner is, for the public privacy page and under the emails. The setup doesn't ask this: it is filled in under
 * Settings → Your details, and only needed once an automation asks people for their email.
 * db is passed in, because the Claude tools (mcp/server.mts) use this too.
 */
export type Details = { name: string; email: string; address: string };
const TYPE = "owner_details";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
export const cleanDetails = (raw: { name?: unknown; email?: unknown; address?: unknown }): Details => ({ name: text(raw.name, 120), email: text(raw.email, 200).toLowerCase(), address: text(raw.address, 300) });

export async function ownerDetails(db: SupabaseClient): Promise<Details> {
  const row = await newestRow<Partial<Details>>(db, TYPE);
  if (row) return cleanDetails(row.meta);
  // Installed before 1.42: the setup asked for these.
  return cleanDetails({ name: process.env.PRIVACY_CONTROLLER, email: process.env.PRIVACY_CONTACT_EMAIL, address: process.env.PRIVACY_ADDRESS });
}

/** Returns an error text, or null when it worked. */
export async function saveDetails(db: SupabaseClient, raw: Parameters<typeof cleanDetails>[0]): Promise<string | null> {
  const d = cleanDetails(raw);
  if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) return "That contact email doesn't look right.";
  return storeRow(db, TYPE, d);
}

export const complete = (d: Details) => !!(d.name && d.email);

/** What is still missing in Settings before this automation can be turned on. */
export type Missing = "details" | "sender" | null;
export const MISSING = {
  details: { short: "Fill in your details first", why: "This automation asks people for their email. Your privacy page has to say who you are.", button: "Fill in my details", href: "/settings#details" },
  sender: { short: "Set up email sending first", why: "This automation also sends an email, but email sending isn't set up yet. Set it up, or turn off “Also send it by email”.", button: "Set up email", href: "/settings#email" },
} as const;

export function missingSetup(steps: Step[], ready: { details: boolean; sender: boolean }): Missing {
  const asks = steps.some((s) => s.type === "ask_email");
  if (asks && !ready.details) return "details";
  if (asks && !ready.sender && steps.some((s) => s.type === "deliver" && s.send_email)) return "sender";
  return null;
}
