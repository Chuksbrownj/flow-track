import { and, desc, eq, isNull } from "drizzle-orm";
import { CalendarCheck2, Clock, GraduationCap, TrendingUp, UserCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth-guard";
import { db } from "@/db/client";
import { assessmentScores, attendance, courses, exams, examSubmissions, trainees, trainingSchedule } from "@/db/schema";
import { formatDay, formatMonth, formatTime, formatWeek, todayStr } from "@/lib/date";

export const metadata = { title: "My dashboard" };

export default async function PortalPage() {
  const user = await requireUser();
  if (user.role === "master_admin" || user.role === "admin") redirect("/dashboard");

  const [trainee] = await db()
    .select()
    .from(trainees)
    .where(eq(trainees.userId, user.id ?? ""))
    .limit(1);

  if (!trainee) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold text-on-surface">My dashboard</h1>
        <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-8 text-center text-sm text-on-surface-variant shadow-sm">
            No trainee profile is linked to this account.
          </div>
      </div>
    );
  }

  const [latestRows, courseRows, upcomingSessions, openExamRows, submissionRows, todayAttendanceRows] = await Promise.all([
    db()
      .select({
        week: assessmentScores.week,
        courseId: assessmentScores.courseId,
        score: assessmentScores.score,
      })
      .from(assessmentScores)
      .where(eq(assessmentScores.traineeId, trainee.id))
      .orderBy(desc(assessmentScores.week)),
    db().select({ id: courses.id, name: courses.name }).from(courses),
    db()
      .select()
      .from(trainingSchedule)
      .where(eq(trainingSchedule.date, todayStr()))
      .orderBy(trainingSchedule.startTime)
      .limit(3),
    db()
      .select({
        id: exams.id,
        title: exams.title,
        topic: exams.topic,
        durationMinutes: exams.durationMinutes,
        opensAt: exams.opensAt,
        closesAt: exams.closesAt,
      })
      .from(exams)
      .where(and(eq(exams.status, "open"), isNull(exams.deletedAt)))
      .orderBy(desc(exams.createdAt)),
    db()
      .select({ examId: examSubmissions.examId, status: examSubmissions.status })
      .from(examSubmissions)
      .where(eq(examSubmissions.traineeId, trainee.id)),
    db()
      .select({ status: attendance.status })
      .from(attendance)
      .where(and(eq(attendance.traineeId, trainee.id), eq(attendance.date, todayStr())))
      .limit(1),
  ]);

  const todayAttendanceStatus = todayAttendanceRows[0]?.status ?? null;

  const now = new Date();
  const submittedExamIds = new Set(
    submissionRows
      .filter((s) => s.status === "submitted" || s.status === "graded")
      .map((s) => s.examId)
  );
  const activeExams = openExamRows.filter(
    (exam) =>
      !submittedExamIds.has(exam.id) &&
      (!exam.opensAt || now >= exam.opensAt) &&
      (!exam.closesAt || now <= exam.closesAt)
  );

  const latestByCourse = new Map<string, { week: string; score: number }>();
  for (const row of latestRows) {
    if (!latestByCourse.has(row.courseId)) {
      latestByCourse.set(row.courseId, { week: row.week, score: row.score });
    }
  }
  const latestAssessments = [...latestByCourse.entries()].map(([courseId, entry]) => ({
    courseId,
    week: entry.week,
    score: entry.score,
  }));

  const recorded = latestRows.map((row) => row.score);
  const average =
    recorded.length === 0
      ? null
      : Math.round((recorded.reduce((sum, value) => sum + value, 0) / recorded.length) * 10) / 10;

  const earnedCredits = latestByCourse.size * 3;

  const isPending = trainee.status === "pending";

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-on-surface">
              Welcome back, {user.name?.split(" ")[0] || "Student"}.
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              You have {latestRows.length} recent assessments. Keep up the good work on your recent modules.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex gap-6">
              <div className="text-center">
                <p className="text-xs font-medium text-on-surface-variant uppercase tracking-wide">Overall GPA</p>
                <p className="text-2xl font-bold text-primary">{average !== null ? (average / 25).toFixed(1) : "—"}</p>
              </div>
              <div className="text-center">
                <p className="text-xs font-medium text-on-surface-variant uppercase tracking-wide">Credits</p>
                <p className="text-2xl font-bold text-on-surface">{earnedCredits}/60</p>
              </div>
            </div>
            <p className="text-[11px] text-on-surface-variant">Cumulative across all recorded weeks</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-on-surface-variant">
            <span>Today&apos;s Check-in</span>
            <CalendarCheck2 className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold capitalize text-on-surface">
            {todayAttendanceStatus ?? "Not yet"}
          </p>
          <a href="/attendance" className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
            Open attendance →
          </a>
        </div>
        <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-on-surface-variant">
            <span>Average Score</span>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold text-on-surface tabular-nums">
            {average !== null ? `${average}%` : "—"}
          </p>
          <p className="mt-1 text-xs text-on-surface-variant">Across {latestRows.length} recorded scores</p>
        </div>
        <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-on-surface-variant">
            <span>Open Exams</span>
            <GraduationCap className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold text-on-surface tabular-nums">{activeExams.length}</p>
          <a href="/assessments" className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
            {activeExams.length > 0 ? "Take assessment →" : "View assessments →"}
          </a>
        </div>
        <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-on-surface-variant">
            <span>Account Status</span>
            <UserCheck className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold capitalize text-on-surface">{trainee.status}</p>
          <p className="mt-1 text-xs text-on-surface-variant">Reg #{trainee.registrationNumber}</p>
        </div>
      </div>

      {isPending ? (
        <div className="rounded-xl border border-secondary/30 bg-secondary-container/10 px-4 py-3 text-sm text-on-secondary-container">
          Your account is awaiting confirmation by a trainer. You&apos;ll be able to use the
          programme features once your registration is approved.
        </div>
      ) : null}

      {activeExams.length > 0 ? (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-on-surface">
                Open Assessment{activeExams.length === 1 ? "" : "s"} Available
              </h2>
              <p className="mt-0.5 text-sm text-on-surface-variant">
                {activeExams.map((e) => `${e.title} (${e.topic} · ${e.durationMinutes} min)`).join(" · ")}
              </p>
            </div>
            <a
              href="/assessments"
              className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Take Assessment
            </a>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-on-surface">Latest Assessments</h2>
            <a href="/assessments" className="text-sm font-medium text-primary hover:underline">
              View All
            </a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-outline-variant/20 text-left">
                  <th className="pb-3 text-sm font-medium text-on-surface-variant">Course</th>
                  <th className="pb-3 text-sm font-medium text-on-surface-variant">Assessment</th>
                  <th className="pb-3 text-sm font-medium text-on-surface-variant text-right">Score</th>
                </tr>
              </thead>
              <tbody>
                {latestAssessments.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-sm text-on-surface-variant">
                      No assessments recorded yet.
                    </td>
                  </tr>
                ) : (
                  latestAssessments.map((row) => {
                    const course = courseRows.find((c) => c.id === row.courseId);
                    return (
                      <tr key={row.courseId} className="border-b border-outline-variant/10 last:border-0 transition-colors hover:bg-surface-container-low/50">
                        <td className="py-3 text-sm font-medium text-on-surface">{course?.name ?? "Unknown"}</td>
                        <td className="py-3 text-sm text-on-surface-variant">{formatWeek(row.week)}</td>
                        <td className="py-3 text-sm font-semibold text-right text-primary tabular-nums">
                          {row.score}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-on-surface">Upcoming</h2>
            <div className="space-y-3">
              {upcomingSessions.length === 0 ? (
                <p className="text-sm text-on-surface-variant">No upcoming sessions today.</p>
              ) : (
                upcomingSessions.map((session) => (
                  <div key={session.id} className="flex items-start gap-3 rounded-lg border border-transparent p-2 transition-colors hover:border-outline-variant/20 hover:bg-surface-container-low">
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <span className="text-[10px] font-medium uppercase">
                        {formatMonth(session.date)}
                      </span>
                      <span className="text-lg font-bold leading-none">
                        {formatDay(session.date)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-on-surface">{session.title}</p>
                      <div className="flex items-center gap-1 text-xs text-on-surface-variant">
                        <Clock className="h-3 w-3" />
                        {formatTime(session.startTime)} - {formatTime(session.endTime)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
