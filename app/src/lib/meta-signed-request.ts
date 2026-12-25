import "server-only";
import crypto from "node:crypto";

/** Parses Meta's signed_request (used by the data deletion + deauthorize callbacks). */
export function parseSignedRequest(signed: string): { user_id?: string; algorithm?: string } | null {
  const secret = process.env.IG_APP_SECRET;
  if (!secret || !signed?.includes(".")) return null;
  const [sig, payload] = signed.split(".", 2);
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const given = Buffer.from(sig.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
}
