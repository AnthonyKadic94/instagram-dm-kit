import { after } from "next/server";
import { accountOfInstagram, UnknownAccount } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { verifySignature } from "@/lib/instagram";
import { dedupeKey, type WebhookPayload } from "@/lib/engine";
import { handleClaimed } from "@/lib/queue";
import { sameSecret } from "@/lib/same-secret";

export const maxDuration = 60;

/** Meta calls this once when you set up the webhook in the developer dashboard. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && sameSecret(token, process.env.IG_VERIFY_TOKEN)) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

/**
 * Every comment / DM / button tap arrives here. We verify Meta's signature,
 * store the raw event (so nothing is lost), answer 200 straight away and do
 * the work right after the response. /api/cron retries anything that failed.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  // Meta may batch several entries; store each separately so dedupe works per event.
  const singles: WebhookPayload[] = [];
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) singles.push({ object: payload.object, entry: [{ ...entry, changes: [change], messaging: undefined }] });
    for (const m of entry.messaging || []) singles.push({ object: payload.object, entry: [{ ...entry, changes: undefined, messaging: [m] }] });
  }

  const saved: { id: number; payload: WebhookPayload }[] = [];
  let lost = false;
  for (const p of singles) {
    const account = await accountOfInstagram(p.entry?.[0]?.id).catch((e) => (e instanceof UnknownAccount ? null : 1)); // could not look it up: saved anyway, and tried again later
    if (account === null) continue; // an account the owner removed: nothing of it is kept
    const { data, error } = await db().from("webhook_events").insert({ payload: p, dedupe_key: dedupeKey(p, account), attempts: 1 }).select("id").single();
    if (data) saved.push({ id: data.id, payload: p });
    else if (error && error.code !== "23505") { // 23505 = duplicate, ignore
      lost = true;
      console.error("webhook store failed", error.message);
    }
  }

  after(async () => {
    for (const e of saved) await handleClaimed(e.id, e.payload);
  });
  // Not saved: Meta sends it again later. What was saved is recognised then and not handled twice.
  if (lost) return new Response("Try again", { status: 500 });
  return new Response("EVENT_RECEIVED", { status: 200 });
}
