"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateAttendanceTiming } from "@/lib/actions/settings";
import { formatCutoffHour } from "@/lib/date";

const HOURS = Array.from({ length: 23 }, (_, i) => i + 1);

export function AttendanceTimingManager({
  initialCutoffHour,
  initialEditHours,
}: {
  initialCutoffHour: number;
  initialEditHours: number;
}) {
  const router = useRouter();
  const [cutoffHour, setCutoffHour] = useState(String(initialCutoffHour));
  const [editHours, setEditHours] = useState(String(initialEditHours));
  const [isPending, startTransition] = useTransition();

  const dirty =
    Number(cutoffHour) !== initialCutoffHour || Number(editHours) !== initialEditHours;

  function handleSave() {
    const cutoff = Number(cutoffHour);
    const edit = Number(editHours);
    if (!Number.isInteger(edit) || edit < 1 || edit > 720) {
      toast.error("Edit window must be a whole number of hours between 1 and 720.");
      return;
    }
    startTransition(async () => {
      const result = await updateAttendanceTiming(cutoff, edit);
      if (result.ok) {
        toast.success(result.message ?? "Attendance timing updated.");
        router.refresh();
      } else {
        toast.error(result.error ?? "Could not update attendance timing.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="checkin-cutoff">Daily check-in cutoff (GMT)</Label>
          <Select value={cutoffHour} onValueChange={setCutoffHour} disabled={isPending}>
            <SelectTrigger id="checkin-cutoff" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HOURS.map((hour) => (
                <SelectItem key={hour} value={String(hour)}>
                  {formatCutoffHour(hour)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Trainees can self check-in before this time on training days.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="attendance-edit-hours">Trainer edit window (hours)</Label>
          <Input
            id="attendance-edit-hours"
            type="number"
            min={1}
            max={720}
            value={editHours}
            onChange={(e) => setEditHours(e.target.value)}
            disabled={isPending}
          />
          <p className="text-xs text-muted-foreground">
            How many hours after a day ends trainers can mark or edit attendance (1–720h).
          </p>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="button" size="sm" disabled={isPending || !dirty} onClick={handleSave}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save timing
        </Button>
      </div>
    </div>
  );
}
