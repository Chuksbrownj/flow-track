"use client";

import { useMemo, useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSpreadsheetStarterFile } from "@/lib/actions/exams";
import {
  colIndexToLetter,
  evaluateSheet,
  formatCellRef,
  type SpreadsheetData,
} from "@/lib/spreadsheet";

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
  const displayRows = fullScreen ? Math.max(25, value.rows) : value.rows;
  const displayCols = fullScreen ? Math.max(14, value.cols) : value.cols;
  const [selected, setSelected] = useState<string>("A1");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<string>("");
  const fileRef = useRef<HTMLInputElement>(null);

  const evaluated = useMemo(() => evaluateSheet(value), [value]);
  const selectedRaw = value.cells[selected] ?? "";

  function commitCell(ref: string, raw: string) {
    if (readOnly || !onChange) return;
    const nextCells = { ...value.cells };
    if (raw === "") {
      delete nextCells[ref];
    } else {
      nextCells[ref] = raw;
    }
    onChange({
      rows: Math.max(value.rows, displayRows),
      cols: Math.max(value.cols, displayCols),
      cells: nextCells,
    });
  }

  function startEditing(ref: string, initialValue?: string) {
    if (readOnly) return;
    setSelected(ref);
    setEditing(ref);
    setDraft(initialValue !== undefined ? initialValue : (value.cells[ref] ?? ""));
  }

  function finishEditing(commit: boolean, moveRow = 0, moveCol = 0) {
    if (editing && commit) {
      commitCell(editing, draft);
    }
    setEditing(null);
    if (moveRow !== 0 || moveCol !== 0) {
      const match = /^([A-Z]+)(\d+)$/.exec(selected);
      if (match) {
        const colIdx = match[1].charCodeAt(0) - 65;
        const rowIdx = Number(match[2]) - 1;
        const nextRow = Math.max(0, Math.min(displayRows - 1, rowIdx + moveRow));
        const nextCol = Math.max(0, Math.min(displayCols - 1, colIdx + moveCol));
        setSelected(formatCellRef(nextRow, nextCol));
      }
    }
  }

  async function handleFileUpload(file: File) {
    if (!onChange) return;
    const formData = new FormData();
    formData.set("file", file);
    const result = await parseSpreadsheetStarterFile(formData);
    if (result.ok && result.data) {
      onChange(result.data);
      setSelected("A1");
      setEditing(null);
    } else {
      toast.error(result.error ?? "Could not load spreadsheet.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2">
        <span className="inline-flex min-w-10 items-center justify-center rounded border bg-background px-2 py-1 text-xs font-semibold tabular-nums">
          {selected}
        </span>
        <span className="text-xs font-mono text-muted-foreground">fx</span>
        <Input
          value={editing === selected ? draft : selectedRaw}
          readOnly={readOnly}
          placeholder={readOnly ? "" : "Enter value or =FORMULA (e.g. =SUM(A1:A5))"}
          className="h-8 flex-1 font-mono text-xs"
          onFocus={() => {
            if (!readOnly && editing !== selected) {
              setEditing(selected);
              setDraft(selectedRaw);
            }
          }}
          onChange={(event) => {
            if (readOnly) return;
            setEditing(selected);
            setDraft(event.target.value);
          }}
          onBlur={() => finishEditing(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              finishEditing(true, 1, 0);
            } else if (event.key === "Escape") {
              event.preventDefault();
              finishEditing(false);
            }
          }}
        />
        {allowUpload && !readOnly ? (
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
              className="h-8 gap-1.5 text-xs"
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Load .xlsx/.csv
            </Button>
          </>
        ) : null}
        {starter && !readOnly && onChange ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1 text-xs text-muted-foreground"
            title="Reset sheet to starter values"
            onClick={() => {
              onChange(starter);
              setEditing(null);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        ) : null}
      </div>

      <div
        className={`overflow-auto rounded-lg border bg-background ${
          fullScreen ? "h-[calc(100vh-19rem)] min-h-[480px]" : "max-h-80"
        }`}
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              <th className="w-10 border-b border-r bg-muted px-2 py-1 text-center font-medium text-muted-foreground" />
              {Array.from({ length: displayCols }, (_, c) => (
                <th
                  key={c}
                  className="min-w-24 border-b border-r px-2 py-1 text-center font-semibold text-muted-foreground last:border-r-0"
                >
                  {colIndexToLetter(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: displayRows }, (_, r) => (
              <tr key={r}>
                <td className="sticky left-0 border-b border-r bg-muted/60 px-2 py-1 text-center font-medium text-muted-foreground tabular-nums">
                  {r + 1}
                </td>
                {Array.from({ length: displayCols }, (_, c) => {
                  const ref = formatCellRef(r, c);
                  const isSelected = selected === ref;
                  const isEditing = editing === ref;
                  const raw = value.cells[ref] ?? "";
                  const display =
                    raw === ""
                      ? ""
                      : evaluated[ref] !== undefined
                        ? String(evaluated[ref])
                        : raw;
                  const isError = typeof display === "string" && display.startsWith("#");

                  return (
                    <td
                      key={c}
                      onClick={() => {
                        if (editing && editing !== ref) finishEditing(true);
                        setSelected(ref);
                      }}
                      onDoubleClick={() => startEditing(ref)}
                      className={`border-b border-r p-0 last:border-r-0 ${
                        isSelected ? "ring-2 ring-inset ring-primary" : ""
                      }`}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          onBlur={() => finishEditing(true)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              finishEditing(true, 1, 0);
                            } else if (event.key === "Tab") {
                              event.preventDefault();
                              finishEditing(true, 0, event.shiftKey ? -1 : 1);
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              finishEditing(false);
                            }
                          }}
                          className="h-7 w-full bg-background px-2 font-mono text-xs outline-none"
                        />
                      ) : (
                        <div
                          className={`h-7 truncate px-2 leading-7 ${
                            isError ? "font-medium text-destructive" : ""
                          } ${typeof evaluated[ref] === "number" ? "text-right tabular-nums" : ""}`}
                          title={raw.startsWith("=") ? `${raw} → ${display}` : display}
                        >
                          {display}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
