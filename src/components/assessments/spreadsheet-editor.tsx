"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { parseSpreadsheetStarterFile } from "@/lib/actions/exams";
import type { SpreadsheetData } from "@/lib/spreadsheet";

const UniverSheet = dynamic(() => import("./univer-sheet"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] w-full items-center justify-center rounded-lg border bg-white text-xs text-slate-500">
      Loading spreadsheet...
    </div>
  ),
});

export function SpreadsheetEditor({
  value,
  onChange,
  starter,
  readOnly = false,
  allowUpload = false,
  fullScreen = false,
}: {
  value: SpreadsheetData;
  onChange?: (next: SpreadsheetData) => void;
  starter?: SpreadsheetData;
  readOnly?: boolean;
  allowUpload?: boolean;
  fullScreen?: boolean;
}) {
  const [instanceKey, setInstanceKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFileUpload(file: File) {
    if (!onChange) return;
    const formData = new FormData();
    formData.set("file", file);
    const result = await parseSpreadsheetStarterFile(formData);
    if (result.ok && result.data) {
      onChange(result.data);
      setInstanceKey((k) => k + 1);
    } else {
      toast.error(result.error ?? "Could not load spreadsheet.");
    }
  }

  return (
    <div className="space-y-2">
      {!readOnly && (allowUpload || starter) ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {allowUpload ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFileUpload(file);
                  event.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Load .xlsx/.csv
              </Button>
            </>
          ) : null}
          {starter && onChange ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-xs text-muted-foreground"
              title="Reset sheet to starter values"
              onClick={() => {
                onChange(starter);
                setInstanceKey((k) => k + 1);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          ) : null}
        </div>
      ) : null}

      <UniverSheet
        key={instanceKey}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        fullScreen={fullScreen}
      />
    </div>
  );
}
