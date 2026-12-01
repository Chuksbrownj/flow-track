import { Bell, BookOpen, Building2, CalendarDays, Clock3, Info, ShieldCheck } from "lucide-react";
import { AttendanceTimingManager } from "@/components/settings/attendance-timing-manager";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { ClearNotificationsButton } from "@/components/settings/clear-notifications-button";
import { CoursesManager } from "@/components/settings/courses-manager";
import { TrainingDaysManager } from "@/components/settings/training-days-manager";
import { requireStaff } from "@/lib/auth-guard";
import { db } from "@/db/client";
import { courses, notifications } from "@/db/schema";
import { getAttendanceSettings } from "@/lib/training-days";
import { asc, count } from "drizzle-orm";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata = { title: "Settings" };

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-medium">{value}</p>
    </div>
  );
}

export default async function SettingsPage() {
  const user = await requireStaff();
  const isMaster = user.role === "master_admin";

  const [courseRows, attendanceSettings, notificationCountRows] = await Promise.all([
    db().select().from(courses).orderBy(asc(courses.name)),
    getAttendanceSettings(),
    isMaster ? db().select({ value: count() }).from(notifications) : Promise.resolve([{ value: 0 }]),
  ]);
  const { trainingDays, cutoffHour, editHours } = attendanceSettings;
  const notificationCount = notificationCountRows[0]?.value ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Organisation and programme information.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              Organisation
            </CardTitle>
            <CardDescription>Programme owner details.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Organisation" value="OYA Waste Management Limited" />
            <Field label="Programme" value="HYPREP Digital Skills Training Programme" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Info className="h-5 w-5 text-primary" />
              Application
            </CardTitle>
            <CardDescription>About this system.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Application" value="FlowTrack" />
            <Field label="Version" value="0.1.0" />
            <p className="text-sm text-muted-foreground">
              Training management system for the OYA / HYPREP Digital Skills Training Programme.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-primary" />
              Courses
            </CardTitle>
            <CardDescription>
              {isMaster
                ? "Manage the programme's active courses. They drive the score sheet columns and exam topics."
                : "The active programme courses. Only the master admin can change these."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CoursesManager
              isMaster={isMaster}
              courses={courseRows.map((course) => ({
                id: course.id,
                name: course.name,
                active: course.active,
              }))}
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-primary" />
              Training Days
            </CardTitle>
            <CardDescription>
              Choose which days of the week count as training days for attendance check-in, auto-absence settlement, and the attendance calendar.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TrainingDaysManager initialDays={trainingDays} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock3 className="h-5 w-5 text-primary" />
              Attendance Timing
            </CardTitle>
            <CardDescription>
              Configure the daily trainee check-in cutoff time and how long trainers can edit past attendance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AttendanceTimingManager initialCutoffHour={cutoffHour} initialEditHours={editHours} />
          </CardContent>
        </Card>

        {isMaster ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary" />
                Notifications
              </CardTitle>
              <CardDescription>
                Clear all trainee notifications stored in the database.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ClearNotificationsButton totalCount={notificationCount} />
            </CardContent>
          </Card>
        ) : null}

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Security
            </CardTitle>
            <CardDescription>Update your account password.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
