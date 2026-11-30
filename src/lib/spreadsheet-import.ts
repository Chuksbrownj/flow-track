import * as XLSX from "xlsx";
import {
  DEFAULT_SHEET_COLS,
  DEFAULT_SHEET_ROWS,
  MAX_SHEET_COLS,
  MAX_SHEET_ROWS,
  emptySpreadsheetData,
  type SpreadsheetData,
} from "@/lib/spreadsheet";

export function workbookToSpreadsheetData(buffer: ArrayBuffer): SpreadsheetData {
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return emptySpreadsheetData();
  const sheet = workbook.Sheets[sheetName];
  if (!sheet || !sheet["!ref"]) return emptySpreadsheetData();

  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const rows = Math.min(MAX_SHEET_ROWS, Math.max(DEFAULT_SHEET_ROWS, range.e.r + 2));
  const cols = Math.min(MAX_SHEET_COLS, Math.max(DEFAULT_SHEET_COLS, range.e.c + 2));
  const cells: Record<string, string> = {};

  for (let r = range.s.r; r <= Math.min(range.e.r, MAX_SHEET_ROWS - 1); r += 1) {
    for (let c = range.s.c; c <= Math.min(range.e.c, MAX_SHEET_COLS - 1); c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (!cell) continue;
      if (cell.f) {
        cells[addr.toUpperCase()] = `=${cell.f}`;
      } else if (cell.v !== undefined && cell.v !== null && String(cell.v) !== "") {
        cells[addr.toUpperCase()] = String(cell.v);
      }
    }
  }

  return { rows, cols, cells };
}
