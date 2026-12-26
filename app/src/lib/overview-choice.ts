import "server-only";
import { cleanMeasures, type Measure } from "./activity-shape";
import { newestRow, storeRow } from "./stored";
import { db } from "./supabase/admin";

const TYPE = "overview_settings";

/** What the Overview shows, the same on every device. */
export const chosenMeasures = async (): Promise<Measure[]> => cleanMeasures((await newestRow<{ measures?: unknown }>(db(), TYPE).catch(() => null))?.meta?.measures);

/** Returns an error text, or null when it worked. */
export const saveMeasures = (raw: unknown) => storeRow(db(), TYPE, { measures: cleanMeasures(raw) });
