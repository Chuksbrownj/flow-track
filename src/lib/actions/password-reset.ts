"use server";

import { randomBytes, createHash } from "crypto";
import { headers } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "@/db/client";
import { passwordResetTokens, trainees, users } from "@/db/schema";
import { sendPasswordResetEmail } from "@/lib/email";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isValidEmail, validatePassword } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

export type ResetResult = { ok: boolean; error?: string; staff?: boolean };

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const RESET_EMAIL_LIMIT = 3; // requests per email per hour
const RESET_IP_LIMIT = 10; // requests per IP per hour
const RESET_WINDOW_MS = 60 * 60 * 1000;

export async function requestPasswordReset(
  _prevState: ResetResult | undefined,
  formData: FormData
): Promise<ResetResult> {

  const identifier = String(formData.get("identifier") ?? "").trim();
  if (!identifier) return { ok: false, error: "Enter your email or registration code." };

  const isEmail = identifier.includes("@");
  if (isEmail && !isValidEmail(identifier)) {
    return { ok: false, error: "Please enter a valid email address." };
  }

  const ip = await clientIp();
  const [byKey, byIp] = await Promise.all([
    rateLimit(`reset:key:${identifier.toLowerCase()}`, RESET_EMAIL_LIMIT, RESET_WINDOW_MS),
    rateLimit(`reset:ip:${ip}`, RESET_IP_LIMIT, RESET_WINDOW_MS),
  ]);
  if (!byKey.ok || !byIp.ok) {
    const limited = !byKey.ok ? byKey : byIp;
    return {
      ok: false,
      error: `Too many reset requests. Try again in ${Math.ceil((limited.retryAfterSeconds ?? 3600) / 60)} minute(s).`,
    };
  }

  let user: { id: string; email: string | null; name: string; role: string } | undefined;
  if (isEmail) {
    const normalizedEmail = identifier.toLowerCase();
    const [row] = await db()
      .select({ id: users.id, email: users.email, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);
    if (row) {
      user = row;
    } else {
      const [trainee] = await db()
        .select({ userId: trainees.userId, fullName: trainees.fullName, email: trainees.email })
        .from(trainees)
        .where(eq(trainees.email, normalizedEmail))
        .limit(1);
      if (trainee?.userId) {
        const [linked] = await db()
          .select({ id: users.id, email: users.email, name: users.name, role: users.role })
          .from(users)
          .where(eq(users.id, trainee.userId))
          .limit(1);
        if (linked) {
          user = { ...linked, email: linked.email ?? trainee.email, name: trainee.fullName };
        }
      }
    }
  } else {
    const [trainee] = await db()
      .select({ userId: trainees.userId, fullName: trainees.fullName, email: trainees.email })
      .from(trainees)
      .where(eq(trainees.registrationNumber, identifier.toUpperCase()))
      .limit(1);
    if (trainee?.userId) {
      const [row] = await db()
        .select({ id: users.id, email: users.email, name: users.name, role: users.role })
        .from(users)
        .where(eq(users.id, trainee.userId))
        .limit(1);
      if (row) user = { ...row, email: row.email ?? trainee.email, name: trainee.fullName };
    }
  }

  if (user && !user.email) {
    return {
      ok: false,
      error: "No email is linked to this registration code yet. Add one from your profile, or ask a trainer to reset your password.",
    };
  }

  if (!user) return { ok: true };

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await db().delete(passwordResetTokens).where(eq(passwordResetTokens.userId, user.id));
  await db().insert(passwordResetTokens).values({ userId: user.id, tokenHash: hashToken(token), expiresAt });

  const origin =
    process.env.APP_URL ??
    `${(await headers()).get("x-forwarded-proto") ?? "http"}://${(await headers()).get("host") ?? "localhost:3000"}`;
  const sent = await sendPasswordResetEmail(user.email ?? "", `${origin}/reset-password?token=${token}`);
  if (!sent) {
    return {
      ok: false,
      error: "Could not send the reset email right now. Check email configuration or ask a trainer to reset your password.",
    };
  }

  await recordAudit({
    actorId: user.id,
    actorName: user.name ?? null,
    actorRole: user.role,
    action: "password_reset",
    entityType: "auth",
    summary: "Requested a password reset link",
  });

  return { ok: true };
}

export async function resetPassword(
  _prevState: ResetResult | undefined,
  formData: FormData
): Promise<ResetResult> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!token) return { ok: false, error: "This reset link is invalid or has expired." };
  const passwordError = validatePassword(password);
  if (passwordError) return { ok: false, error: passwordError };
  if (password !== confirm) return { ok: false, error: "Passwords do not match." };

  const [row] = await db()
    .select({ userId: passwordResetTokens.userId, expiresAt: passwordResetTokens.expiresAt })
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, hashToken(token)))
    .limit(1);
  if (!row || row.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "This reset link is invalid or has expired." };
  }

  const [user] = await db()
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, row.userId))
    .limit(1);

  const passwordHash = await bcrypt.hash(password, 10);
  await db().update(users).set({ passwordHash }).where(eq(users.id, row.userId));
  await db()
    .delete(passwordResetTokens)
    .where(and(eq(passwordResetTokens.userId, row.userId), gt(passwordResetTokens.expiresAt, new Date())));

  const isStaff = user?.role === "master_admin" || user?.role === "admin";
  return { ok: true, staff: isStaff };
}
