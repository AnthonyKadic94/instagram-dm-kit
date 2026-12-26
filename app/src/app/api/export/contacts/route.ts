import { getOwnerEmail } from "@/lib/auth";
import { applyFilter, cleanFilter, gaveConsent } from "@/lib/contacts";
import { db } from "@/lib/supabase/admin";

/** The date and the question are the proof of the consent (GDPR art. 7). They stay empty for somebody without consent. */
const COLUMNS = ["email", "name", "username", "marketing_consent", "consent_date", "consent_question", "follows_you"];

/** Download of contacts as a CSV file (owner only), to import into a mailing service or for a GDPR access request. */
export async function GET(req: Request) {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });

  const params = new URL(req.url).searchParams;
  const filter = cleanFilter(params.get("f"));
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const all = db().from("contacts").select("username,name,email,is_follower,newsletter_status,newsletter_consent_at,newsletter_consent_text");
    const { data, error } = await applyFilter(all, filter, params.get("q") || "").order("created_at").order("id").range(from, from + 999);
    if (error) return new Response("The contacts couldn't be loaded. Try again.", { status: 500 }); // never half a list
    for (const c of data || []) {
      const yes = gaveConsent(c.newsletter_status);
      rows.push({ ...c, marketing_consent: yes ? "Yes" : "No", consent_date: yes ? c.newsletter_consent_at : null, consent_question: yes ? c.newsletter_consent_text : null, follows_you: c.is_follower === null ? null : c.is_follower ? "Yes" : "No" });
    }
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
