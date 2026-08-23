
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { config } from "dotenv";
config({ path: ".env.local" });

import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "@/db/client";
import { trainees, users } from "@/db/schema";

const reg = "9001";
const email = "itest9001@example.com";
const password = "TestPass123!";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/auth-guard", () => ({
  requireStaff: vi.fn(async () => {
    const [admin] = await db()
      .select()
      .from(users)
      .where(eq(users.role, "master_admin"))
      .limit(1);
    return { id: admin.id, name: admin.name ?? null, role: admin.role };
  }),
  requireMasterAdmin: vi.fn(async () => {
    const [admin] = await db()
      .select()
      .from(users)
      .where(eq(users.role, "master_admin"))
      .limit(1);
    return { id: admin.id, name: admin.name ?? null, role: admin.role };
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  clientIp: vi.fn(async () => "127.0.0.1"),
  rateLimit: vi.fn(async () => ({ ok: true })),
}));

const sendStudentCredentialsEmail = vi.fn(async () => true);
vi.mock("@/lib/email", () => ({ sendStudentCredentialsEmail }));

const { createTrainee, updateTrainee } = await import("@/lib/actions/trainees");

async function cleanup() {
  const [prev] = await db()
    .select({ id: trainees.id, userId: trainees.userId })
    .from(trainees)
    .where(eq(trainees.registrationNumber, reg))
    .limit(1);
  if (prev) {
    if (prev.userId) await db().delete(users).where(eq(users.id, prev.userId)).catch(() => {});
    await db().delete(trainees).where(eq(trainees.id, prev.id)).catch(() => {});
  }
  const [byEmail] = await db().select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (byEmail) await db().delete(users).where(eq(users.id, byEmail.id)).catch(() => {});
}

describe("admin-created trainee login flow (real DB)", () => {
  beforeEach(() => {
    sendStudentCredentialsEmail.mockClear();
    return cleanup();
  });
  afterEach(cleanup);

  it("creates a linked account whose password works for login", async () => {
    const fd = new FormData();
    fd.set("registrationNumber", reg);
    fd.set("fullName", "Integration Test Trainee");
    fd.set("gender", "Female");
    fd.set("phone", "08000000000");
    fd.set("email", email);
    fd.set("password", password);
    fd.set("confirmPassword", password);
    fd.set("sendWelcomeEmail", "on");

    const result = await createTrainee(fd);
    expect(result.ok).toBe(true);

    const [trainee] = await db()
      .select()
      .from(trainees)
      .where(eq(trainees.registrationNumber, reg))
      .limit(1);
    expect(trainee).toBeDefined();
    expect(trainee.userId).toBeTruthy();

    const [user] = await db().select().from(users).where(eq(users.id, trainee.userId!)).limit(1);
    expect(user.role).toBe("student");
    expect(user.passwordHash).toBeTruthy();

    const [found] = await db()
      .select({ userId: trainees.userId })
      .from(trainees)
      .where(eq(trainees.registrationNumber, reg))
      .limit(1);
    const [foundUser] = await db().select().from(users).where(eq(users.id, found.userId!)).limit(1);
    expect(await bcrypt.compare(password, foundUser.passwordHash)).toBe(true);
    expect(await bcrypt.compare("WrongPass123!", foundUser.passwordHash)).toBe(false);

    const [byEmail] = await db().select().from(users).where(eq(users.email, email)).limit(1);
    expect(byEmail?.id).toBe(user.id);

    expect(sendStudentCredentialsEmail).toHaveBeenCalledWith(
      email,
      "Integration Test Trainee",
      reg,
      email,
      password
    );
  });

  it("does not email when the welcome email is not opted in", async () => {
    const fd = new FormData();
    fd.set("registrationNumber", reg);
    fd.set("fullName", "No Email Trainee");
    fd.set("gender", "Male");
    fd.set("phone", "08033333333");
    fd.set("email", email);
    fd.set("password", password);
    fd.set("confirmPassword", password);

    const result = await createTrainee(fd);
    expect(result.ok).toBe(true);
    expect(sendStudentCredentialsEmail).not.toHaveBeenCalled();
  });

  it("errors when the welcome email is opted in without an email address", async () => {
    const fd = new FormData();
    fd.set("registrationNumber", reg);
    fd.set("fullName", "No Email Trainee");
    fd.set("gender", "Male");
    fd.set("phone", "08033333333");
    fd.set("email", "");
    fd.set("password", password);
    fd.set("confirmPassword", password);
    fd.set("sendWelcomeEmail", "on");

    const result = await createTrainee(fd);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Add an email address to send the welcome email to.");
    expect(sendStudentCredentialsEmail).not.toHaveBeenCalled();
  });

  it("edit flow creates an account for an accountless trainee", async () => {

    const adminPass = "AdminPass123!";
    const [admin] = await db()
      .insert(users)
      .values({
        name: "Integration Test Admin",
        email: "itest-admin@example.com",
        passwordHash: await bcrypt.hash(adminPass, 10),
        role: "master_admin",
      })
      .returning({ id: users.id, name: users.name, role: users.role });

    const { requireMasterAdmin } = await import("@/lib/auth-guard");
    vi.mocked(requireMasterAdmin).mockResolvedValue({
      id: admin.id,
      name: admin.name ?? null,
      role: admin.role,
      topic: null,
    } as never);

    const [seeded] = await db()
      .insert(trainees)
      .values({
        registrationNumber: reg,
        fullName: "Legacy Trainee",
        gender: "Male",
        phone: "08011111111",
        email: email,
        status: "active",
        userId: null,
      })
      .returning({ id: trainees.id });

    const fd = new FormData();
    fd.set("registrationNumber", reg);
    fd.set("fullName", "Legacy Trainee");
    fd.set("gender", "Male");
    fd.set("phone", "08011111111");
    fd.set("email", email);
    fd.set("password", password);
    fd.set("confirmPassword", password);

    const result = await updateTrainee(seeded.id, adminPass, fd);
    expect(result.ok).toBe(true);

    const [after] = await db()
      .select()
      .from(trainees)
      .where(eq(trainees.id, seeded.id))
      .limit(1);
    expect(after.userId).toBeTruthy();

    const [account] = await db().select().from(users).where(eq(users.id, after.userId!)).limit(1);
    expect(account.role).toBe("student");
    expect(await bcrypt.compare(password, account.passwordHash)).toBe(true);

    expect(sendStudentCredentialsEmail).toHaveBeenCalledWith(
      email,
      "Legacy Trainee",
      reg,
      email,
      password
    );

    await db().delete(users).where(eq(users.id, admin.id)).catch(() => {});
  });
});
