"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { authClient } from "@/lib/supabase/server";
import { saveTwoStep, TWO_STEP_TAG } from "@/lib/two-step";
import { APP } from "@/lib/name";

const changed = () => { revalidateTag(TWO_STEP_TAG, { expire: 0 }); revalidatePath("/settings"); };

/** A new code for the phone. It only counts after confirmTwoStep. */
export async function startTwoStep(): Promise<{ id: string; qr: string; secret: string } | { error: string }> {
  await requireOwner();
  const { mfa } = (await authClient()).auth;
  const { data: have, error: failed } = await mfa.listFactors();
  if (failed) return { error: failed.message };
  if (have.totp.length) return { error: "Two-step login is already on." };
  for (const f of have.all) if (f.status !== "verified") await mfa.unenroll({ factorId: f.id }); // an attempt that wasn't finished
  const { data, error } = await mfa.enroll({ factorType: "totp", issuer: APP });
  if (error) return { error: error.message };
  const svg = data.totp.qr_code.replace(/^data:image\/svg\+xml;utf-?8,/, "");
  return { id: data.id, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, secret: data.totp.secret };
}

/** Returns what is wrong, or null when it is on. */
export async function confirmTwoStep(id: string, code: string): Promise<string | null> {
  await requireOwner();
  const { mfa } = (await authClient()).auth;
  const { error } = await mfa.challengeAndVerify({ factorId: String(id), code: String(code).replace(/\D/g, "") });
  if (error) return "That code isn't right. Wait for the next one and try again.";
  try {
    await saveTwoStep(true);
  } catch {
    await mfa.unenroll({ factorId: String(id) }); // never half on: linked with the phone, but not asked for
    return "Two-step login couldn't be turned on. Try again.";
  }
  changed();
  return null;
}

export async function stopTwoStep(): Promise<string | null> {
  await requireOwner(); // while it is on, this needs a session that passed the code
  const { mfa } = (await authClient()).auth;
  const { data, error } = await mfa.listFactors();
  if (error) return error.message;
  for (const f of data.all) { const r = await mfa.unenroll({ factorId: f.id }); if (r.error) return r.error.message; }
  await saveTwoStep(false);
  changed();
  return null;
}
