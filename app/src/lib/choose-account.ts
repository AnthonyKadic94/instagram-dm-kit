import "server-only";
import { cookies } from "next/headers";
import { ACCOUNT_COOKIE } from "./accounts";

/** Remembers on this device which Instagram account the owner looks at. Not secret, and useless without the login. */
export async function chooseAccount(id: number) {
  (await cookies()).set(ACCOUNT_COOKIE, String(id), { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}
