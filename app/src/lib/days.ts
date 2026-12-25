import { TIME_ZONE } from "./timezone";

/** Days as the owner sees them, "2026-12-23". */
const brussels = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayOf = (when: string | number | Date) => brussels.format(new Date(when));

/** Exactly 52 weeks. */
export const YEAR = 364;

/** The last days, oldest first, ending today. */
export function lastDays(count = YEAR, now: number | Date = Date.now()) {
  const today = Date.parse(`${dayOf(now)}T12:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}
