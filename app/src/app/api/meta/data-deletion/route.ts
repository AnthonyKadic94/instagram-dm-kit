import crypto from "node:crypto";
import { withAccount } from "@/lib/account-scope";
import { accounts } from "@/lib/accounts";
import { appUrl } from "@/lib/email";
import { forgetPerson } from "@/lib/forget";
import { parseSignedRequest } from "@/lib/meta-signed-request";
import { simplePage } from "@/lib/simple-page";

/** Meta "Data Deletion Request URL": deletes everything stored about that Instagram user. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => new FormData());
  const data = parseSignedRequest(String(form.get("signed_request") || ""));
  if (!data?.user_id) return new Response("Invalid signed_request", { status: 400 });
  for (const a of await accounts()) {
    const problem = await withAccount(a.id, () => forgetPerson(String(data.user_id)));
    if (problem) return new Response("Not deleted, try again", { status: 500 });
  }
  const code = crypto.randomBytes(8).toString("hex");
  return Response.json({ url: `${appUrl()}/api/meta/data-deletion?code=${code}`, confirmation_code: code });
}

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code");
  return simplePage("Data deletion", code ? `Your data deletion request (${code.replace(/[^a-f0-9]/g, "")}) has been processed. All data we stored about your Instagram account has been deleted.` : "Send a deletion request from Instagram's settings, or DM us to have your data deleted.");
}
