"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { appSettings } from "@/db/schema";
import { requireStaff } from "@/lib/auth-guard";
import { recordAudit } from "@/lib/audit";
import { formatCutoffHour, formatTrainingDays } from "@/lib/date";
import {
  ATTENDANCE_EDIT_HOURS_SETTING_KEY,
  CHECKIN_CUTOFF_SETTING_KEY,
  TRAINING_DAYS_SETTING_KEY,
} from "@/lib/training-days";
import type { ActionResult } from "@/lib/actions/utils";

export async function updateTrainingDays(days: number[]): Promise<ActionResult> {
  const staff = await requireStaff();

  const valid = Array.from(
    new Set(
      days
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
  ).sort((a, b) => a - b);

  if (valid.length === 0) {
    return { ok: false, error: "Select at least one training day of the week." };
  }

  try {
    await db()
      .insert(appSettings)
      .values({
        key: TRAINING_DAYS_SETTING_KEY,
        value: JSON.stringify(valid),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: JSON.stringify(valid),
          updatedAt: new Date(),
        },
      });
  } catch {
    return { ok: false, error: "Could not save training days. Try again." };
  }

  const label = formatTrainingDays(valid);
  await recordAudit({
    actorId: staff.id,
    actorName: staff.name ?? null,
    actorRole: staff.role ?? "admin",
    action: "training_days_updated",
    entityType: "settings",
    entityId: TRAINING_DAYS_SETTING_KEY,
    summary: `Updated training days to ${label}`,
  });

  revalidatePath("/settings");
  revalidatePath("/attendance");
  revalidatePath("/how-to-use");
  revalidatePath("/portal");
  revalidatePath("/dashboard");

  return { ok: true, message: `Training days updated to ${label}.` };
}

export async function updateAttendanceTiming(
  cutoffHour: number,
  editHours: number
): Promise<ActionResult> {
  const staff = await requireStaff();

  const cutoff = Number(cutoffHour);
  const edit = Number(editHours);

  if (!Number.isInteger(cutoff) || cutoff < 1 || cutoff > 23) {
    return { ok: false, error: "Check-in cutoff hour must be between 1:00 AM and 11:00 PM GMT." };
  }
  if (!Number.isInteger(edit) || edit < 1 || edit > 720) {
    return { ok: false, error: "Edit window must be a whole number of hours between 1 and 720." };
  }

  try {
    const now = new Date();
    await Promise.all([
      db()
        .insert(appSettings)
        .values({ key: CHECKIN_CUTOFF_SETTING_KEY, value: String(cutoff), updatedAt: now })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: String(cutoff), updatedAt: now },
        }),
      db()
        .insert(appSettings)
        .values({ key: ATTENDANCE_EDIT_HOURS_SETTING_KEY, value: String(edit), updatedAt: now })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: String(edit), updatedAt: now },
        }),
    ]);
  } catch {
    return { ok: false, error: "Could not save attendance timing settings. Try again." };
  }

  await recordAudit({
    actorId: staff.id,
    actorName: staff.name ?? null,
    actorRole: staff.role ?? "admin",
    action: "updated",
    entityType: "settings",
    entityId: "attendance_timing",
    summary: `Updated check-in cutoff to ${formatCutoffHour(cutoff)} and edit window to ${edit}h`,
  });

  revalidatePath("/settings");
  revalidatePath("/attendance");
  revalidatePath("/how-to-use");
  revalidatePath("/portal");
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: `Attendance timing saved (${formatCutoffHour(cutoff)} cutoff, ${edit}-hour edit window).`,
  };
}
