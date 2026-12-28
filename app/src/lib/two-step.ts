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
export const SINCE = "login_since"; // { at, keep }: logins from before the password was changed don't count, except the one that changed it
export const TWO_STEP_TAG = "two-step";

export type LoginRules = { twoStep: boolean; since: number; keep: string };
/** One login for all Instagram accounts, so always kept with the first. */
const read = (): Promise<LoginRules> => withAccount(1, async () => {
  const [step, since] = await Promise.all([newestRow<{ on?: boolean }>(db(), TYPE), newestRow<{ at?: number; keep?: string }>(db(), SINCE)]);
  return { twoStep: step?.meta.on === true, since: Number(since?.meta.at) || 0, keep: since?.meta.keep || "" };
});
/** Remembered for a minute: this is asked at every click. An error is not "off": it goes up, and the page doesn't open. */
export const loginRules = unstable_cache(read, ["login-rules-v1"], { revalidate: 60, tags: [TWO_STEP_TAG] });
export const twoStepOn = async () => (await loginRules()).twoStep;

const CLOCKS = 5; // seconds that the clocks of Supabase and Vercel may differ
/**
 * Was this login ended by changing the password? Supabase stops renewing it, but the token itself stays valid for up to an hour.
 * iat = when the token was made, in seconds.
 */
export const isEnded = (rules: LoginRules, login: { iat?: unknown; session_id?: unknown }) =>
  rules.since > 0 && login.session_id !== rules.keep && !(Number(login.iat) >= rules.since - CLOCKS);

async function save(type: string, meta: object) {
  const problem = await withAccount(1, () => storeRow(db(), type, meta));
  if (problem) throw new Error(problem);
}
export const saveTwoStep = (on: boolean) => save(TYPE, { on });
/** Every login from before now ends, except this one. */
export const endOtherLogins = (keep: string) => save(SINCE, { at: Math.floor(Date.now() / 1000), keep });
