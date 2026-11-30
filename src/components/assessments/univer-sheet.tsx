"use client";

import { useEffect, useRef } from "react";
import { UniverSheetsConditionalFormattingPreset } from "@univerjs/preset-sheets-conditional-formatting";
import UniverPresetSheetsConditionalFormattingEnUS from "@univerjs/preset-sheets-conditional-formatting/locales/en-US";
import { UniverSheetsCorePreset } from "@univerjs/preset-sheets-core";
import UniverPresetSheetsCoreEnUS from "@univerjs/preset-sheets-core/locales/en-US";
import { UniverSheetsDataValidationPreset } from "@univerjs/preset-sheets-data-validation";
import UniverPresetSheetsDataValidationEnUS from "@univerjs/preset-sheets-data-validation/locales/en-US";
import { UniverSheetsDrawingPreset } from "@univerjs/preset-sheets-drawing";
import UniverPresetSheetsDrawingEnUS from "@univerjs/preset-sheets-drawing/locales/en-US";
import { UniverSheetsFilterPreset } from "@univerjs/preset-sheets-filter";
import UniverPresetSheetsFilterEnUS from "@univerjs/preset-sheets-filter/locales/en-US";
import { UniverSheetsFindReplacePreset } from "@univerjs/preset-sheets-find-replace";
import UniverPresetSheetsFindReplaceEnUS from "@univerjs/preset-sheets-find-replace/locales/en-US";
import { UniverSheetsHyperLinkPreset } from "@univerjs/preset-sheets-hyper-link";
import UniverPresetSheetsHyperLinkEnUS from "@univerjs/preset-sheets-hyper-link/locales/en-US";
import { UniverSheetsSortPreset } from "@univerjs/preset-sheets-sort";
import UniverPresetSheetsSortEnUS from "@univerjs/preset-sheets-sort/locales/en-US";
import { createUniver, LocaleType, mergeLocales } from "@univerjs/presets";
import "@univerjs/preset-sheets-core/lib/index.css";
import "@univerjs/preset-sheets-conditional-formatting/lib/index.css";
import "@univerjs/preset-sheets-data-validation/lib/index.css";
import "@univerjs/preset-sheets-drawing/lib/index.css";
import "@univerjs/preset-sheets-filter/lib/index.css";
import "@univerjs/preset-sheets-find-replace/lib/index.css";
import "@univerjs/preset-sheets-hyper-link/lib/index.css";
import "@univerjs/preset-sheets-sort/lib/index.css";
import {
  formatCellRef,
  parseCellRef,
  type SpreadsheetData,
} from "@/lib/spreadsheet";

type UniverCell = {
  v?: string | number | boolean | null;
  f?: string | null;
  t?: number;
};

type UniverCellMatrix = Record<number, Record<number, UniverCell>>;

function toUniverWorkbookData(data: SpreadsheetData, fullScreen: boolean) {
  const rowCount = Math.max(fullScreen ? 100 : 20, data.rows);
  const columnCount = Math.max(fullScreen ? 26 : 12, data.cols);
  const cellData: UniverCellMatrix = {};

  for (const [ref, raw] of Object.entries(data.cells)) {
    const coord = parseCellRef(ref);
    if (!coord || raw === "") continue;
    if (!cellData[coord.row]) cellData[coord.row] = {};

    if (raw.startsWith("=")) {
      cellData[coord.row][coord.col] = { f: raw };
    } else {
      const upper = raw.trim().toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") {
        cellData[coord.row][coord.col] = { v: upper === "TRUE" ? 1 : 0, t: 3 };
      } else {
        const num = Number(raw);
        if (raw.trim() !== "" && Number.isFinite(num)) {
          cellData[coord.row][coord.col] = { v: num, t: 2 };
        } else {
          cellData[coord.row][coord.col] = { v: raw, t: 1 };
        }
      }
    }
  }

  return {
    id: "exam-workbook",
    name: "Workbook",
    sheetOrder: ["sheet1"],
    sheets: {
      sheet1: {
        id: "sheet1",
        name: "Sheet1",
        rowCount,
        columnCount,
        cellData,
      },
    },
  };
}

function fromUniverSnapshot(
  snapshot: {
    sheets?: Record<
      string,
      {
        rowCount?: number;
        columnCount?: number;
        cellData?: UniverCellMatrix;
      }
    >;
    sheetOrder?: string[];
  },
  fallbackRows: number,
  fallbackCols: number
): SpreadsheetData {
  const firstId = snapshot.sheetOrder?.[0] ?? Object.keys(snapshot.sheets ?? {})[0];
  const sheet = firstId ? snapshot.sheets?.[firstId] : undefined;
  const cells: Record<string, string> = {};

  if (sheet?.cellData) {
    for (const [rKey, rowObj] of Object.entries(sheet.cellData)) {
      const r = Number(rKey);
      if (!Number.isInteger(r) || !rowObj) continue;
      for (const [cKey, cell] of Object.entries(rowObj)) {
        const c = Number(cKey);
        if (!Number.isInteger(c) || !cell) continue;
        const ref = formatCellRef(r, c);
        if (cell.f && String(cell.f).trim() !== "") {
          const formula = String(cell.f).trim();
          cells[ref] = formula.startsWith("=") ? formula : `=${formula}`;
        } else if (cell.v !== undefined && cell.v !== null && String(cell.v) !== "") {
          if (cell.t === 3) {
            cells[ref] = cell.v === 1 || cell.v === true ? "TRUE" : "FALSE";
          } else {
            cells[ref] = String(cell.v);
          }
        }
      }
    }
  }

  return {
    rows: Math.max(fallbackRows, sheet?.rowCount ?? fallbackRows),
    cols: Math.max(fallbackCols, sheet?.columnCount ?? fallbackCols),
    cells,
  };
}

export default function UniverSheet({
  value,
  onChange,
  readOnly = false,
  fullScreen = false,
}: {
  value: SpreadsheetData;
  onChange?: (next: SpreadsheetData) => void;
  readOnly?: boolean;
  fullScreen?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const initialValueRef = useRef(value);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const container = document.createElement("div");
    container.style.position = "relative";
    container.style.width = "100%";
    container.style.height = "100%";
    host.append(container);

    const { univer, univerAPI } = createUniver({
      locale: LocaleType.EN_US,
      locales: {
        [LocaleType.EN_US]: mergeLocales(
          UniverPresetSheetsCoreEnUS,
          UniverPresetSheetsConditionalFormattingEnUS,
          UniverPresetSheetsDataValidationEnUS,
          UniverPresetSheetsDrawingEnUS,
          UniverPresetSheetsFilterEnUS,
          UniverPresetSheetsFindReplaceEnUS,
          UniverPresetSheetsHyperLinkEnUS,
          UniverPresetSheetsSortEnUS
        ),
      },
      presets: [
        UniverSheetsCorePreset({
          container,
          header: !readOnly,
          toolbar: !readOnly,
          ribbonType: "grid",
          formulaBar: true,
          footer: { sheetBar: true, statisticBar: true, zoomSlider: true },
        }),
        UniverSheetsDrawingPreset(),
        UniverSheetsFilterPreset(),
        UniverSheetsSortPreset(),
        UniverSheetsConditionalFormattingPreset(),
        UniverSheetsDataValidationPreset(),
        UniverSheetsFindReplacePreset(),
        UniverSheetsHyperLinkPreset(),
      ],
    });

    const initial = initialValueRef.current;
    const fWorkbook = univerAPI.createWorkbook(
      toUniverWorkbookData(initial, fullScreen) as Parameters<typeof univerAPI.createWorkbook>[0]
    );

    if (readOnly) {
      fWorkbook.setEditable(false);
    }

    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSync = () => {
      if (readOnly || !onChangeRef.current) return;
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        const snapshot = fWorkbook.save() as unknown as Parameters<typeof fromUniverSnapshot>[0];
        onChangeRef.current?.(fromUniverSnapshot(snapshot, initial.rows, initial.cols));
      }, 150);
    };

    const disposable = !readOnly
      ? fWorkbook.onCommandExecuted((command) => {
          if (
            command.id.includes("mutation") ||
            command.id.includes("set-range-values") ||
            command.id.includes("clear-selection")
          ) {
            scheduleSync();
          }
        })
      : null;

    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      disposable?.dispose();
      queueMicrotask(() => {
        univer.dispose();
        container.remove();
      });
    };
  }, [readOnly, fullScreen]);

  return (
    <div
      ref={hostRef}
      data-univer-host=""
      className={`w-full overflow-hidden rounded-lg border border-slate-300 bg-white ${
        fullScreen ? "h-[calc(100vh-16rem)] min-h-[540px]" : "h-[420px]"
      }`}
    />
  );
}
