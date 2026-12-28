import "server-only";
import { Resend } from "resend";
import { firstAccountOnly } from "./accounts";
import { ownerDetails } from "./details";
import { db } from "./supabase/admin";

let resend: Resend | null = null;
function client() {
  if (!process.env.RESEND_API_KEY) return null;
  resend ??= new Resend(process.env.RESEND_API_KEY);
  return resend;
}

export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function emailEnabled() {
  return !!process.env.RESEND_API_KEY;
}

/** The key is there and it is known from which address to send. */
export async function senderReady() {
  return emailEnabled() && !!(await from()).from;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Very small text → HTML: blank line = paragraph, [label](url) = link, **bold**. */
export function textToHtml(text: string) {
  return text
    .split(/\n{2,}/)
    .map((p) => {
      let h = esc(p).replace(/\n/g, "<br>");
      h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" style="color:#4f46e5">$1</a>');
      h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      return `<p style="margin:0 0 16px;line-height:1.6">${h}</p>`;
    })
    .join("");
}

function layout(inner: string, footer: string) {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;padding:32px 20px"><div style="background:#fff;border-radius:12px;padding:32px">${inner}</div>
<div style="font-size:12px;color:#777;padding:16px 8px;line-height:1.5">${footer}</div></div></body></html>`;
}

async function from() {
  const [{ data }, details] = await Promise.all([db().from("settings").select("email_from, email_reply_to, brand_name").eq("id", 1).single(), ownerDetails(db()).catch(() => null)]);
  return {
    from: data?.email_from || (await firstAccountOnly(process.env.EMAIL_FROM)) || "",
    replyTo: data?.email_reply_to || (await firstAccountOnly(process.env.EMAIL_REPLY_TO)) || undefined,
    brand: details?.name || (data?.brand_name === "My Business" ? "" : data?.brand_name) || "",
  };
}

async function log(contactId: string | null, kind: string, subject: string, providerId: string | null, status: string) {
  await db().from("email_log").insert({ contact_id: contactId, kind, subject, provider_id: providerId, status });
}

const PER_DAY = 3;
/** Anybody can fill in somebody else's address in the chat: the app may not be used to flood it. */
async function enough(contactId: string) {
  const since = new Date(Date.now() - 86400_000).toISOString();
  const { count } = await db().from("email_log").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("status", "sent").gte("created_at", since);
  return (count ?? 0) >= PER_DAY;
}

/** Transactional: the resource the person asked for. */
export async function sendResourceEmail(opts: {
  contactId: string;
  to: string;
  subject: string;
  body: string;
  resourceUrl?: string | null;
  resourceTitle?: string | null;
}) {
  const c = client();
  if (!c) return { skipped: true as const };
  const f = await from();
  if (!f.from || (await enough(opts.contactId))) return { skipped: true as const };
  const button = opts.resourceUrl
    ? `<p style="margin:24px 0"><a href="${esc(opts.resourceUrl)}" style="background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(opts.resourceTitle || "Open the resource")}</a></p>`
    : "";
  const html = layout(
    textToHtml(opts.body) + button,
    `You're getting this one-off email because you asked for it on Instagram. We won't email you again unless you subscribed to the newsletter.<br>${esc(f.brand)} · <a href="${appUrl()}/privacy" style="color:#777">Privacy</a>`,
  );
  const { data, error } = await c.emails.send({ from: f.from, replyTo: f.replyTo, to: opts.to, subject: opts.subject, html });
  await log(opts.contactId, "resource", opts.subject, data?.id ?? null, error ? `error: ${error.message}` : "sent");
  if (error) throw new Error(error.message);
  return { id: data?.id };
}

/** From Settings, to the owner's own login address. Returns an error text, or null when Resend accepted it. */
export async function sendTestEmail(to: string): Promise<string | null> {
  const c = client(), f = await from();
  if (!c || !f.from) return "Email sending isn't set up yet.";
  const html = layout(textToHtml("Hey! 👋\n\nThis is a test from your own app. Emails to your contacts look like this and come from the same address."), esc(f.brand));
  const { error } = await c.emails.send({ from: f.from, replyTo: f.replyTo, to, subject: "It works: your app can send emails", html });
  return error?.message ?? null;
}
