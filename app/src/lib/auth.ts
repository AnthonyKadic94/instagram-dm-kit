import "server-only";
import { redirect } from "next/navigation";
import { authClient } from "./supabase/server";
import { isEnded, loginRules } from "./two-step";

export function isOwnerEmail(email: string | undefined | null) {
  const owner = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  return !!owner && !!email && email.toLowerCase() === owner;
}

/** Who gave the right password, and whether the code from the phone is still missing. Only the login page needs this difference. */
export async function loginState(): Promise<{ email: string | null; needsCode: boolean }> {
  const supabase = await authClient();
  // getClaims verifies the login token locally (asymmetric signing keys), so no round trip to Supabase per click.
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  if (!data || !isOwnerEmail(email)) return { email: null, needsCode: false };
  const rules = await loginRules();
  if (isEnded(rules, data.claims)) return { email: null, needsCode: false };
  return { email, needsCode: data.claims.aal !== "aal2" && rules.twoStep };
}

/** The signed-in owner's email, or null. For API routes, which answer 401 instead of redirecting. */
export async function getOwnerEmail() {
  const { email, needsCode } = await loginState();
  return needsCode ? null : email;
}

/** Call at the top of every dashboard page and server action. */
export async function requireOwner() {
  const email = await getOwnerEmail();
  if (!email) redirect("/login");
  return { email };
}
