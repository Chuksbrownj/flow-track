import { eq, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { rateLimits } from "@/db/schema";

export type RateLimitResult = { ok: boolean; retryAfterSeconds?: number };

const SWEEP_PROBABILITY = 0.01;

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {

  if (Math.random() < SWEEP_PROBABILITY) {
    try {
      await purgeExpiredRateLimits();
    } catch (error) {
      console.error("rateLimit: expired-row sweep failed", error);
    }
  }

  const now = Date.now();

  const [row] = await db()
    .insert(rateLimits)
    .values({ key, count: 1, resetAt: new Date(now + windowMs) })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {

        count: sql`CASE WHEN ${rateLimits.resetAt} <= ${new Date(now)} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${new Date(now)} THEN ${new Date(now + windowMs)} ELSE ${rateLimits.resetAt} END`,
      },
    })
    .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt });

  const { count, resetAt } = row ?? { count: 0, resetAt: new Date(now + windowMs) };
  if (count > limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));
    return { ok: false, retryAfterSeconds };
  }
  return { ok: true };
}

export async function checkRateLimit(key: string, limit: number): Promise<RateLimitResult> {
  const now = Date.now();
  const [row] = await db()
    .select({ count: rateLimits.count, resetAt: rateLimits.resetAt })
    .from(rateLimits)
    .where(eq(rateLimits.key, key));
  if (!row || row.resetAt.getTime() <= now) return { ok: true };
  if (row.count > limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((row.resetAt.getTime() - now) / 1000));
    return { ok: false, retryAfterSeconds };
  }
  return { ok: true };
}

export async function recordRateLimitFailure(key: string, windowMs: number): Promise<void> {
  const now = Date.now();
  try {
    await db()
      .insert(rateLimits)
      .values({ key, count: 1, resetAt: new Date(now + windowMs) })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`CASE WHEN ${rateLimits.resetAt} <= ${new Date(now)} THEN 1 ELSE ${rateLimits.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${new Date(now)} THEN ${new Date(now + windowMs)} ELSE ${rateLimits.resetAt} END`,
        },
      });
  } catch (error) {
    console.error("recordRateLimitFailure: could not record attempt", error);
  }
}

export async function purgeExpiredRateLimits(): Promise<number> {
  const deleted = await db()
    .delete(rateLimits)
    .where(lt(rateLimits.resetAt, new Date()))
    .returning({ key: rateLimits.key });
  return deleted.length;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return h.get("x-real-ip") ?? "unknown";
}
