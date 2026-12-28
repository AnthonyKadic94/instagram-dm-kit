import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Compares a secret without giving away, by how long it takes, how much of it was right. Nothing set up means: never the same. */
export function sameSecret(given: string | null | undefined, secret: string | undefined) {
  if (!given || !secret) return false;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(secret));
}
