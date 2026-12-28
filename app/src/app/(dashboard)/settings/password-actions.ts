"use server";

import { createClient } from "@supabase/supabase-js";
import { requireOwner } from "@/lib/auth";
import { authClient } from "@/lib/supabase/server";

const SHORTEST = 10; // same as in the setup (kit/setup.mjs)
const LONGEST = 72; // Supabase doesn't look at what comes after that

/**
 * Settings > Login > Change password. The password you have now is asked too: somebody who finds the app open can't lock the owner out.
 * Other devices have to log in again. Returns what is wrong, or null when it is changed.
 */
export async function changePassword(now: string, next: string): Promise<string | null> {
  const { email } = await requireOwner(); // with two-step login on, this needs a session that passed the code
  if (typeof now !== "string" || typeof next !== "string" || !now) return "Type the password you have now.";
  if (next.length < SHORTEST) return `Use at least ${SHORTEST} characters for the new password.`;
  if (Buffer.byteLength(next) > LONGEST) return `Use at most ${LONGEST} characters for the new password.`;
  if (next === now) return "The new password is the same as the one you have now.";

  // Checked apart from the login of this device, which stays as it is.
  const check = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: wrong } = await check.auth.signInWithPassword({ email, password: now });
  if (wrong) return wrong.status === 429 ? "Too many tries. Wait a few minutes and try again." : wrong.code === "invalid_credentials" ? "That isn't the password you have now." : `Your password couldn't be checked: ${wrong.message}`;
  await check.auth.signOut({ scope: "local" }).catch(() => null);

  const { auth } = await authClient();
  const { error } = await auth.updateUser({ password: next, current_password: now });
  if (error) return error.code === "weak_password" ? "That password is too easy to guess. Choose another one." : `Your password wasn't changed: ${error.message}`;
  await auth.signOut({ scope: "others" }).catch(() => null);
  return null;
}
