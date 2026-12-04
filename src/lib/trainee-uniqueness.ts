import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { trainees } from "@/db/schema";

const MAX_SAME_NAME_COUNT = 2;

/**
 * Checks that a trainee's phone number is unique and at most two trainees share the same full name.
 * Returns an error message when violated, or null when valid.
 */
export async function checkTraineePhoneAndName(input: {
  phone: string;
  fullName: string;
  excludeTraineeId?: string;
}): Promise<string | null> {
  const normalizedPhone = input.phone.trim();
  const normalizedName = input.fullName.trim().replace(/\s+/g, " ").toLowerCase();

  const phoneFilter = input.excludeTraineeId
    ? and(eq(trainees.phone, normalizedPhone), ne(trainees.id, input.excludeTraineeId))
    : eq(trainees.phone, normalizedPhone);

  const [phoneCollision] = await db()
    .select({ id: trainees.id })
    .from(trainees)
    .where(phoneFilter)
    .limit(1);
  if (phoneCollision) {
    return "This phone number is already in use by another account.";
  }

  const nameMatch = sql`lower(regexp_replace(trim(${trainees.fullName}), '\\s+', ' ', 'g')) = ${normalizedName}`;
  const nameFilter = input.excludeTraineeId
    ? and(nameMatch, ne(trainees.id, input.excludeTraineeId))
    : nameMatch;

  const [nameRow] = await db()
    .select({ count: sql<number>`count(*)::int` })
    .from(trainees)
    .where(nameFilter);

  if ((nameRow?.count ?? 0) >= MAX_SAME_NAME_COUNT) {
    return "At most two trainees can register with the same full name.";
  }

  return null;
}
