"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  Bold,
  Check,
  Clipboard,
  Columns3,
  Copy,
  DollarSign,
  Eye,
  FilterX,
  Grid3x3,
  Italic,
  PaintBucket,
  Percent,
  Plus,
  Redo2,
  RotateCcw,
  Rows3,
  Sigma,
  Snowflake,
  Strikethrough,
  Table2,
  Trash2,
  Underline,
  Undo2,
  Upload,
  WrapText,
  X,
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

type RibbonTab = "start" | "insert" | "formulas" | "data" | "view";
type PivotAgg = "SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX";

const FONT_FAMILIES = ["Arial", "Calibri", "Times New Roman", "Courier New", "Georgia", "Verdana"];
const FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24];

const FORMULA_CATEGORIES: Record<string, { name: string; syntax: string }[]> = {
  "Math & Trig": [
    { name: "SUM", syntax: "=SUM(A1:A10)" },
    { name: "SUMIF", syntax: '=SUMIF(A1:A10,">50",B1:B10)' },
    { name: "SUMIFS", syntax: '=SUMIFS(C1:C10,A1:A10,"Sales")' },
    { name: "ROUND", syntax: "=ROUND(A1,2)" },
    { name: "ABS", syntax: "=ABS(A1)" },
  ],
  Statistical: [
    { name: "AVERAGE", syntax: "=AVERAGE(A1:A10)" },
    { name: "COUNT", syntax: "=COUNT(A1:A10)" },
    { name: "COUNTA", syntax: "=COUNTA(A1:A10)" },
    { name: "COUNTIF", syntax: '=COUNTIF(A1:A10,">50")' },
    { name: "MIN", syntax: "=MIN(A1:A10)" },
    { name: "MAX", syntax: "=MAX(A1:A10)" },
  ],
  Logical: [
    { name: "IF", syntax: '=IF(A1>=50,"Pass","Fail")' },
    { name: "AND", syntax: "=AND(A1>0,B1>0)" },
    { name: "OR", syntax: "=OR(A1>0,B1>0)" },
    { name: "NOT", syntax: "=NOT(A1=0)" },
    { name: "IFERROR", syntax: '=IFERROR(A1/B1,"Error")' },
  ],
  "Lookup & Ref": [
    { name: "VLOOKUP", syntax: "=VLOOKUP(A2,B2:D10,2,FALSE)" },
    { name: "XLOOKUP", syntax: "=XLOOKUP(A2,B2:B10,C2:C10)" },
    { name: "INDEX", syntax: "=INDEX(A1:C10,2,3)" },
    { name: "MATCH", syntax: "=MATCH(A2,B1:B10,0)" },
  ],
  Text: [
    { name: "LEFT", syntax: "=LEFT(A1,4)" },
    { name: "RIGHT", syntax: "=RIGHT(A1,4)" },
    { name: "MID", syntax: "=MID(A1,2,3)" },
    { name: "LEN", syntax: "=LEN(A1)" },
    { name: "TRIM", syntax: "=TRIM(A1)" },
    { name: "UPPER", syntax: "=UPPER(A1)" },
    { name: "LOWER", syntax: "=LOWER(A1)" },
    { name: "CONCAT", syntax: '=CONCAT(A1," ",B1)' },
  ],
  "Date & Time": [
    { name: "TODAY", syntax: "=TODAY()" },
    { name: "NOW", syntax: "=NOW()" },
  ],
};

const ALL_FUNCTIONS = Object.values(FORMULA_CATEGORIES).flat();

function formatDisplay(val: string | number | boolean, style?: CellStyle): string {
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (typeof val === "number") {
    if (style?.format === "currency") {
      return val.toLocaleString(undefined, { style: "currency", currency: "USD" });
    }
    if (style?.format === "percent") {
      return `${(val * 100).toFixed(1)}%`;
    }
    if (style?.format === "number") {
      return val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  }
  return val;
}

function detectUsedBounds(cells: Record<string, string>) {
  let maxRow = 0;
  let maxCol = 0;
  let hasAny = false;
  for (const [ref, val] of Object.entries(cells)) {
    if (val === "") continue;
    const coord = parseCellRef(ref);
    if (!coord) continue;
    hasAny = true;
    if (coord.row > maxRow) maxRow = coord.row;
    if (coord.col > maxCol) maxCol = coord.col;
  }
  return hasAny ? { maxRow, maxCol } : null;
}

export function SpreadsheetEditor({
  value,
  onChange,
  starter,
  readOnly = false,
  allowUpload = false,
  fullScreen = false,
  fillHeight = false,
}: {
  value: SpreadsheetData;
  onChange?: (next: SpreadsheetData) => void;
  starter?: SpreadsheetData;
  readOnly?: boolean;
  allowUpload?: boolean;
  fullScreen?: boolean;
  fillHeight?: boolean;
}) {
  const displayRows = fullScreen ? Math.max(40, value.rows) : Math.max(10, value.rows);
  const displayCols = fullScreen ? Math.max(20, value.cols) : Math.max(6, value.cols);

  const [activeTab, setActiveTab] = useState<RibbonTab>("start");
  const [selected, setSelected] = useState<string>("A1");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<string>("");
  const [clipboard, setClipboard] = useState<{ raw: string; style?: CellStyle } | null>(null);
  const [history, setHistory] = useState<SpreadsheetData[]>([]);
  const [redoStack, setRedoStack] = useState<SpreadsheetData[]>([]);
  const [showGridlines, setShowGridlines] = useState(true);
  const [showFormulaBar, setShowFormulaBar] = useState(true);
  const [freezeTopRow, setFreezeTopRow] = useState(false);
  const [freezeFirstCol, setFreezeFirstCol] = useState(false);
  const [zoom, setZoom] = useState<75 | 100 | 125>(100);

  // Pivot Table builder state
  const [showPivotModal, setShowPivotModal] = useState(false);
  const [pivotRowCol, setPivotRowCol] = useState<number>(0);
  const [pivotValCol, setPivotValCol] = useState<number>(1);
  const [pivotAgg, setPivotAgg] = useState<PivotAgg>("SUM");
  const [pivotDest, setPivotDest] = useState<string>("");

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
    return ALL_FUNCTIONS.filter((f) => f.name.startsWith(prefix)).slice(0, 6);
  }, [activeFormulaText, readOnly]);

  const usedBounds = useMemo(() => detectUsedBounds(value.cells), [value.cells]);
  const pivotHeaders = useMemo(() => {
    if (!usedBounds) return [];
    const headers: { col: number; label: string }[] = [];
    for (let c = 0; c <= usedBounds.maxCol; c += 1) {
      const ref = formatCellRef(0, c);
      const text = value.cells[ref]?.trim();
      headers.push({
        col: c,
        label: text ? `${colIndexToLetter(c)}: ${text}` : `Column ${colIndexToLetter(c)}`,
      });
    }
    return headers;
  }, [usedBounds, value.cells]);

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

  function shiftRow(atRow: number, delta: 1 | -1) {
    if (readOnly) return;
    const nextCells: Record<string, string> = {};
    const nextStyles: Record<string, CellStyle> = {};
    for (const [ref, val] of Object.entries(value.cells)) {
      const coord = parseCellRef(ref);
      if (!coord) continue;
      if (delta === -1 && coord.row === atRow) continue;
      const newRow = coord.row >= atRow ? coord.row + delta : coord.row;
      if (newRow >= 0 && newRow < MAX_SHEET_ROWS) {
        nextCells[formatCellRef(newRow, coord.col)] = val;
      }
    }
    if (value.styles) {
      for (const [ref, st] of Object.entries(value.styles)) {
        const coord = parseCellRef(ref);
        if (!coord) continue;
        if (delta === -1 && coord.row === atRow) continue;
        const newRow = coord.row >= atRow ? coord.row + delta : coord.row;
        if (newRow >= 0 && newRow < MAX_SHEET_ROWS) {
          nextStyles[formatCellRef(newRow, coord.col)] = st;
        }
      }
    }
    pushChange({ ...value, cells: nextCells, styles: nextStyles });
  }

  function shiftCol(atCol: number, delta: 1 | -1) {
    if (readOnly) return;
    const nextCells: Record<string, string> = {};
    const nextStyles: Record<string, CellStyle> = {};
    for (const [ref, val] of Object.entries(value.cells)) {
      const coord = parseCellRef(ref);
      if (!coord) continue;
      if (delta === -1 && coord.col === atCol) continue;
      const newCol = coord.col >= atCol ? coord.col + delta : coord.col;
      if (newCol >= 0 && newCol < MAX_SHEET_COLS) {
        nextCells[formatCellRef(coord.row, newCol)] = val;
      }
    }
    if (value.styles) {
      for (const [ref, st] of Object.entries(value.styles)) {
        const coord = parseCellRef(ref);
        if (!coord) continue;
        if (delta === -1 && coord.col === atCol) continue;
        const newCol = coord.col >= atCol ? coord.col + delta : coord.col;
        if (newCol >= 0 && newCol < MAX_SHEET_COLS) {
          nextStyles[formatCellRef(coord.row, newCol)] = st;
        }
      }
    }
    pushChange({ ...value, cells: nextCells, styles: nextStyles });
  }

  function handleSortColumn(ascending: boolean) {
    if (readOnly || !usedBounds) return;
    const sortCol = selectedCoord.col;
    const rowsData: { values: Record<number, string> }[] = [];
    for (let r = 1; r <= usedBounds.maxRow; r += 1) {
      const rowValues: Record<number, string> = {};
      let nonEmpty = false;
      for (let c = 0; c <= usedBounds.maxCol; c += 1) {
        const raw = value.cells[formatCellRef(r, c)];
        if (raw !== undefined && raw !== "") {
          rowValues[c] = raw;
          nonEmpty = true;
        }
      }
      if (nonEmpty) rowsData.push({ values: rowValues });
    }
    rowsData.sort((a, b) => {
      const av = a.values[sortCol] ?? "";
      const bv = b.values[sortCol] ?? "";
      const an = Number(av);
      const bn = Number(bv);
      const cmp =
        av !== "" && bv !== "" && Number.isFinite(an) && Number.isFinite(bn)
          ? an - bn
          : av.localeCompare(bv);
      return ascending ? cmp : -cmp;
    });

    const nextCells = { ...value.cells };
    for (let r = 1; r <= usedBounds.maxRow; r += 1) {
      for (let c = 0; c <= usedBounds.maxCol; c += 1) {
        delete nextCells[formatCellRef(r, c)];
      }
    }
    rowsData.forEach((rowObj, idx) => {
      for (const [cStr, val] of Object.entries(rowObj.values)) {
        nextCells[formatCellRef(idx + 1, Number(cStr))] = val;
      }
    });
    pushChange({ ...value, cells: nextCells });
    toast.success(`Sorted by column ${colIndexToLetter(sortCol)} (${ascending ? "A–Z" : "Z–A"}).`);
  }

  function handleRemoveDuplicates() {
    if (readOnly || !usedBounds) return;
    const col = selectedCoord.col;
    const seen = new Set<string>();
    const keptRows: Record<number, string>[] = [];
    let removed = 0;

    for (let r = 1; r <= usedBounds.maxRow; r += 1) {
      const key = String(value.cells[formatCellRef(r, col)] ?? "").trim().toLowerCase();
      const rowValues: Record<number, string> = {};
      let nonEmpty = false;
      for (let c = 0; c <= usedBounds.maxCol; c += 1) {
        const raw = value.cells[formatCellRef(r, c)];
        if (raw !== undefined && raw !== "") {
          rowValues[c] = raw;
          nonEmpty = true;
        }
      }
      if (!nonEmpty) continue;
      if (seen.has(key)) {
        removed += 1;
      } else {
        seen.add(key);
        keptRows.push(rowValues);
      }
    }

    const nextCells = { ...value.cells };
    for (let r = 1; r <= usedBounds.maxRow; r += 1) {
      for (let c = 0; c <= usedBounds.maxCol; c += 1) {
        delete nextCells[formatCellRef(r, c)];
      }
    }
    keptRows.forEach((rowObj, idx) => {
      for (const [cStr, val] of Object.entries(rowObj)) {
        nextCells[formatCellRef(idx + 1, Number(cStr))] = val;
      }
    });
    pushChange({ ...value, cells: nextCells });
    toast.success(`Removed ${removed} duplicate row${removed === 1 ? "" : "s"}.`);
  }

  function handleInsertPivotTable() {
    if (readOnly || !usedBounds) {
      toast.error("Enter a table with headers in Row 1 first.");
      return;
    }
    const destCoord =
      parseCellRef(pivotDest) ?? { row: 0, col: Math.min(displayCols - 2, usedBounds.maxCol + 2) };

    const groups = new Map<string, number[]>();
    for (let r = 1; r <= usedBounds.maxRow; r += 1) {
      const keyRaw = evaluated[formatCellRef(r, pivotRowCol)] ?? value.cells[formatCellRef(r, pivotRowCol)] ?? "";
      const key = String(keyRaw).trim();
      if (!key) continue;
      const valRaw = evaluated[formatCellRef(r, pivotValCol)] ?? value.cells[formatCellRef(r, pivotValCol)] ?? "";
      const num = typeof valRaw === "number" ? valRaw : Number(String(valRaw).trim());
      const list = groups.get(key) ?? [];
      if (pivotAgg === "COUNT") {
        list.push(1);
      } else if (String(valRaw).trim() !== "" && Number.isFinite(num)) {
        list.push(num);
      }
      groups.set(key, list);
    }

    if (groups.size === 0) {
      toast.error("No matching rows found in the selected columns.");
      return;
    }

    const rowHeaderLabel = value.cells[formatCellRef(0, pivotRowCol)]?.trim() || "Row Labels";
    const valHeaderLabel = value.cells[formatCellRef(0, pivotValCol)]?.trim() || "Value";
    const aggHeader = `${pivotAgg} of ${valHeaderLabel}`;

    const nextCells = { ...value.cells };
    const nextStyles: Record<string, CellStyle> = { ...(value.styles ?? {}) };

    const h1 = formatCellRef(destCoord.row, destCoord.col);
    const h2 = formatCellRef(destCoord.row, destCoord.col + 1);
    nextCells[h1] = rowHeaderLabel;
    nextCells[h2] = aggHeader;
    nextStyles[h1] = { bold: true, bg: "#e8f5e9", border: true };
    nextStyles[h2] = { bold: true, align: "right", bg: "#e8f5e9", border: true };

    const entries = [...groups.entries()];
    entries.forEach(([label, nums], idx) => {
      const r = destCoord.row + 1 + idx;
      const c1 = formatCellRef(r, destCoord.col);
      const c2 = formatCellRef(r, destCoord.col + 1);
      let aggVal = 0;
      if (pivotAgg === "SUM" || pivotAgg === "COUNT") {
        aggVal = nums.reduce((a, b) => a + b, 0);
      } else if (pivotAgg === "AVERAGE") {
        aggVal = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      } else if (pivotAgg === "MIN") {
        aggVal = nums.length > 0 ? Math.min(...nums) : 0;
      } else if (pivotAgg === "MAX") {
        aggVal = nums.length > 0 ? Math.max(...nums) : 0;
      }
      nextCells[c1] = label;
      nextCells[c2] = String(Number(aggVal.toFixed(4)));
      nextStyles[c1] = { border: true };
      nextStyles[c2] = { align: "right", border: true };
    });

    const totalRow = destCoord.row + 1 + entries.length;
    const t1 = formatCellRef(totalRow, destCoord.col);
    const t2 = formatCellRef(totalRow, destCoord.col + 1);
    const rangeStart = formatCellRef(destCoord.row + 1, destCoord.col + 1);
    const rangeEnd = formatCellRef(destCoord.row + entries.length, destCoord.col + 1);
    nextCells[t1] = "Grand Total";
    nextCells[t2] =
      pivotAgg === "AVERAGE"
        ? `=AVERAGE(${rangeStart}:${rangeEnd})`
        : pivotAgg === "MIN"
          ? `=MIN(${rangeStart}:${rangeEnd})`
          : pivotAgg === "MAX"
            ? `=MAX(${rangeStart}:${rangeEnd})`
            : `=SUM(${rangeStart}:${rangeEnd})`;
    nextStyles[t1] = { bold: true, bg: "#f1f5f9", border: true };
    nextStyles[t2] = { bold: true, align: "right", bg: "#f1f5f9", border: true };

    pushChange({
      ...value,
      rows: Math.max(value.rows, displayRows, totalRow + 2),
      cols: Math.max(value.cols, displayCols, destCoord.col + 3),
      cells: nextCells,
      styles: nextStyles,
    });
    setSelected(h1);
    setShowPivotModal(false);
    toast.success(`Pivot Table created at ${h1}.`);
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

  const currentFontSize = selectedStyle?.fontSize ?? 11;

  return (
    <div className="overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 shadow-sm">
      {!readOnly ? (
        <div className="border-b border-slate-200 bg-[#f8fafc]">
          {/* Univer-style left-aligned ribbon tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 pt-1">
            <div className="flex items-center gap-1">
              {(
                [
                  ["start", "Start"],
                  ["insert", "Insert"],
                  ["formulas", "Formulas"],
                  ["data", "Data"],
                  ["view", "View"],
                ] as [RibbonTab, string][]
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`border-b-2 px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === tabId
                      ? "border-[#1a73e8] text-[#1a73e8]"
                      : "border-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 pb-1">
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

          {/* Active ribbon tab toolbar */}
          <div className="flex flex-wrap items-center gap-1 px-2.5 py-1.5">
            {activeTab === "start" ? (
              <>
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
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-slate-700 hover:bg-slate-200/70"
                  title="Copy cell"
                  onClick={() => setClipboard({ raw: selectedRaw, style: selectedStyle })}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-slate-700 hover:bg-slate-200/70"
                  title="Paste cell"
                  disabled={!clipboard}
                  onClick={() => {
                    if (!clipboard) return;
                    const nextCells = { ...value.cells, [selected]: clipboard.raw };
                    const nextStyles = clipboard.style
                      ? { ...(value.styles ?? {}), [selected]: clipboard.style }
                      : value.styles;
                    pushChange({ ...value, cells: nextCells, styles: nextStyles });
                  }}
                >
                  <Clipboard className="h-3.5 w-3.5" />
                </Button>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <select
                  aria-label="Font family"
                  value={selectedStyle?.fontFamily ?? "Arial"}
                  onChange={(e) => updateCellStyle({ fontFamily: e.target.value })}
                  className="h-7 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-700"
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Font size"
                  value={currentFontSize}
                  onChange={(e) => updateCellStyle({ fontSize: Number(e.target.value) })}
                  className="h-7 w-14 rounded border border-slate-300 bg-white px-1 text-xs text-slate-700"
                >
                  {FONT_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.bold ? "bg-blue-100 text-blue-800" : "text-slate-700"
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
                    selectedStyle?.italic ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Italic"
                  onClick={() => updateCellStyle({ italic: !selectedStyle?.italic })}
                >
                  <Italic className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.underline ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Underline"
                  onClick={() => updateCellStyle({ underline: !selectedStyle?.underline })}
                >
                  <Underline className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.strike ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Strikethrough"
                  onClick={() => updateCellStyle({ strike: !selectedStyle?.strike })}
                >
                  <Strikethrough className="h-3.5 w-3.5" />
                </Button>
                <label
                  className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded px-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/70"
                  title="Text color"
                >
                  <span>A</span>
                  <input
                    type="color"
                    value={selectedStyle?.color ?? "#0f172a"}
                    onChange={(e) => updateCellStyle({ color: e.target.value })}
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
                <label
                  className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded px-1.5 text-slate-700 hover:bg-slate-200/70"
                  title="Fill color"
                >
                  <PaintBucket className="h-3.5 w-3.5" />
                  <input
                    type="color"
                    value={selectedStyle?.bg ?? "#ffffff"}
                    onChange={(e) => updateCellStyle({ bg: e.target.value })}
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.border ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Cell border"
                  onClick={() => updateCellStyle({ border: !selectedStyle?.border })}
                >
                  <Grid3x3 className="h-3.5 w-3.5" />
                </Button>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.align === "left" ? "bg-blue-100 text-blue-800" : "text-slate-700"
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
                    selectedStyle?.align === "center" ? "bg-blue-100 text-blue-800" : "text-slate-700"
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
                    selectedStyle?.align === "right" ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Align right"
                  onClick={() => updateCellStyle({ align: "right" })}
                >
                  <AlignRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.wrap ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Wrap text"
                  onClick={() => updateCellStyle({ wrap: !selectedStyle?.wrap })}
                >
                  <WrapText className="h-3.5 w-3.5" />
                </Button>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <select
                  aria-label="Number format"
                  value={selectedStyle?.format ?? "general"}
                  onChange={(e) =>
                    updateCellStyle({ format: e.target.value as CellStyle["format"] })
                  }
                  className="h-7 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-700"
                >
                  <option value="general">General</option>
                  <option value="number">Number (.00)</option>
                  <option value="currency">Currency ($)</option>
                  <option value="percent">Percent (%)</option>
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={`h-7 w-7 hover:bg-slate-200/70 ${
                    selectedStyle?.format === "currency" ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Currency ($)"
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
                    selectedStyle?.format === "percent" ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  title="Percent (%)"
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
                      pushChange({
                        ...value,
                        rows: Math.min(MAX_SHEET_ROWS, displayRows + 10),
                        cols: displayCols,
                      })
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
                      pushChange({
                        ...value,
                        rows: displayRows,
                        cols: Math.min(MAX_SHEET_COLS, displayCols + 4),
                      })
                    }
                  >
                    <Plus className="h-3 w-3" />
                    Cols
                  </Button>
                ) : null}
              </>
            ) : activeTab === "insert" ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => shiftRow(selectedCoord.row, 1)}
                >
                  <Rows3 className="h-3.5 w-3.5" />
                  Insert row above
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => shiftCol(selectedCoord.col, 1)}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Insert col left
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => shiftRow(selectedCoord.row, -1)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete row
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => shiftCol(selectedCoord.col, -1)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete col
                </Button>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                  onClick={() => {
                    if (!pivotDest && usedBounds) {
                      setPivotDest(formatCellRef(0, Math.min(displayCols - 2, usedBounds.maxCol + 2)));
                    }
                    setShowPivotModal(true);
                  }}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Pivot Table
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => commitCell(selected, "")}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear cell
                </Button>
              </>
            ) : activeTab === "formulas" ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                  onClick={() => startEditing(selected, "=SUM()")}
                >
                  <Sigma className="h-3.5 w-3.5" />
                  AutoSum
                </Button>
                <div className="mx-0.5 h-4 w-px bg-slate-300" />
                {Object.entries(FORMULA_CATEGORIES).map(([category, fns]) => (
                  <select
                    key={category}
                    aria-label={category}
                    value=""
                    onChange={(e) => {
                      const syntax = e.target.value;
                      if (syntax) startEditing(selected, syntax);
                    }}
                    className="h-7 rounded border border-slate-300 bg-white px-2 text-xs text-slate-700"
                  >
                    <option value="">{category} ▾</option>
                    {fns.map((f) => (
                      <option key={f.name} value={f.syntax}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
            ) : activeTab === "data" ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => handleSortColumn(true)}
                >
                  <ArrowDownAZ className="h-3.5 w-3.5" />
                  Sort A–Z
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={() => handleSortColumn(false)}
                >
                  <ArrowUpZA className="h-3.5 w-3.5" />
                  Sort Z–A
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-slate-700 hover:bg-slate-200/70"
                  onClick={handleRemoveDuplicates}
                >
                  <FilterX className="h-3.5 w-3.5" />
                  Remove Duplicates
                </Button>
                <div className="mx-1 h-4 w-px bg-slate-300" />
                <Button
                  type="button"
                  variant={showPivotModal ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 gap-1.5 px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                  onClick={() => {
                    if (!pivotDest && usedBounds) {
                      setPivotDest(formatCellRef(0, Math.min(displayCols - 2, usedBounds.maxCol + 2)));
                    }
                    setShowPivotModal((v) => !v);
                  }}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Pivot Table
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-7 gap-1.5 px-2 text-xs ${
                    freezeTopRow ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  onClick={() => setFreezeTopRow((v) => !v)}
                >
                  <Snowflake className="h-3.5 w-3.5" />
                  Freeze Row 1
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-7 gap-1.5 px-2 text-xs ${
                    freezeFirstCol ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  onClick={() => setFreezeFirstCol((v) => !v)}
                >
                  <Snowflake className="h-3.5 w-3.5" />
                  Freeze Col A
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-7 gap-1.5 px-2 text-xs ${
                    showGridlines ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  onClick={() => setShowGridlines((v) => !v)}
                >
                  <Grid3x3 className="h-3.5 w-3.5" />
                  Gridlines
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-7 gap-1.5 px-2 text-xs ${
                    showFormulaBar ? "bg-blue-100 text-blue-800" : "text-slate-700"
                  }`}
                  onClick={() => setShowFormulaBar((v) => !v)}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Formula Bar
                </Button>
              </>
            )}
          </div>

          {/* Inline Pivot Table Builder */}
          {showPivotModal ? (
            <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 bg-emerald-50/50 px-3 py-2.5 text-xs">
              <div>
                <p className="mb-1 font-semibold text-emerald-900">Create Pivot Table</p>
                <p className="text-[11px] text-slate-600">
                  Summarizes data with headers in Row 1 into a live Pivot Table.
                </p>
              </div>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-700">Rows</span>
                <select
                  value={pivotRowCol}
                  onChange={(e) => setPivotRowCol(Number(e.target.value))}
                  className="h-7 rounded border border-slate-300 bg-white px-2 text-xs"
                >
                  {pivotHeaders.map((h) => (
                    <option key={h.col} value={h.col}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-700">Values</span>
                <select
                  value={pivotValCol}
                  onChange={(e) => setPivotValCol(Number(e.target.value))}
                  className="h-7 rounded border border-slate-300 bg-white px-2 text-xs"
                >
                  {pivotHeaders.map((h) => (
                    <option key={h.col} value={h.col}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-700">Summarize by</span>
                <select
                  value={pivotAgg}
                  onChange={(e) => setPivotAgg(e.target.value as PivotAgg)}
                  className="h-7 rounded border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="SUM">SUM</option>
                  <option value="AVERAGE">AVERAGE</option>
                  <option value="COUNT">COUNT</option>
                  <option value="MIN">MIN</option>
                  <option value="MAX">MAX</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-700">Destination cell</span>
                <input
                  value={pivotDest}
                  onChange={(e) => setPivotDest(e.target.value.toUpperCase())}
                  placeholder="e.g. F1"
                  className="h-7 w-20 rounded border border-slate-300 bg-white px-2 font-mono text-xs uppercase"
                />
              </label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 bg-[#217346] px-3 text-xs text-white hover:bg-[#1a5c38]"
                  onClick={handleInsertPivotTable}
                >
                  Insert Pivot Table
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setShowPivotModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Formula Bar */}
      {showFormulaBar ? (
        <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-1">
          <span className="inline-flex h-6 min-w-12 items-center justify-center rounded border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800 tabular-nums">
            {selected}
          </span>
          {!readOnly ? (
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => finishEditing(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                title="Cancel (Esc)"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => finishEditing(true)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-emerald-700"
                title="Confirm (Enter)"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          <span className="px-1 font-serif text-xs font-semibold italic text-emerald-700">fx</span>
          <Input
            value={editing === selected ? draft : selectedRaw}
            readOnly={readOnly}
            placeholder={readOnly ? "" : "Type value or =FORMULA (e.g. =SUM(A1:A5))"}
            className="h-6 flex-1 border-0 bg-transparent px-1 font-mono text-xs text-slate-900 shadow-none placeholder:text-slate-400 focus-visible:ring-0"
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
      ) : null}

      {/* Univer-style Spreadsheet Grid */}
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
          fillHeight
            ? "h-[calc(100vh-11rem)] min-h-[520px]"
            : fullScreen
              ? "h-[calc(100vh-20rem)] min-h-[480px]"
              : "max-h-96"
        }`}
      >
        <table
          className="w-full border-collapse"
          style={{ fontSize: zoom === 75 ? "11px" : zoom === 125 ? "14px" : "12px" }}
        >
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 w-11 border-b border-r border-slate-300 bg-slate-100 px-2 py-1 text-center font-medium text-slate-500" />
              {Array.from({ length: displayCols }, (_, c) => {
                const isColActive = c === selectedCoord.col;
                return (
                  <th
                    key={c}
                    className={`min-w-24 border-b border-r border-slate-300 px-2 py-1 text-center font-semibold last:border-r-0 ${
                      isColActive
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-slate-100 text-slate-600"
                    } ${freezeFirstCol && c === 0 ? "sticky left-11 z-20" : ""}`}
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
              const isFrozenRow = freezeTopRow && r === 0;
              return (
                <tr key={r} className={isFrozenRow ? "sticky top-[25px] z-10 shadow-xs" : ""}>
                  <td
                    className={`sticky left-0 z-10 border-b border-r border-slate-300 px-2 py-1 text-center font-medium tabular-nums ${
                      isRowActive
                        ? "bg-emerald-100 font-semibold text-emerald-900"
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
                        style={{
                          ...(cellStyle?.bg ? { backgroundColor: cellStyle.bg } : {}),
                          ...(cellStyle?.border ? { border: "1px solid #64748b" } : {}),
                        }}
                        className={`p-0 ${
                          freezeFirstCol && c === 0 ? "sticky left-11 z-10 bg-white" : ""
                        } ${
                          showGridlines && !cellStyle?.border
                            ? "border-b border-r border-slate-200 last:border-r-0"
                            : ""
                        } ${
                          isSelected
                            ? "ring-2 ring-inset ring-[#217346]"
                            : !cellStyle?.bg
                              ? "bg-white hover:bg-slate-50"
                              : ""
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
                            style={{
                              fontFamily: cellStyle?.fontFamily ?? undefined,
                              fontSize: cellStyle?.fontSize ? `${cellStyle.fontSize}px` : undefined,
                              color: isError ? undefined : (cellStyle?.color ?? undefined),
                            }}
                            className={`h-7 px-2 leading-7 ${
                              cellStyle?.wrap ? "whitespace-normal leading-tight py-1 h-auto min-h-7" : "truncate"
                            } ${alignClass} ${
                              cellStyle?.bold ? "font-semibold" : ""
                            } ${cellStyle?.italic ? "italic" : ""} ${
                              cellStyle?.underline ? "underline" : ""
                            } ${cellStyle?.strike ? "line-through" : ""} ${
                              isError ? "font-medium text-red-600" : "text-slate-900"
                            } ${typeof evalVal === "number" ? "tabular-nums" : ""}`}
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

      {/* Bottom Sheet & Zoom Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-[#f8fafc] px-3 py-1 text-[11px] text-slate-600">
        <div className="flex items-center gap-2">
          <span className="rounded-t border border-b-0 border-slate-300 bg-white px-2.5 py-0.5 font-semibold text-[#217346]">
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
          <div className="flex items-center gap-1 border-l border-slate-300 pl-2">
            {([75, 100, 125] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  zoom === z ? "bg-emerald-100 font-semibold text-emerald-900" : "hover:bg-slate-200"
                }`}
              >
                {z}%
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
