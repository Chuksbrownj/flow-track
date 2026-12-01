export function todayStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const CHECKIN_CUTOFF_HOUR = 18;
export const ATTENDANCE_EDIT_HOURS = 72;

export function isCheckinOpen(date = new Date(), cutoffHour = CHECKIN_CUTOFF_HOUR) {
  return date.getUTCHours() < cutoffHour;
}

export function formatCutoffHour(hour: number): string {
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  if (h === 0) return "12:00 AM GMT";
  if (h === 12) return "12:00 PM GMT";
  return h > 12 ? `${h - 12}:00 PM GMT` : `${h}:00 AM GMT`;
}

export function attendanceEditable(
  dateStr: string,
  now = new Date(),
  editHours = ATTENDANCE_EDIT_HOURS
) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const endOfDay = Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1);
  return now.getTime() <= endOfDay + editHours * 60 * 60 * 1000;
}

export function daysAgoStr(days: number) {
  return todayStr(new Date(Date.now() - days * 86400000));
}

export const TRAINING_DAYS = [1, 3, 5] as const;

const WEEKDAY_PLURAL = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
] as const;

export function isTrainingDay(
  value: Date | string,
  trainingDays: readonly number[] = TRAINING_DAYS
): boolean {
  const date = typeof value === "string" ? new Date(`${value}T00:00:00.000Z`) : value;
  return trainingDays.includes(date.getUTCDay());
}

export function isTodayTrainingDay(
  now = new Date(),
  trainingDays: readonly number[] = TRAINING_DAYS
): boolean {
  return isTrainingDay(now, trainingDays);
}

export function formatTrainingDays(days: readonly number[]): string {
  const unique = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b));
  const names = unique.map((d) => WEEKDAY_PLURAL[d]);
  if (names.length === 0) return "no days";
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function weekKey(date: Date | string = new Date()): string {
  const parsed =
    typeof date === "string" ? new Date(`${date}T00:00:00.000Z`) : new Date(date);
  const day = parsed.getUTCDay();
  const diff = day === 0 ? 6 : day - 1; // days since Monday
  const monday = new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate() - diff)
  );
  return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(
    monday.getUTCDate()
  ).padStart(2, "0")}`;
}

export function formatWeek(week: string | null | undefined): string {
  if (!week) return "—";
  return `Week of ${formatDate(week)}`;
}

export function currentMonth(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, (m ?? 1), 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return { start: `${y}-${pad(m ?? 1)}-01`, end: `${y}-${pad(m ?? 1)}-${pad(last)}` };
}

function parseIso(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  }
  return new Date(value);
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return parseIso(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDay(iso: string | null | undefined) {
  if (!iso) return "—";
  return parseIso(iso).toLocaleDateString("en-GB", { day: "numeric", timeZone: "UTC" });
}

export function formatMonth(iso: string | null | undefined) {
  if (!iso) return "—";
  return parseIso(iso).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
}

export function formatTime(t: string | null | undefined) {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const period = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")}${period}`;
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  });
}

export function formatLongDate(date = new Date()) {
  return date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
