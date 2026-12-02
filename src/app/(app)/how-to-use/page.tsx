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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
            <Item>Use the left sidebar (or top menu on mobile) to switch pages.</Item>
            <Item>Your assigned course badge appears beside the page title.</Item>
            <Item>Switch light/dark mode anytime using the theme icon at the top right.</Item>
          </ul>
        </Section>

        <Section icon={ClipboardCheck} title="Attendance">
          <ul className="space-y-2">
            <Item>
              Training days: <strong>{trainingDaysLabel}</strong> (check-in closes at{" "}
              <strong>{cutoffLabel}</strong>). Edit schedule and timing in <strong>Settings</strong>.
            </Item>
            <Item>Confirm or reject student check-ins, or mark attendance manually.</Item>
            <Item>Records can be edited for {editHours} hours; unmarked students are marked absent at day end.</Item>
          </ul>
        </Section>

        <Section icon={GraduationCap} title="Score sheet">
          <ul className="space-y-2">
            <Item>Pick a course tab under <strong>Assessments → Score sheet</strong> and enter weekly scores (out of 100).</Item>
            <Item>Use <strong>Add week</strong> to backfill a missing week; totals calculate automatically.</Item>
          </ul>
        </Section>

        <Section icon={FileQuestion} title="Exams">
          <ul className="space-y-2">
            <Item>Create a draft exam, add or upload questions (CSV, Excel, PDF, Word), and preview before opening.</Item>
            <Item>Exams run full-screen with shuffled questions/options per trainee; DevTools &amp; Print are blocked (Excel copy/paste still works).</Item>
            <Item>Monitor active attempts in <strong>Trainees</strong>, and grade written or Excel answers in <strong>Results</strong>.</Item>
          </ul>
        </Section>

        <Section icon={Users} title="Trainees">
          <ul className="space-y-2">
            <Item>Approve new registrations and click any row to view trainee details.</Item>
            {isMaster ? (
              <Item>Suspend, restore, or schedule accounts for deletion directly from the Trainees page.</Item>
            ) : (
              <Item>Request a trainee suspension anytime — a master admin confirms it.</Item>
            )}
          </ul>
        </Section>

        {isMaster ? (
          <Section icon={ShieldCheck} title="Master admin">
            <ul className="space-y-2">
              <Item>Manage staff roles and course assignments on the <strong>Staff</strong> page.</Item>
              <Item>View all activity in the <strong>Audit log</strong>, add courses, or clear notifications in <strong>Settings</strong>.</Item>
            </ul>
          </Section>
        ) : (
          <Section icon={UserCircle} title="Admin (trainer)">
            <ul className="space-y-2">
              <Item>Your course is set on first login — ask a master admin if it needs changing.</Item>
              <Item>You can manage attendance, scores, exams, and the training schedule.</Item>
            </ul>
          </Section>
        )}

        <Section icon={CalendarDays} title="Training schedule">
          <ul className="space-y-2">
            <Item>Add and manage upcoming sessions in <strong>Training Schedule</strong> (read-only for students).</Item>
          </ul>
        </Section>

        <Section icon={BookOpen} title="Quick help">
          <ul className="space-y-2">
            <Item><strong>Forgot password?</strong> Use “Forgot password” on the login page or ask a master admin.</Item>
            <Item><strong>Change password:</strong> Update it anytime in <strong>Settings</strong>.</Item>
          </ul>
        </Section>
      </div>

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <ScrollText className="h-4 w-4" />
        All portal actions are recorded in the audit log.
      </p>
    </div>
  );
}
