"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateTrainingDays } from "@/lib/actions/settings";
import { formatTrainingDays } from "@/lib/date";
import { cn } from "@/lib/utils";

const WEEKDAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 0, short: "Sun", label: "Sunday" },
] as const;

export function TrainingDaysManager({ initialDays }: { initialDays: number[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<number[]>(initialDays);
  const [isPending, startTransition] = useTransition();

  const sortedInitial = [...new Set(initialDays)].sort((a, b) => a - b);
  const sortedSelected = [...new Set(selected)].sort((a, b) => a - b);
  const dirty =
    sortedInitial.length !== sortedSelected.length ||
    sortedInitial.some((d, i) => d !== sortedSelected[i]);

  function toggleDay(day: number) {
    setSelected((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  function handleSave() {
    if (selected.length === 0) {
      toast.error("Select at least one training day of the week.");
      return;
    }
    startTransition(async () => {
      const result = await updateTrainingDays(selected);
      if (result.ok) {
        toast.success(result.message ?? "Training days updated.");
        router.refresh();
      } else {
        toast.error(result.error ?? "Could not update training days.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
        {WEEKDAYS.map((day) => {
          const active = selected.includes(day.value);
          return (
            <button
              key={day.value}
              type="button"
              disabled={isPending}
              onClick={() => toggleDay(day.value)}
              aria-pressed={active}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              title={day.label}
            >
              {active ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
              <span>{day.short}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Active days:{" "}
          <span className="font-medium text-foreground">
            {formatTrainingDays(selected)}
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          disabled={isPending || !dirty || selected.length === 0}
          onClick={handleSave}
        >
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save training days
        </Button>
      </div>
    </div>
  );
}
