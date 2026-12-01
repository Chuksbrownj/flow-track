import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { appSettings } from "@/db/schema";
import { ATTENDANCE_EDIT_HOURS, CHECKIN_CUTOFF_HOUR, TRAINING_DAYS } from "@/lib/date";

export const TRAINING_DAYS_SETTING_KEY = "training_days";
export const CHECKIN_CUTOFF_SETTING_KEY = "checkin_cutoff_hour";
export const ATTENDANCE_EDIT_HOURS_SETTING_KEY = "attendance_edit_hours";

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

export function normalizeCutoffHour(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 23 ? n : CHECKIN_CUTOFF_HOUR;
}

export function normalizeEditHours(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 720 ? n : ATTENDANCE_EDIT_HOURS;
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

export type AttendanceSettings = {
  trainingDays: number[];
  cutoffHour: number;
  editHours: number;
};

export async function getAttendanceSettings(): Promise<AttendanceSettings> {
  try {
    const rows = await db()
      .select({ key: appSettings.key, value: appSettings.value })
      .from(appSettings)
      .where(
        inArray(appSettings.key, [
          TRAINING_DAYS_SETTING_KEY,
          CHECKIN_CUTOFF_SETTING_KEY,
          ATTENDANCE_EDIT_HOURS_SETTING_KEY,
        ])
      );
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    const rawDays = byKey.get(TRAINING_DAYS_SETTING_KEY);
    const rawCutoff = byKey.get(CHECKIN_CUTOFF_SETTING_KEY);
    const rawEdit = byKey.get(ATTENDANCE_EDIT_HOURS_SETTING_KEY);

    return {
      trainingDays: rawDays ? normalizeTrainingDays(JSON.parse(rawDays)) : [...TRAINING_DAYS],
      cutoffHour: rawCutoff ? normalizeCutoffHour(rawCutoff) : CHECKIN_CUTOFF_HOUR,
      editHours: rawEdit ? normalizeEditHours(rawEdit) : ATTENDANCE_EDIT_HOURS,
    };
  } catch {
    return {
      trainingDays: [...TRAINING_DAYS],
      cutoffHour: CHECKIN_CUTOFF_HOUR,
      editHours: ATTENDANCE_EDIT_HOURS,
    };
  }
}
