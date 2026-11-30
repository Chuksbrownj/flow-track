"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  DollarSign,
  Percent,
  Plus,
  Redo2,
  RotateCcw,
  Undo2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSpreadsheetStarterFile } from "@/lib/actions/exams";
import {
  MAX_SHEET_COLS,
  MAX_SHEET_ROWS,
  colIndexToLetter,
  evaluateSheet,
  formatCellRef,
  parseCellRef,
  type CellStyle,
  type SpreadsheetData,
} from "@/lib/spreadsheet";

const EXCEL_FUNCTIONS = [
  { name: "SUM", syntax: "=SUM(A1:A10)" },
  { name: "AVERAGE", syntax: "=AVERAGE(A1:A10)" },
  { name: "COUNT", syntax: "=COUNT(A1:A10)" },
  { name: "COUNTA", syntax: "=COUNTA(A1:A10)" },
  { name: "IF", syntax: '=IF(A1>=50,"Pass","Fail")' },
  { name: "COUNTIF", syntax: '=COUNTIF(A1:A10,">50")' },
  { name: "SUMIF", syntax: '=SUMIF(A1:A10,">50",B1:B10)' },
  { name: "SUMIFS", syntax: '=SUMIFS(C1:C10,A1:A10,"Sales")' },
  { name: "VLOOKUP", syntax: "=VLOOKUP(A2,B2:D10,2,FALSE)" },
  { name: "XLOOKUP", syntax: "=XLOOKUP(A2,B2:B10,C2:C10)" },
  { name: "INDEX", syntax: "=INDEX(A1:C10,2,3)" },
  { name: "MATCH", syntax: "=MATCH(A2,B1:B10,0)" },
  { name: "MIN", syntax: "=MIN(A1:A10)" },
  { name: "MAX", syntax: "=MAX(A1:A10)" },
  { name: "ROUND", syntax: "=ROUND(A1,2)" },
  { name: "TRIM", syntax: "=TRIM(A1)" },
  { name: "LEFT", syntax: "=LEFT(A1,4)" },
  { name: "RIGHT", syntax: "=RIGHT(A1,4)" },
];

function formatDisplay(val: string | number | boolean, style?: CellStyle): string {
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (typeof val === "number") {
    if (style?.format === "currency") {
      return val.toLocaleString(undefined, { style: "currency", currency: "USD" });
    }
    if (style?.format === "percent") {
      return `${(val * 100).toFixed(1)}%`;
    }
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  }
  return val;
}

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
  const [history, setHistory] = useState<SpreadsheetData[]>([]);
  const [redoStack, setRedoStack] = useState<SpreadsheetData[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const evaluated = useMemo(() => evaluateSheet(value), [value]);
  const selectedRaw = value.cells[selected] ?? "";
  const selectedCoord = parseCellRef(selected) ?? { row: 0, col: 0 };
  const selectedStyle = value.styles?.[selected];

  const activeFormulaText = editing === selected ? draft : selectedRaw;
  const formulaSuggestions = useMemo(() => {
    if (readOnly || !activeFormulaText.startsWith("=")) return [];
    const match = /=([A-Za-z]+)$/.exec(activeFormulaText);
    if (!match) return [];
    const prefix = match[1].toUpperCase();
    return EXCEL_FUNCTIONS.filter((f) => f.name.startsWith(prefix)).slice(0, 5);
  }, [activeFormulaText, readOnly]);

  function pushChange(next: SpreadsheetData) {
    if (readOnly || !onChange) return;
    setHistory((prev) => [...prev.slice(-29), value]);
    setRedoStack([]);
    onChange(next);
  }

  function handleUndo() {
    if (readOnly || !onChange || history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setRedoStack((r) => [...r, value]);
    onChange(prev);
    setEditing(null);
  }

  function handleRedo() {
    if (readOnly || !onChange || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, value]);
    onChange(next);
    setEditing(null);
  }

  function commitCell(ref: string, raw: string) {
    if (readOnly || !onChange) return;
    if ((value.cells[ref] ?? "") === raw) return;
    const nextCells = { ...value.cells };
    if (raw === "") {
      delete nextCells[ref];
    } else {
      nextCells[ref] = raw;
    }
    pushChange({
      ...value,
      rows: Math.max(value.rows, displayRows),
      cols: Math.max(value.cols, displayCols),
      cells: nextCells,
    });
  }

  function updateCellStyle(patch: Partial<CellStyle>) {
    if (readOnly || !onChange) return;
    const current = value.styles?.[selected] ?? {};
    const nextStyle = { ...current, ...patch };
    pushChange({
      ...value,
      rows: Math.max(value.rows, displayRows),
      cols: Math.max(value.cols, displayCols),
      styles: { ...(value.styles ?? {}), [selected]: nextStyle },
    });
  }

  function moveSelection(dRow: number, dCol: number) {
    const nextRow = Math.max(0, Math.min(displayRows - 1, selectedCoord.row + dRow));
    const nextCol = Math.max(0, Math.min(displayCols - 1, selectedCoord.col + dCol));
    setSelected(formatCellRef(nextRow, nextCol));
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
      moveSelection(moveRow, moveCol);
    }
    gridRef.current?.focus();
  }

  async function handleFileUpload(file: File) {
    if (!onChange) return;
    const formData = new FormData();
    formData.set("file", file);
    const result = await parseSpreadsheetStarterFile(formData);
    if (result.ok && result.data) {
      pushChange(result.data);
      setSelected("A1");
      setEditing(null);
    } else {
      toast.error(result.error ?? "Could not load spreadsheet.");
    }
  }

  const numericStats = useMemo(() => {
    const nums = Object.values(evaluated).filter((v): v is number => typeof v === "number");
    if (nums.length === 0) return null;
    const sum = nums.reduce((a, b) => a + b, 0);
    return { count: nums.length, sum, avg: sum / nums.length };
  }, [evaluated]);

  return (
    <div className="overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 shadow-sm">
      {!readOnly ? (
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-slate-700 hover:bg-slate-200/70"
            title="Undo"
            disabled={history.length === 0}
            onClick={handleUndo}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-slate-700 hover:bg-slate-200/70"
            title="Redo"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-4 w-px bg-slate-300" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.bold ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Bold"
            onClick={() => updateCellStyle({ bold: !selectedStyle?.bold })}
          >
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.align === "left" ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Align left"
            onClick={() => updateCellStyle({ align: "left" })}
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.align === "center" ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Align center"
            onClick={() => updateCellStyle({ align: "center" })}
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.align === "right" ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Align right"
            onClick={() => updateCellStyle({ align: "right" })}
          >
            <AlignRight className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-4 w-px bg-slate-300" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.format === "currency" ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Currency format ($)"
            onClick={() =>
              updateCellStyle({
                format: selectedStyle?.format === "currency" ? "general" : "currency",
              })
            }
          >
            <DollarSign className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`h-7 w-7 hover:bg-slate-200/70 ${
              selectedStyle?.format === "percent" ? "bg-emerald-100 text-emerald-800" : "text-slate-700"
            }`}
            title="Percent format (%)"
            onClick={() =>
              updateCellStyle({
                format: selectedStyle?.format === "percent" ? "general" : "percent",
              })
            }
          >
            <Percent className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-4 w-px bg-slate-300" />
          {displayRows < MAX_SHEET_ROWS ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
              onClick={() =>
                pushChange({ ...value, rows: Math.min(MAX_SHEET_ROWS, displayRows + 5), cols: displayCols })
              }
            >
              <Plus className="h-3 w-3" />
              Rows
            </Button>
          ) : null}
          {displayCols < MAX_SHEET_COLS ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
              onClick={() =>
                pushChange({ ...value, rows: displayRows, cols: Math.min(MAX_SHEET_COLS, displayCols + 2) })
              }
            >
              <Plus className="h-3 w-3" />
              Cols
            </Button>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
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
                  className="h-7 gap-1.5 border-slate-300 bg-white px-2.5 text-xs text-slate-700 hover:bg-slate-100"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load .xlsx/.csv
                </Button>
              </>
            ) : null}
            {starter ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-slate-600 hover:bg-slate-200/70"
                title="Reset sheet to starter values"
                onClick={() => {
                  pushChange(starter);
                  setEditing(null);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="relative flex items-center gap-2 border-b border-slate-200 bg-white px-2 py-1.5">
        <span className="inline-flex h-7 min-w-12 items-center justify-center rounded border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800 tabular-nums">
          {selected}
        </span>
        <span className="text-xs font-serif italic text-emerald-700 font-semibold">fx</span>
        <Input
          value={editing === selected ? draft : selectedRaw}
          readOnly={readOnly}
          placeholder={readOnly ? "" : "Type value or =FORMULA (e.g. =SUM(A1:A5))"}
          className="h-7 flex-1 border-slate-200 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus-visible:ring-emerald-600"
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
        {formulaSuggestions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            {formulaSuggestions.map((fn) => (
              <button
                key={fn.name}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  setEditing(selected);
                  setDraft(fn.syntax);
                }}
                className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                title={fn.syntax}
              >
                {fn.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div
        ref={gridRef}
        tabIndex={readOnly ? -1 : 0}
        onKeyDown={(event) => {
          if (readOnly || editing) return;
          if (event.key === "ArrowUp") {
            event.preventDefault();
            moveSelection(-1, 0);
          } else if (event.key === "ArrowDown" || event.key === "Enter") {
            event.preventDefault();
            moveSelection(1, 0);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            moveSelection(0, -1);
          } else if (event.key === "ArrowRight" || event.key === "Tab") {
            event.preventDefault();
            moveSelection(0, event.shiftKey ? -1 : 1);
          } else if (event.key === "Backspace" || event.key === "Delete") {
            event.preventDefault();
            commitCell(selected, "");
          } else if (event.key === "F2") {
            event.preventDefault();
            startEditing(selected);
          } else if (
            event.key.length === 1 &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            startEditing(selected, event.key);
          }
        }}
        className={`overflow-auto bg-white outline-none ${
          fullScreen ? "h-[calc(100vh-22rem)] min-h-[460px]" : "max-h-80"
        }`}
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-11 border-b border-r border-slate-300 bg-slate-100 px-2 py-1 text-center font-medium text-slate-500" />
              {Array.from({ length: displayCols }, (_, c) => {
                const isColActive = c === selectedCoord.col;
                return (
                  <th
                    key={c}
                    className={`min-w-24 border-b border-r border-slate-300 px-2 py-1 text-center font-semibold last:border-r-0 ${
                      isColActive
                        ? "bg-emerald-100/80 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {colIndexToLetter(c)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: displayRows }, (_, r) => {
              const isRowActive = r === selectedCoord.row;
              return (
                <tr key={r}>
                  <td
                    className={`sticky left-0 border-b border-r border-slate-300 px-2 py-1 text-center font-medium tabular-nums ${
                      isRowActive
                        ? "bg-emerald-100/80 text-emerald-800 font-semibold"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {r + 1}
                  </td>
                  {Array.from({ length: displayCols }, (_, c) => {
                    const ref = formatCellRef(r, c);
                    const isSelected = selected === ref;
                    const isEditing = editing === ref;
                    const raw = value.cells[ref] ?? "";
                    const cellStyle = value.styles?.[ref];
                    const evalVal = evaluated[ref];
                    const display =
                      raw === ""
                        ? ""
                        : evalVal !== undefined
                          ? formatDisplay(evalVal, cellStyle)
                          : raw;
                    const isError = typeof display === "string" && display.startsWith("#");
                    const alignClass =
                      cellStyle?.align === "center"
                        ? "text-center"
                        : cellStyle?.align === "right"
                          ? "text-right"
                          : cellStyle?.align === "left"
                            ? "text-left"
                            : typeof evalVal === "number"
                              ? "text-right"
                              : "text-left";

                    return (
                      <td
                        key={c}
                        onClick={() => {
                          if (editing && editing !== ref) finishEditing(true);
                          setSelected(ref);
                          gridRef.current?.focus();
                        }}
                        onDoubleClick={() => startEditing(ref)}
                        className={`border-b border-r border-slate-200 p-0 last:border-r-0 ${
                          isSelected
                            ? "bg-emerald-50/40 ring-2 ring-inset ring-[#217346]"
                            : "bg-white hover:bg-slate-50"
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
                            className="h-7 w-full bg-white px-2 font-mono text-xs text-slate-900 outline-none"
                          />
                        ) : (
                          <div
                            className={`h-7 truncate px-2 leading-7 ${alignClass} ${
                              cellStyle?.bold ? "font-semibold" : ""
                            } ${isError ? "font-medium text-red-600" : "text-slate-900"} ${
                              typeof evalVal === "number" ? "tabular-nums" : ""
                            }`}
                            title={raw.startsWith("=") ? `${raw} → ${display}` : display}
                          >
                            {display}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-600">
        <div className="flex items-center gap-2">
          <span className="rounded-t border border-b-0 border-slate-300 bg-white px-2.5 py-0.5 font-semibold text-emerald-700">
            Sheet1
          </span>
          <span>
            {displayRows} × {displayCols}
          </span>
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          {numericStats ? (
            <>
              <span>Count: {numericStats.count}</span>
              <span>Sum: {Number(numericStats.sum.toFixed(2))}</span>
              <span>Average: {Number(numericStats.avg.toFixed(2))}</span>
            </>
          ) : (
            <span>Click a cell and type directly · Arrow keys to navigate</span>
          )}
        </div>
      </div>
    </div>
  );
}
