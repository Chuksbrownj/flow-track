import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appSettings } from "@/db/schema";
import { TRAINING_DAYS } from "@/lib/date";

export const TRAINING_DAYS_SETTING_KEY = "training_days";

export function normalizeTrainingDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...TRAINING_DAYS];
  const valid = Array.from(
    new Set(
      raw
        .map((item) => Number(item))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    )
  ).sort((a, b) => a - b);
  return valid.length > 0 ? valid : [...TRAINING_DAYS];
}

export async function getTrainingDays(): Promise<number[]> {
  try {
    const [row] = await db()
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, TRAINING_DAYS_SETTING_KEY))
      .limit(1);
    if (!row) return [...TRAINING_DAYS];
    return normalizeTrainingDays(JSON.parse(row.value));
  } catch {
    return [...TRAINING_DAYS];
  }
}
