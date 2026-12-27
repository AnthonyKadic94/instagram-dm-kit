import "server-only";
import { unstable_cache } from "next/cache";
import { withAccount } from "./account-scope";
import { newestRow, storeRow } from "./stored";
import { db } from "./supabase/admin";

/**
 * Two-step login (optional): a code from an app on the phone, besides the password. Supabase checks the code; a session that passed
 * it says "aal2". Whether it is needed is a row in `events`, because the password alone also gives a valid, but weaker, session.
 */
export const TYPE = "two_step"; // { on }
export const TWO_STEP_TAG = "two-step";

/** One login for all Instagram accounts, so always kept with the first. */
const read = () => withAccount(1, async () => (await newestRow<{ on?: boolean }>(db(), TYPE))?.meta.on === true);
/** Remembered for a minute: this is asked at every click. An error is not "off": it goes up, and the page doesn't open. */
export const twoStepOn = unstable_cache(read, ["two-step-v1"], { revalidate: 60, tags: [TWO_STEP_TAG] });

export async function saveTwoStep(on: boolean) {
  const problem = await withAccount(1, () => storeRow(db(), TYPE, { on }));
  if (problem) throw new Error(problem);
}
