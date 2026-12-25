import { getOwnerEmail } from "@/lib/auth";
import { applyFilter, cleanFilter, MAY_EMAIL } from "@/lib/contacts";
import { db } from "@/lib/supabase/admin";

const COLUMNS = ["email", "name", "username", "may_email", "permission_date", "permission_text", "is_follower", "tags", "created_at", "last_interaction_at"];

/** Download of contacts as a CSV file (owner only), to import into a mailing service or for a GDPR access request. */
export async function GET(req: Request) {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });

  const params = new URL(req.url).searchParams;
  const filter = cleanFilter(params.get("f"));
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const all = db().from("contacts").select("username,name,email,is_follower,newsletter_status,newsletter_consent_at,newsletter_consent_text,tags,created_at,last_interaction_at");
    const { data, error } = await applyFilter(all, filter, params.get("q") || "").order("created_at").order("id").range(from, from + 999);
    if (error) return new Response("The contacts couldn't be loaded. Try again.", { status: 500 }); // never half a list
    for (const c of data || []) rows.push({ ...c, may_email: MAY_EMAIL[c.newsletter_status] ?? "No", permission_date: c.newsletter_consent_at, permission_text: c.newsletter_consent_text });
    if (!data || data.length < 1000) break;
  }
  const cell = (v: unknown) => {
    const s = Array.isArray(v) ? v.join("|") : v == null ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // CSV injection guard
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const csv = [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].join("\n");
  return new Response("\uFEFF" + csv, { // the mark at the start makes Excel show accents and emoji correctly
    headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="contacts-${filter}-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
