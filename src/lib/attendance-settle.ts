import { and, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { attendance, trainees } from "@/db/schema";
import { currentMonth, daysAgoStr, isCheckinOpen, isTrainingDay, todayStr } from "@/lib/date";
import { getAttendanceSettings } from "@/lib/training-days";

let _settled = false;

export async function settleAttendance() {
  if (_settled) return;
  _settled = true;
  const today = todayStr();
  const yesterday = daysAgoStr(1);

  await db()
    .update(attendance)
    .set({ status: "absent" })
    .where(and(eq(attendance.status, "pending"), lt(attendance.date, daysAgoStr(3))));

  const closedDays: string[] = [];
  const { trainingDays, cutoffHour } = await getAttendanceSettings();
  const [y, m] = currentMonth().split("-").map(Number);
  const cursor = new Date(Date.UTC(y, (m ?? 1) - 1, 1));
  const end = new Date(`${yesterday}T00:00:00.000Z`);
  while (cursor.getTime() <= end.getTime()) {
    const day = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}-${String(
      cursor.getUTCDate()
    ).padStart(2, "0")}`;
    if (isTrainingDay(day, trainingDays)) closedDays.push(day);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (!isCheckinOpen(new Date(), cutoffHour) && isTrainingDay(today, trainingDays)) closedDays.push(today);

  if (closedDays.length === 0) return;

  const [traineeRows, recordRows] = await Promise.all([
    db()
      .select({ id: trainees.id, createdAt: trainees.createdAt })
      .from(trainees)
      .where(eq(trainees.status, "active")),
    db()
      .select({ traineeId: attendance.traineeId, date: attendance.date })
      .from(attendance)
      .where(gte(attendance.date, `${currentMonth()}-01`)),
  ]);

  const recorded = new Set(recordRows.map((row) => `${row.traineeId}|${row.date}`));
  const missing: { traineeId: string; date: string; status: "absent"; source: "auto" }[] = [];

  for (const trainee of traineeRows) {
    const firstDay = todayStr(trainee.createdAt);
    for (const day of closedDays) {
      if (day < firstDay) continue; // not a trainee on that day yet
      if (recorded.has(`${trainee.id}|${day}`)) continue;
      missing.push({ traineeId: trainee.id, date: day, status: "absent", source: "auto" });
    }
  }

  if (missing.length > 0) {

    await db()
      .insert(attendance)
      .values(missing)
      .catch((error) => {
        console.error("settleAttendance: could not insert auto-absent records", error);
      });
  }
}
