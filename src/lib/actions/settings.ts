"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { appSettings } from "@/db/schema";
import { requireStaff } from "@/lib/auth-guard";
import { recordAudit } from "@/lib/audit";
import { formatTrainingDays } from "@/lib/date";
import { TRAINING_DAYS_SETTING_KEY } from "@/lib/training-days";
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
  revalidatePath("/portal");
  revalidatePath("/dashboard");

  return { ok: true, message: `Training days updated to ${label}.` };
}
