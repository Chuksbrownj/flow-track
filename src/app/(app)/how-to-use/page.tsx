import { requireStaff } from "@/lib/auth-guard";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileQuestion,
  GraduationCap,
  LayoutDashboard,
  ScrollText,
  ShieldCheck,
  UserCircle,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCutoffHour, formatTrainingDays } from "@/lib/date";
import { getAttendanceSettings } from "@/lib/training-days";

export const metadata = { title: "How to Use" };

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-5 w-5 text-primary" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  );
}

function Item({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
      <span>{children}</span>
    </li>
  );
}

export default async function HowToUsePage() {
  const user = await requireStaff();
  const isMaster = user.role === "master_admin";
  const { trainingDays, cutoffHour, editHours } = await getAttendanceSettings();
  const trainingDaysLabel = formatTrainingDays(trainingDays);
  const cutoffLabel = formatCutoffHour(cutoffHour);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">How to Use</h1>
        <p className="text-sm text-muted-foreground">
          A quick guide to the FlowTrack staff portal{isMaster ? " (master admin)" : " (admin / trainer)"}.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Section icon={LayoutDashboard} title="Getting around">
          <ul className="space-y-2">
            <Item>Use the grouped sidebar on the left to move between modules (you can collapse or expand it anytime from the top bar). On a phone, open it with the menu button at the top.</Item>
            <Item>Your course badge appears next to the page title — that is the course you manage as a trainer.</Item>
            <Item>Use the theme toggle (top right) to switch between light and dark mode. Trainees can also clear their own notifications from the bell menu.</Item>
          </ul>
        </Section>

        <Section icon={ClipboardCheck} title="Attendance">
          <ul className="space-y-2">
            <Item>
              Active training days are currently <strong>{trainingDaysLabel}</strong> (check-in closes at <strong>{cutoffLabel}</strong>). Any admin can update training days and timing anytime in <strong>Settings</strong>.
            </Item>
            <Item>Students self check-in on training days. Their submissions appear as <strong>Pending</strong>.</Item>
            <Item>Open Attendance → confirm or reject each pending check-in, or mark any student present/absent manually.</Item>
            <Item>Anyone not marked present by the end of a training day is automatically marked absent.</Item>
          </ul>
        </Section>

        <Section icon={GraduationCap} title="Score sheet">
          <ul className="space-y-2">
            <Item>Assessments → Score sheet: pick a course tab and enter each week&apos;s score out of 100 in its column (use Add week to backfill a missing week). Course total sums all weeks; the Grand total tab adds every course and shows an average %.</Item>
          </ul>
        </Section>

        <Section icon={FileQuestion} title="Exams — how to use">
          <ul className="space-y-2">
            <Item>Assessments → Exams: create a draft exam (with an optional <strong>Start date &amp; time</strong> that automatically sets the closing time from the duration and remains editable before it starts), then add questions one by one or upload a CSV, Excel, PDF, Word, Markdown or HTML file.</Item>
            <Item>All admins can view, open, close, monitor, and grade exams created by other admins, while only the creator or master admin can add, edit, or delete questions.</Item>
            <Item>Preview shows the saved questions with their answer key anytime — while the exam is still a draft you can edit them from the preview; once it has started they are locked.</Item>
            <Item>Opening an exam notifies trainees. Exams run in full-screen: refreshing the page continues from where the trainee stopped, while pressing Escape more than twice or leaving full-screen for more than 10 seconds auto-submits the exam.</Item>
            <Item><strong>Trainees</strong> shows only trainees currently taking the exam (in progress). <strong>Results</strong> lets you search trainees by name or registration number, open Excel/Spreadsheet answer sheets in full-screen, grade written answers, and reopen an attempt while the exam is still open.</Item>
          </ul>
        </Section>

        <Section icon={Users} title="Trainees & suspensions">
          <ul className="space-y-2">
            <Item>Approve new registrations in Trainees, and click any row on desktop to inspect trainee details side-by-side.</Item>
            <Item>
              As an admin you can <strong>request</strong> a suspension — a master admin must confirm it before it takes effect.
            </Item>
            {isMaster ? (
              <>
                <Item>As a master admin you can suspend an account immediately (dormant), restore it, or mark it for permanent deletion (purged after 1 week).</Item>
                <Item>Re-registration with a deleted code is blocked and routed to the Contact Admin support form.</Item>
              </>
            ) : null}
          </ul>
        </Section>

        {isMaster ? (
          <Section icon={ShieldCheck} title="Master admin extras">
            <ul className="space-y-2">
              <Item>Promote any admin to master admin (Staff page) and change an admin&apos;s course assignment.</Item>
              <Item>Confirm or reject suspension requests, restore dormant accounts, and permanently delete accounts (Trainees page).</Item>
              <Item>See the full audit log (Audit log page) — every action by students, admins and master admins.</Item>
              <Item>Add new courses and clear all trainee notifications from the database (Settings page).</Item>
            </ul>
          </Section>
        ) : (
          <Section icon={UserCircle} title="As an admin (trainer)">
            <ul className="space-y-2">
              <Item>You picked your course on first login — it&apos;s locked. Ask the master admin to change it.</Item>
              <Item>You can manage attendance, configure training days, enter scores, manage exams, and run the training schedule.</Item>
              <Item>The audit log shows you student actions; the master admin sees everything.</Item>
            </ul>
          </Section>
        )}

        <Section icon={CalendarDays} title="Schedule & assignments">
          <ul className="space-y-2">
            <Item>Add training sessions in Training Schedule to plan each training day.</Item>
            <Item>Students see the schedule read-only.</Item>
          </ul>
        </Section>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-5 w-5 text-primary" />
            Need more help?
          </CardTitle>
          <CardDescription>Quick answers to common questions.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm text-muted-foreground md:grid-cols-2">
          <p>
            <strong>Forgot your password?</strong> Use “Forgot password” on the staff login page, or
            ask the master admin to reset it from Staff.
          </p>
          <p>
            <strong>Attendance can&apos;t be changed?</strong> Records are editable for {editHours} hours after
            the day (configurable in Settings); older days are locked.
          </p>
          <p>
            <strong>Change your password</strong> any time from Settings.
          </p>
          <p>
            <strong>Is this portal mobile-friendly?</strong> Yes — every module works on phones.
          </p>
        </CardContent>
      </Card>

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <ScrollText className="h-4 w-4" />
        Every data-changing action in this portal is recorded in the audit log.
      </p>
    </div>
  );
}
