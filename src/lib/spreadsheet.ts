import * as XLSX from "xlsx";

export type SpreadsheetData = {
  rows: number;
  cols: number;
  /** Sparse map of upper-case cell ref (e.g. "A1") -> raw input (value or "=FORMULA") */
  cells: Record<string, string>;
};

export type SpreadsheetExpectedCell = {
  cell: string;
  expected: string;
};

export type SpreadsheetConfig = {
  starter: SpreadsheetData;
  expectedCells?: SpreadsheetExpectedCell[];
};

export const DEFAULT_SHEET_ROWS = 10;
export const DEFAULT_SHEET_COLS = 6;
export const MAX_SHEET_ROWS = 40;
export const MAX_SHEET_COLS = 20;

export function emptySpreadsheetData(
  rows = DEFAULT_SHEET_ROWS,
  cols = DEFAULT_SHEET_COLS
): SpreadsheetData {
  return { rows, cols, cells: {} };
}

export function colIndexToLetter(col: number): string {
  let n = col + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function colLetterToIndex(letters: string): number {
  const upper = letters.toUpperCase();
  let col = 0;
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d{1,4})$/.exec(ref.trim());
  if (!match) return null;
  const col = colLetterToIndex(match[1]);
  const row = Number(match[2]) - 1;
  if (col < 0 || row < 0) return null;
  return { row, col };
}

export function normalizeCellRef(ref: string): string | null {
  const parsed = parseCellRef(ref);
  if (!parsed) return null;
  return `${colIndexToLetter(parsed.col)}${parsed.row + 1}`;
}

export function formatCellRef(row: number, col: number): string {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function expandRange(startRef: string, endRef: string): string[] {
  const start = parseCellRef(startRef);
  const end = parseCellRef(endRef);
  if (!start || !end) return [];
  const rMin = Math.min(start.row, end.row);
  const rMax = Math.max(start.row, end.row);
  const cMin = Math.min(start.col, end.col);
  const cMax = Math.max(start.col, end.col);
  const refs: string[] = [];
  for (let r = rMin; r <= rMax; r += 1) {
    for (let c = cMin; c <= cMax; c += 1) {
      refs.push(formatCellRef(r, c));
    }
  }
  return refs;
}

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

export function parseSpreadsheetConfig(raw: string | null | undefined): SpreadsheetConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SpreadsheetConfig>;
    if (!parsed || typeof parsed !== "object" || !parsed.starter) return null;
    const rows = Math.min(MAX_SHEET_ROWS, Math.max(1, Number(parsed.starter.rows) || DEFAULT_SHEET_ROWS));
    const cols = Math.min(MAX_SHEET_COLS, Math.max(1, Number(parsed.starter.cols) || DEFAULT_SHEET_COLS));
    const cells =
      parsed.starter.cells && typeof parsed.starter.cells === "object"
        ? (parsed.starter.cells as Record<string, string>)
        : {};
    const expectedCells = Array.isArray(parsed.expectedCells)
      ? parsed.expectedCells
          .map((item) => ({
            cell: normalizeCellRef(String(item?.cell ?? "")) ?? "",
            expected: String(item?.expected ?? "").trim(),
          }))
          .filter((item) => item.cell !== "" && item.expected !== "")
      : undefined;
    return {
      starter: { rows, cols, cells },
      ...(expectedCells && expectedCells.length > 0 ? { expectedCells } : {}),
    };
  } catch {
    return null;
  }
}

export function parseSpreadsheetAnswer(
  raw: string | null | undefined,
  fallback: SpreadsheetData
): SpreadsheetData {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<SpreadsheetData>;
    if (!parsed || typeof parsed !== "object") return fallback;
    const cells =
      parsed.cells && typeof parsed.cells === "object"
        ? (parsed.cells as Record<string, string>)
        : fallback.cells;
    return {
      rows: Math.min(MAX_SHEET_ROWS, Math.max(fallback.rows, Number(parsed.rows) || fallback.rows)),
      cols: Math.min(MAX_SHEET_COLS, Math.max(fallback.cols, Number(parsed.cols) || fallback.cols)),
      cells,
    };
  } catch {
    return fallback;
  }
}

type CellVal = string | number | boolean;

const EXCEL_ERRORS = new Set(["#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#REF!", "#NUM!", "#ERROR!"]);

function isErrorVal(val: CellVal): boolean {
  return typeof val === "string" && EXCEL_ERRORS.has(val);
}

function toNum(val: CellVal): number | null {
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val ? 1 : 0;
  const trimmed = val.trim();
  if (trimmed === "") return 0;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function toBool(val: CellVal): boolean | null {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  const upper = val.trim().toUpperCase();
  if (upper === "TRUE") return true;
  if (upper === "FALSE") return false;
  return null;
}

function toStr(val: CellVal): string {
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  return String(val);
}

type Token =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "bool"; value: boolean }
  | { type: "ident"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" }
  | { type: "colon" };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"') {
      let str = "";
      i += 1;
      while (i < expr.length) {
        if (expr[i] === '"' && expr[i + 1] === '"') {
          str += '"';
          i += 2;
        } else if (expr[i] === '"') {
          i += 1;
          break;
        } else {
          str += expr[i];
          i += 1;
        }
      }
      tokens.push({ type: "str", value: str });
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(expr[i + 1] ?? ""))) {
      let numStr = "";
      while (i < expr.length && /[\d.]/.test(expr[i])) {
        numStr += expr[i];
        i += 1;
      }
      tokens.push({ type: "num", value: Number(numStr) });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>" || two === "!=") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/^=<>&".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "colon" });
      i += 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let ident = "";
      while (i < expr.length && /[A-Za-z0-9_$]/.test(expr[i])) {
        ident += expr[i];
        i += 1;
      }
      const upper = ident.toUpperCase();
      if (upper === "TRUE") tokens.push({ type: "bool", value: true });
      else if (upper === "FALSE") tokens.push({ type: "bool", value: false });
      else tokens.push({ type: "ident", value: ident });
      continue;
    }
    i += 1;
  }
  return tokens;
}

type EvalArg = { kind: "scalar"; value: CellVal } | { kind: "range"; refs: string[] };

export function evaluateSheet(data: SpreadsheetData): Record<string, string | number | boolean> {
  const cache = new Map<string, CellVal>();
  const visiting = new Set<string>();

  function getCell(ref: string): CellVal {
    const norm = normalizeCellRef(ref);
    if (!norm) return "#REF!";
    if (cache.has(norm)) return cache.get(norm)!;
    if (visiting.has(norm)) return "#REF!";

    const raw = data.cells[norm] ?? "";
    if (!raw.startsWith("=")) {
      if (raw.trim() === "") {
        cache.set(norm, "");
        return "";
      }
      const upper = raw.trim().toUpperCase();
      if (upper === "TRUE") {
        cache.set(norm, true);
        return true;
      }
      if (upper === "FALSE") {
        cache.set(norm, false);
        return false;
      }
      const n = Number(raw);
      const val: CellVal = raw.trim() !== "" && Number.isFinite(n) ? n : raw;
      cache.set(norm, val);
      return val;
    }

    visiting.add(norm);
    const val = evalFormula(raw.slice(1));
    visiting.delete(norm);
    cache.set(norm, val);
    return val;
  }

  function flattenArgs(args: EvalArg[]): CellVal[] {
    const out: CellVal[] = [];
    for (const arg of args) {
      if (arg.kind === "scalar") out.push(arg.value);
      else for (const ref of arg.refs) out.push(getCell(ref));
    }
    return out;
  }

  function matchesCriteria(val: CellVal, criteriaRaw: CellVal): boolean {
    const crit = toStr(criteriaRaw).trim();
    const match = /^(<=|>=|<>|!=|=|<|>)(.*)$/.exec(crit);
    const op = match ? match[1] : "=";
    const rhsRaw = match ? match[2].trim() : crit;

    if (op === "=" && (rhsRaw.includes("*") || rhsRaw.includes("?"))) {
      const escaped = rhsRaw
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".");
      return new RegExp(`^${escaped}$`, "i").test(toStr(val));
    }

    const numL = typeof val === "number" ? val : val !== "" && Number.isFinite(Number(val)) ? Number(val) : null;
    const numR = rhsRaw !== "" && Number.isFinite(Number(rhsRaw)) ? Number(rhsRaw) : null;
    if (numL !== null && numR !== null) {
      if (op === "=") return numL === numR;
      if (op === "<>" || op === "!=") return numL !== numR;
      if (op === "<") return numL < numR;
      if (op === "<=") return numL <= numR;
      if (op === ">") return numL > numR;
      if (op === ">=") return numL >= numR;
    }
    const strL = toStr(val).toLowerCase();
    const strR = rhsRaw.toLowerCase();
    if (op === "=") return strL === strR;
    if (op === "<>" || op === "!=") return strL !== strR;
    if (op === "<") return strL < strR;
    if (op === "<=") return strL <= strR;
    if (op === ">") return strL > strR;
    if (op === ">=") return strL >= strR;
    return false;
  }

  function callFunction(name: string, args: EvalArg[]): CellVal {
    const fn = name.toUpperCase();
    const scalar = (idx: number): CellVal => {
      const arg = args[idx];
      if (!arg) return "";
      if (arg.kind === "scalar") return arg.value;
      return arg.refs[0] ? getCell(arg.refs[0]) : "";
    };

    if (fn === "IFERROR") {
      const val = scalar(0);
      return isErrorVal(val) ? scalar(1) : val;
    }

    if (fn === "IF") {
      const cond = toBool(scalar(0));
      const truthy = cond !== null ? cond : (toNum(scalar(0)) ?? 0) !== 0;
      return truthy ? (args[1] ? scalar(1) : true) : args[2] ? scalar(2) : false;
    }

    if (fn === "SUM") {
      let total = 0;
      for (const v of flattenArgs(args)) {
        if (isErrorVal(v)) return v;
        if (typeof v === "number") total += v;
      }
      return total;
    }

    if (fn === "AVERAGE") {
      let total = 0;
      let count = 0;
      for (const v of flattenArgs(args)) {
        if (isErrorVal(v)) return v;
        if (typeof v === "number") {
          total += v;
          count += 1;
        }
      }
      return count === 0 ? "#DIV/0!" : total / count;
    }

    if (fn === "COUNT") {
      let count = 0;
      for (const v of flattenArgs(args)) {
        if (typeof v === "number") count += 1;
      }
      return count;
    }

    if (fn === "COUNTA") {
      let count = 0;
      for (const v of flattenArgs(args)) {
        if (toStr(v).trim() !== "") count += 1;
      }
      return count;
    }

    if (fn === "MIN" || fn === "MAX") {
      const nums = flattenArgs(args).filter((v): v is number => typeof v === "number");
      if (nums.length === 0) return 0;
      return fn === "MIN" ? Math.min(...nums) : Math.max(...nums);
    }

    if (fn === "AND" || fn === "OR") {
      const vals = flattenArgs(args).filter((v) => v !== "");
      if (vals.length === 0) return "#VALUE!";
      const bools = vals.map((v) => {
        const b = toBool(v);
        if (b !== null) return b;
        return typeof v === "number" ? v !== 0 : null;
      });
      if (bools.some((b) => b === null)) return "#VALUE!";
      return fn === "AND" ? bools.every(Boolean) : bools.some(Boolean);
    }

    if (fn === "NOT") {
      const b = toBool(scalar(0));
      if (b !== null) return !b;
      const n = toNum(scalar(0));
      return n === null ? "#VALUE!" : n === 0;
    }

    if (fn === "COUNTIF") {
      const range = args[0]?.kind === "range" ? args[0].refs : [];
      const criteria = scalar(1);
      let count = 0;
      for (const ref of range) {
        if (matchesCriteria(getCell(ref), criteria)) count += 1;
      }
      return count;
    }

    if (fn === "SUMIF") {
      const range = args[0]?.kind === "range" ? args[0].refs : [];
      const criteria = scalar(1);
      const sumRange = args[2]?.kind === "range" ? args[2].refs : range;
      let total = 0;
      for (let i = 0; i < range.length; i += 1) {
        if (matchesCriteria(getCell(range[i]), criteria)) {
          const v = sumRange[i] ? getCell(sumRange[i]) : 0;
          if (typeof v === "number") total += v;
        }
      }
      return total;
    }

    if (fn === "SUMIFS") {
      const sumRange = args[0]?.kind === "range" ? args[0].refs : [];
      let total = 0;
      for (let i = 0; i < sumRange.length; i += 1) {
        let ok = true;
        for (let p = 1; p + 1 < args.length; p += 2) {
          const critRange = args[p]?.kind === "range" ? args[p].refs : [];
          const crit = scalar(p + 1);
          if (!critRange[i] || !matchesCriteria(getCell(critRange[i]), crit)) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const v = getCell(sumRange[i]);
          if (typeof v === "number") total += v;
        }
      }
      return total;
    }

    if (fn === "VLOOKUP") {
      const lookup = toStr(scalar(0)).toLowerCase();
      const rangeArg = args[1];
      const colIdx = toNum(scalar(2));
      if (!rangeArg || rangeArg.kind !== "range" || colIdx === null || colIdx < 1) return "#VALUE!";
      const refs = rangeArg.refs;
      if (refs.length === 0) return "#N/A";
      const first = parseCellRef(refs[0]);
      const last = parseCellRef(refs[refs.length - 1]);
      if (!first || !last) return "#REF!";
      const width = last.col - first.col + 1;
      if (colIdx > width) return "#REF!";
      for (let r = first.row; r <= last.row; r += 1) {
        const keyVal = getCell(formatCellRef(r, first.col));
        if (toStr(keyVal).toLowerCase() === lookup) {
          return getCell(formatCellRef(r, first.col + colIdx - 1));
        }
      }
      return "#N/A";
    }

    if (fn === "XLOOKUP") {
      const lookup = toStr(scalar(0)).toLowerCase();
      const lookupRange = args[1]?.kind === "range" ? args[1].refs : [];
      const returnRange = args[2]?.kind === "range" ? args[2].refs : [];
      const notFound = args[3] ? scalar(3) : "#N/A";
      for (let i = 0; i < lookupRange.length; i += 1) {
        if (toStr(getCell(lookupRange[i])).toLowerCase() === lookup) {
          return returnRange[i] ? getCell(returnRange[i]) : "#REF!";
        }
      }
      return notFound;
    }

    if (fn === "MATCH") {
      const lookup = toStr(scalar(0)).toLowerCase();
      const range = args[0 + 1]?.kind === "range" ? args[1].refs : [];
      for (let i = 0; i < range.length; i += 1) {
        if (toStr(getCell(range[i])).toLowerCase() === lookup) return i + 1;
      }
      return "#N/A";
    }

    if (fn === "INDEX") {
      const rangeArg = args[0];
      const rowNum = toNum(scalar(1)) ?? 1;
      const colNum = args[2] ? toNum(scalar(2)) ?? 1 : 1;
      if (!rangeArg || rangeArg.kind !== "range" || rangeArg.refs.length === 0) return "#REF!";
      const first = parseCellRef(rangeArg.refs[0]);
      const last = parseCellRef(rangeArg.refs[rangeArg.refs.length - 1]);
      if (!first || !last) return "#REF!";
      const r = first.row + rowNum - 1;
      const c = first.col + colNum - 1;
      if (r < first.row || r > last.row || c < first.col || c > last.col) return "#REF!";
      return getCell(formatCellRef(r, c));
    }

    if (fn === "LEFT") {
      const s = toStr(scalar(0));
      const n = args[1] ? toNum(scalar(1)) ?? 1 : 1;
      return s.slice(0, Math.max(0, n));
    }
    if (fn === "RIGHT") {
      const s = toStr(scalar(0));
      const n = args[1] ? toNum(scalar(1)) ?? 1 : 1;
      return n <= 0 ? "" : s.slice(-n);
    }
    if (fn === "MID") {
      const s = toStr(scalar(0));
      const start = (toNum(scalar(1)) ?? 1) - 1;
      const len = toNum(scalar(2)) ?? 0;
      return s.slice(Math.max(0, start), Math.max(0, start) + Math.max(0, len));
    }
    if (fn === "LEN") return toStr(scalar(0)).length;
    if (fn === "TRIM") return toStr(scalar(0)).replace(/\s+/g, " ").trim();
    if (fn === "UPPER") return toStr(scalar(0)).toUpperCase();
    if (fn === "LOWER") return toStr(scalar(0)).toLowerCase();
    if (fn === "CONCAT" || fn === "CONCATENATE") {
      return flattenArgs(args).map(toStr).join("");
    }
    if (fn === "ABS") {
      const n = toNum(scalar(0));
      return n === null ? "#VALUE!" : Math.abs(n);
    }
    if (fn === "ROUND") {
      const n = toNum(scalar(0));
      const digits = toNum(scalar(1)) ?? 0;
      if (n === null) return "#VALUE!";
      const factor = 10 ** digits;
      return Math.round(n * factor) / factor;
    }
    if (fn === "TODAY") {
      const now = new Date();
      return now.toISOString().slice(0, 10);
    }
    if (fn === "NOW") {
      return new Date().toISOString().slice(0, 16).replace("T", " ");
    }

    return "#NAME?";
  }

  function evalFormula(expr: string): CellVal {
    const tokens = tokenize(expr);
    if (tokens.length === 0) return "";
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseComparison(): CellVal {
      let left = parseConcat();
      while (peek()?.type === "op" && ["=", "<>", "!=", "<", "<=", ">", ">="].includes((peek() as { type: "op"; value: string }).value)) {
        const op = (consume() as { type: "op"; value: string }).value;
        const right = parseConcat();
        if (isErrorVal(left)) return left;
        if (isErrorVal(right)) return right;
        const lNum = typeof left === "number" ? left : null;
        const rNum = typeof right === "number" ? right : null;
        if (lNum !== null && rNum !== null) {
          if (op === "=") left = lNum === rNum;
          else if (op === "<>" || op === "!=") left = lNum !== rNum;
          else if (op === "<") left = lNum < rNum;
          else if (op === "<=") left = lNum <= rNum;
          else if (op === ">") left = lNum > rNum;
          else if (op === ">=") left = lNum >= rNum;
        } else {
          const lStr = toStr(left).toLowerCase();
          const rStr = toStr(right).toLowerCase();
          if (op === "=") left = lStr === rStr;
          else if (op === "<>" || op === "!=") left = lStr !== rStr;
          else if (op === "<") left = lStr < rStr;
          else if (op === "<=") left = lStr <= rStr;
          else if (op === ">") left = lStr > rStr;
          else if (op === ">=") left = lStr >= rStr;
        }
      }
      return left;
    }

    function parseConcat(): CellVal {
      let left = parseAddSub();
      while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "&") {
        consume();
        const right = parseAddSub();
        if (isErrorVal(left)) return left;
        if (isErrorVal(right)) return right;
        left = toStr(left) + toStr(right);
      }
      return left;
    }

    function parseAddSub(): CellVal {
      let left = parseMulDiv();
      while (peek()?.type === "op" && ["+", "-"].includes((peek() as { type: "op"; value: string }).value)) {
        const op = (consume() as { type: "op"; value: string }).value;
        const right = parseMulDiv();
        if (isErrorVal(left)) return left;
        if (isErrorVal(right)) return right;
        const l = toNum(left);
        const r = toNum(right);
        if (l === null || r === null) return "#VALUE!";
        left = op === "+" ? l + r : l - r;
      }
      return left;
    }

    function parseMulDiv(): CellVal {
      let left = parsePower();
      while (peek()?.type === "op" && ["*", "/"].includes((peek() as { type: "op"; value: string }).value)) {
        const op = (consume() as { type: "op"; value: string }).value;
        const right = parsePower();
        if (isErrorVal(left)) return left;
        if (isErrorVal(right)) return right;
        const l = toNum(left);
        const r = toNum(right);
        if (l === null || r === null) return "#VALUE!";
        if (op === "/" && r === 0) return "#DIV/0!";
        left = op === "*" ? l * r : l / r;
      }
      return left;
    }

    function parsePower(): CellVal {
      let left = parseUnary();
      while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "^") {
        consume();
        const right = parseUnary();
        if (isErrorVal(left)) return left;
        if (isErrorVal(right)) return right;
        const l = toNum(left);
        const r = toNum(right);
        if (l === null || r === null) return "#VALUE!";
        left = l ** r;
      }
      return left;
    }

    function parseUnary(): CellVal {
      const t = peek();
      if (t?.type === "op" && (t.value === "-" || t.value === "+")) {
        consume();
        const val = parseUnary();
        if (isErrorVal(val)) return val;
        const n = toNum(val);
        if (n === null) return "#VALUE!";
        return t.value === "-" ? -n : n;
      }
      return parsePrimary();
    }

    function parsePrimary(): CellVal {
      const t = peek();
      if (!t) return "#ERROR!";
      if (t.type === "num" || t.type === "str" || t.type === "bool") {
        consume();
        return t.value;
      }
      if (t.type === "lparen") {
        consume();
        const val = parseComparison();
        if (peek()?.type === "rparen") consume();
        return val;
      }
      if (t.type === "ident") {
        consume();
        if (peek()?.type === "lparen") {
          consume();
          const args: EvalArg[] = [];
          while (peek() && peek()!.type !== "rparen") {
            const first = peek();
            const second = tokens[pos + 1];
            const third = tokens[pos + 2];
            if (
              first?.type === "ident" &&
              second?.type === "colon" &&
              third?.type === "ident"
            ) {
              consume();
              consume();
              consume();
              args.push({ kind: "range", refs: expandRange(first.value, third.value) });
            } else {
              args.push({ kind: "scalar", value: parseComparison() });
            }
            if (peek()?.type === "comma") consume();
            else break;
          }
          if (peek()?.type === "rparen") consume();
          return callFunction(t.value, args);
        }
        return getCell(t.value);
      }
      consume();
      return "#ERROR!";
    }

    try {
      return parseComparison();
    } catch {
      return "#ERROR!";
    }
  }

  const out: Record<string, string | number | boolean> = {};
  for (const ref of Object.keys(data.cells)) {
    const norm = normalizeCellRef(ref);
    if (norm) out[norm] = getCell(norm);
  }
  return out;
}

export function gradeSpreadsheetAnswer(
  config: SpreadsheetConfig,
  rawAnswer: string | undefined,
  points: number
): number | null {
  if (!config.expectedCells || config.expectedCells.length === 0) return null;
  if (!rawAnswer) return 0;

  const sheet = parseSpreadsheetAnswer(rawAnswer, config.starter);
  const evaluated = evaluateSheet(sheet);
  let matched = 0;

  for (const check of config.expectedCells) {
    const actual = evaluated[check.cell] ?? "";
    const actualNum = typeof actual === "number" ? actual : Number(String(actual).trim());
    const expectedNum = Number(check.expected.trim());

    if (
      String(actual).trim() !== "" &&
      check.expected.trim() !== "" &&
      Number.isFinite(actualNum) &&
      Number.isFinite(expectedNum)
    ) {
      if (Math.abs(actualNum - expectedNum) <= 1e-4) matched += 1;
    } else if (String(actual).trim().toLowerCase() === check.expected.trim().toLowerCase()) {
      matched += 1;
    }
  }

  return Math.round((matched / config.expectedCells.length) * points);
}
