
import { test, expect, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";
import { config } from "dotenv";
config({ path: ".env.local" });

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  auditLogs,
  courses,
  examQuestions,
  exams,
  examSubmissions,
  notifications,
  trainees,
  users,
} from "@/db/schema";

const STUDENT_REG = "E2E-REOPEN-001";
const STUDENT_PASSWORD = "e2e-pass-123";
const EXAM_TITLE = "E2E Reopen Finished Exam";
const Q1 = "E2E reopen question one";
const Q2 = "E2E reopen question two";

let studentUserId: string | null = null;
let traineeId: string | null = null;
let examId: string | null = null;

test.beforeAll(async () => {
  const database = db();

  const [oldExam] = await database.select().from(exams).where(eq(exams.title, EXAM_TITLE)).limit(1);
  if (oldExam) {
    await database.delete(examSubmissions).where(eq(examSubmissions.examId, oldExam.id));
    await database.delete(examQuestions).where(eq(examQuestions.examId, oldExam.id));
    await database.delete(notifications).where(eq(notifications.title, `New exam available: ${EXAM_TITLE}`));
    await database.delete(auditLogs).where(eq(auditLogs.entityId, oldExam.id));
    await database.delete(exams).where(eq(exams.id, oldExam.id));
  }
  const [oldTrainee] = await database
    .select()
    .from(trainees)
    .where(eq(trainees.registrationNumber, STUDENT_REG))
    .limit(1);
  if (oldTrainee) {
    const oldUserId = oldTrainee.userId;
    await database.delete(trainees).where(eq(trainees.id, oldTrainee.id));
    if (oldUserId) await database.delete(users).where(eq(users.id, oldUserId));
  }

  const [createdUser] = await database
    .insert(users)
    .values({
      name: "E2E Reopen Trainee",
      email: null,
      passwordHash: await bcrypt.hash(STUDENT_PASSWORD, 10),
      role: "student",
    })
    .returning({ id: users.id });
  studentUserId = createdUser.id;
  const [createdTrainee] = await database
    .insert(trainees)
    .values({
      userId: createdUser.id,
      registrationNumber: STUDENT_REG,
      fullName: "E2E Reopen Trainee",
      gender: "Male",
      phone: "0000000000",
      status: "active",
    })
    .returning({ id: trainees.id });
  traineeId = createdTrainee.id;

  const [course] = await database.select().from(courses).where(eq(courses.active, true)).limit(1);
  const [createdExam] = await database
    .insert(exams)
    .values({
      title: EXAM_TITLE,
      topic: course?.name ?? "Graphic Design",
      description: "Created by the reopen-finished spec.",
      durationMinutes: 30,
      status: "open",
      opensAt: new Date(),
      closesAt: new Date(Date.now() + 24 * 3600_000),
    })
    .returning({ id: exams.id });
  examId = createdExam.id;
  await database.insert(examQuestions).values([
    {
      examId,
      type: "objective",
      prompt: `${Q1} — select Alpha.`,
      options: JSON.stringify(["Alpha", "Beta", "Gamma", "Delta"]),
      correctOption: 0,
      points: 1,
      order: 0,
    },
    {
      examId,
      type: "objective",
      prompt: `${Q2} — select Alpha.`,
      options: JSON.stringify(["Alpha", "Beta", "Gamma", "Delta"]),
      correctOption: 0,
      points: 1,
      order: 1,
    },
  ]);
});

test.beforeEach(async () => {

  if (examId && traineeId) {
    await db()
      .delete(examSubmissions)
      .where(and(eq(examSubmissions.examId, examId), eq(examSubmissions.traineeId, traineeId)))
      .catch(() => {});
  }
});

test.afterAll(async () => {
  const database = db();
  try {
    if (examId) {
      await database.delete(examSubmissions).where(eq(examSubmissions.examId, examId));
      await database.delete(examQuestions).where(eq(examQuestions.examId, examId));
      await database.delete(notifications).where(eq(notifications.title, `New exam available: ${EXAM_TITLE}`));
      await database.delete(auditLogs).where(eq(auditLogs.entityId, examId));
      await database.delete(exams).where(eq(exams.id, examId));
    }
    if (traineeId) await database.delete(trainees).where(eq(trainees.id, traineeId));
    if (studentUserId) await database.delete(users).where(eq(users.id, studentUserId));
  } catch (error) {
    console.warn("E2E reopen cleanup failed:", error);
  }
});

async function studentLogin(page: Page) {
  await page.goto("/login");
  await page.fill('input[name="identifier"]', STUDENT_REG);
  await page.fill('input[name="password"]', STUDENT_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/portal|\/dashboard/);
}

async function openExamCard(page: Page, buttonName: string | RegExp) {
  await page.goto("/assessments");
  const card = page.locator('[data-slot="card"]').filter({ hasText: EXAM_TITLE }).first();
  await card.getByRole("button", { name: buttonName }).waitFor({ timeout: 30_000 });
  return card;
}

test("full flow: previous-question navigation, submit, and clean re-open of the finished attempt", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await studentLogin(page);
  const card = await openExamCard(page, "Start exam");
  await card.getByRole("button", { name: "Start exam" }).click();
  await expect(page.getByText(Q1)).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: /Alpha/ }).first().click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText(Q2)).toBeVisible();
  await page.getByRole("button", { name: "Previous question" }).click();
  await expect(page.getByText(Q1)).toBeVisible();
  const alphaClass = await page.getByRole("button", { name: /Alpha/ }).first().getAttribute("class");
  expect(alphaClass).toContain("ring-primary");

  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText(Q2)).toBeVisible();

  await page.getByRole("button", { name: /Alpha/ }).first().click();
  await page.getByRole("button", { name: "Submit exam" }).click();
  await expect(page.getByText(/Submitted Successfully/)).toBeVisible({ timeout: 45_000 });

  await page.getByRole("button", { name: "Back to exams" }).click();
  await page.waitForURL(/\/assessments/);
  const viewResult = page
    .locator('[data-slot="card"]')
    .filter({ hasText: EXAM_TITLE })
    .first()
    .getByRole("button", { name: /View result|View submission/ });
  await viewResult.waitFor({ timeout: 30_000 });
  await viewResult.click();

  await expect(page.getByText(/Submitted Successfully|Your final grade/)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(4_000); // window for any stray countdown/auto-submit
  await expect(page.getByText(/Time is up/)).not.toBeVisible();

  const rows = examId
    ? await db()
        .select({ status: examSubmissions.status })
        .from(examSubmissions)
        .where(and(eq(examSubmissions.examId, examId), eq(examSubmissions.traineeId, traineeId!)))
    : [];
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("submitted");

  await context.close();
});

test("re-opening a finished attempt after time has run out never re-submits", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await studentLogin(page);
  const card = await openExamCard(page, "Start exam");
  await card.getByRole("button", { name: "Start exam" }).click();
  await expect(page.getByText(Q1)).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: /Alpha/ }).first().click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText(Q2)).toBeVisible();
  await page.getByRole("button", { name: /Alpha/ }).first().click();
  await page.getByRole("button", { name: "Submit exam" }).click();
  await expect(page.getByText(/Submitted Successfully/)).toBeVisible({ timeout: 45_000 });
  await page.getByRole("button", { name: "Back to exams" }).click();
  await page.waitForURL(/\/assessments/);

  const [submission] = await db()
    .select({ id: examSubmissions.id })
    .from(examSubmissions)
    .where(and(eq(examSubmissions.examId, examId!), eq(examSubmissions.traineeId, traineeId!)));
  expect(submission).toBeTruthy();
  await db()
    .update(examSubmissions)
    .set({ startedAt: new Date(Date.now() - 40 * 60_000) }) // 30-min exam, 40 min ago
    .where(eq(examSubmissions.id, submission.id));

  await page.reload();
  await page.waitForURL(/\/assessments/);
  const viewResult = page
    .locator('[data-slot="card"]')
    .filter({ hasText: EXAM_TITLE })
    .first()
    .getByRole("button", { name: /View result|View submission/ });
  await viewResult.waitFor({ timeout: 30_000 });
  await viewResult.click();

  await expect(page.getByText(/Submitted Successfully|Your final grade/)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(6_000); // several countdown ticks past the expired endsAt
  await expect(page.getByText(/Time is up/)).not.toBeVisible();

  const rows = await db()
    .select({ status: examSubmissions.status })
    .from(examSubmissions)
    .where(and(eq(examSubmissions.examId, examId!), eq(examSubmissions.traineeId, traineeId!)));
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("submitted");

  await context.close();
});
