import * as XLSX from "xlsx";
import mammoth from "mammoth";
import WordExtractor from "word-extractor";
import { extractText } from "unpdf";
import {
  emptySpreadsheetData,
  parseSpreadsheetConfig,
  type SpreadsheetConfig,
} from "@/lib/spreadsheet";

export type ImportedQuestion = {
  type: "objective" | "multiple" | "written" | "spreadsheet";
  prompt: string;
  options: string[] | null;
  correctOption: number | null;
  correctOptions: number[] | null;
  points: number;
  section?: string | null;
  spreadsheetData?: SpreadsheetConfig | null;
};

export type ImportResult = {
  ok: boolean;
  questions?: ImportedQuestion[];
  errors?: string[];
  imported?: number;
};

export const MAX_QUESTIONS = 200;
const OPTION_LETTERS = ["a", "b", "c", "d", "e", "f"];

const QUESTION_NUMBER = /^\s*(?:question\s+)?q?\s*(\d{1,3})\s*[.):\-–—]\s+/i;

function stripQuestionNumber(text: string): string {
  let result = text;

  for (let i = 0; i < 4; i += 1) {
    const match = QUESTION_NUMBER.exec(result);
    if (!match) break;
    result = result.slice(match[0].length).trim();
  }
  return result;
}

export const DEFAULT_OPTION_POINTS = 1;
export const DEFAULT_WRITTEN_POINTS = 5;

const ACCEPTED_MESSAGE =
  "Please upload a .csv, .xlsx, .xls, .docx, .doc, .pdf, .md, .txt or .html file.";

function rowLabel(index: number) {
  return `Row ${index + 2}`; // +2 because row 1 is the header
}

export async function parseQuestionFile(file: File): Promise<ImportResult> {
  const name = file.name.toLowerCase();
  const isCsv = name.endsWith(".csv");
  const isExcel = name.endsWith(".xlsx") || name.endsWith(".xls");
  const isDocx = name.endsWith(".docx");
  const isDoc = name.endsWith(".doc");
  const isPdf = name.endsWith(".pdf");

  const isText = name.endsWith(".md") || name.endsWith(".txt") || name.endsWith(".markdown");

  const isHtml = name.endsWith(".html") || name.endsWith(".htm");
  if (!isCsv && !isExcel && !isDocx && !isDoc && !isPdf && !isText && !isHtml) {
    return { ok: false, errors: [ACCEPTED_MESSAGE] };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, errors: ["The file is too large (maximum 5 MB)."] };
  }

  if (isDocx) {
    return parseDocxQuestions(file);
  }
  if (isDoc) {
    return parseDocQuestions(file);
  }
  if (isPdf) {
    return parsePdfQuestions(file);
  }
  if (isText) {
    return parseTextFile(file);
  }
  if (isHtml) {
    return parseHtmlFile(file);
  }

  let workbook: XLSX.WorkBook;
  try {
    if (isCsv) {
      const text = await file.text();
      workbook = XLSX.read(text, { type: "string" });
    } else {
      workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    }
  } catch {
    return { ok: false, errors: ["Could not read the file. Make sure it is a valid CSV or Excel file."] };
  }

  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return { ok: false, errors: ["The file does not contain any sheets."] };

  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  if (raw.length === 0) return { ok: false, errors: ["The file is empty."] };
  if (raw.length > MAX_QUESTIONS) {
    return { ok: false, errors: [`A maximum of ${MAX_QUESTIONS} questions per file is allowed.`] };
  }

  const questions: ImportedQuestion[] = [];
  const errors: string[] = [];

  raw.forEach((row, index) => {
    const label = rowLabel(index);
    const str = (value: unknown) =>
      String(value ?? "")
        .trim()
        .replace(/^["']|["']$/g, "");

    const type = str(row.type).toLowerCase();

    const prompt = stripQuestionNumber(str(row.question));
    const section = str(row.section);
    const pointsRaw = str(row.points);

    const points =
      pointsRaw === ""
        ? type === "written"
          ? DEFAULT_WRITTEN_POINTS
          : DEFAULT_OPTION_POINTS
        : Number(pointsRaw);
    if (!Number.isInteger(points) || points < 1 || points > 100) {
      errors.push(`${label}: points must be a whole number between 1 and 100.`);
      return;
    }

    if (type === "written") {
      if (!prompt) {
        errors.push(`${label}: written question is missing the question text.`);
        return;
      }
      questions.push({
        type: "written",
        prompt,
        options: null,
        correctOption: null,
        correctOptions: null,
        points,
        ...(section ? { section } : {}),
      });
      return;
    }

    if (type !== "objective" && type !== "multiple" && type !== "mcq") {
      errors.push(`${label}: type must be "objective", "multiple" or "written" (got "${type || "empty"}").`);
      return;
    }

    const isMultiple = type === "multiple";
    if (!prompt) {
      errors.push(`${label}: objective question is missing the question text.`);
      return;
    }

    const options = ["optionA", "optionB", "optionC", "optionD", "optionE", "optionF"]
      .map((key) => str(row[key]))
      .filter((value) => value !== "");
    if (options.length < 2) {
      errors.push(`${label}: objective questions need at least two options (optionA–optionF).`);
      return;
    }

    const correctRaw = str(row.correct).toLowerCase();
    let correctOption: number | null = null;
    let correctOptions: number[] | null = null;

    if (isMultiple) {

      const parts = correctRaw
        .split(/[,;]+/)
        .map((part) => part.trim())
        .filter((part) => part !== "");
      const indices = parts.map((part) => {
        if (/^[a-f]$/.test(part)) return OPTION_LETTERS.indexOf(part);
        if (/^[1-6]$/.test(part)) return Number(part) - 1;
        return -1;
      });
      if (
        indices.length < 2 ||
        indices.some((index) => index < 0 || index >= options.length)
      ) {
        errors.push(
          `${label}: "correct" must list at least two valid letters (A–F) or numbers (1–6), e.g. "A,C".`
        );
        return;
      }
      correctOptions = [...new Set(indices)].sort();
    } else {
      if (/^[a-f1-6]$/.test(correctRaw)) {
        const byLetter = OPTION_LETTERS.indexOf(correctRaw);
        const byNumber = Number(correctRaw) - 1;
        correctOption = byLetter >= 0 ? byLetter : byNumber;
      }
      if (correctOption === null || correctOption < 0 || correctOption >= options.length) {
        errors.push(`${label}: "correct" must be a letter (A–F) or number (1–6) matching one of the options.`);
        return;
      }
    }

    questions.push({
      type: isMultiple ? "multiple" : "objective",
      prompt,
      options,
      correctOption,
      correctOptions,
      points,
      ...(section ? { section } : {}),
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  if (questions.length === 0) return { ok: false, errors: ["No valid questions found in the file."] };

  return { ok: true, questions, imported: questions.length };
}

async function parseDocxQuestions(file: File): Promise<ImportResult> {
  let text: string;
  try {

    const result = await mammoth.extractRawText({ buffer: Buffer.from(await file.arrayBuffer()) });
    text = result.value;
  } catch {
    return { ok: false, errors: ["Could not read the Word document. Make sure it is a valid .docx file."] };
  }
  return parseQuestionText(text);
}

async function parseDocQuestions(file: File): Promise<ImportResult> {
  let text: string;
  try {
    const extractor = new WordExtractor();
    const document = await extractor.extract(Buffer.from(await file.arrayBuffer()));
    text = document.getBody();
  } catch {
    return { ok: false, errors: ["Could not read the Word document. Make sure it is a valid .doc file."] };
  }
  return parseQuestionText(text);
}

async function parsePdfQuestions(file: File): Promise<ImportResult> {
  let text: string;
  try {
    const { text: extracted } = await extractText(new Uint8Array(await file.arrayBuffer()), {
      mergePages: true,
    });
    text = extracted;
  } catch {
    return { ok: false, errors: ["Could not read the PDF. Make sure it is a valid .pdf file."] };
  }
  return parseQuestionText(text);
}

async function parseTextFile(file: File): Promise<ImportResult> {
  return parseQuestionText(await file.text());
}

async function parseHtmlFile(file: File): Promise<ImportResult> {
  return parseQuestionText(htmlToText(await file.text()));
}

function htmlToText(html: string): string {

  let text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ");

  text = text
    .replace(
      /<\/(?:p|div|li|h[1-6]|tr|td|th|ul|ol|table|section|article|blockquote|pre|br)\s*>/gi,
      "\n"
    )
    .replace(
      /<(?:p|div|h[1-6]|ul|ol|table|section|article|blockquote|pre|br)\b[^>]*>/gi,
      "\n"
    )

    .replace(/<li\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, ""); // strip the remaining tags

  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

export function parseQuestionText(text: string): ImportResult {
  const OPTION_LINE = /^([A-Fa-f])[).:]\s*(.+)$/;
  const ANSWER_LINE =
    /^(?:answer|ans|correct\s*answer|correct)\s*[::]?\s*([A-Fa-f](?:\s*(?:,|;|\/|and\s+|\s)\s*[A-Fa-f])*)$/i;
  const POINTS_LINE = /^points\s*[::]?\s*(\d+)$/i;

  const JUNK_LINE = /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i;

  const ANSWER_SPACE_LINE = /^(?:answer|ans|correct\s*answer|correct)\s*[:\-–—]\s*[_\-–—.\s]*$/i;
  const BLANK_FILL_LINE = /^[_\-–—.\s]+$/;
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")

    .filter((raw) => !/^#{1,6}\s+/.test(raw.trim()))
    .map(cleanLine)
    .filter(
      (line) =>
        line !== "" &&
        !JUNK_LINE.test(line) &&
        !ANSWER_SPACE_LINE.test(line) &&
        !BLANK_FILL_LINE.test(line)
    );

  const keyStart = lines.findIndex(isAnswerKeyHeader);
  const contentLines = keyStart >= 0 ? lines.slice(0, keyStart) : lines;

  const withoutNumber = (line: string) => {
    const match = QUESTION_NUMBER.exec(line);
    return match ? line.slice(match[0].length).trim() : line;
  };

  const blocks: { lines: string[]; start: number }[] = [];
  let current: string[] = [];
  let currentStart = 0;
  let currentStartedWithNumber = false;
  let currentHasTerminator = false;

  contentLines.forEach((line, index) => {
    const startsWithNumber =
      QUESTION_NUMBER.test(line) && !isHeaderLine(withoutNumber(line));
    const isMetaLine = ANSWER_LINE.test(line) || POINTS_LINE.test(line);
    const isOption = OPTION_LINE.test(line);
    const continuesNumberedBlock =
      currentStartedWithNumber &&
      !currentHasTerminator &&
      !startsWithNumber &&
      !isHeaderLine(line) &&
      !isLabelLine(line);

    const continuesQuestion = isOption || isMetaLine || continuesNumberedBlock;
    if (!continuesQuestion && current.length > 0) {
      blocks.push({ lines: current, start: currentStart });
      current = [];
      currentStartedWithNumber = false;
      currentHasTerminator = false;
    }
    if (current.length === 0) {
      currentStart = index;
      currentStartedWithNumber = startsWithNumber;
      currentHasTerminator = false;
    }
    if (isMetaLine) currentHasTerminator = true;
    current.push(line);
  });
  if (current.length > 0) blocks.push({ lines: current, start: currentStart });

  if (blocks.length === 0) return { ok: false, errors: ["The document does not contain any questions."] };
  if (blocks.length > MAX_QUESTIONS) {
    return { ok: false, errors: [`A maximum of ${MAX_QUESTIONS} questions per file is allowed.`] };
  }

  type ParsedQuestion = {
    label: string;
    prompt: string;
    optionLines: { letter: string; text: string }[];
    inlineLetters: string[] | null;
    points: number;
    questionNumber: number | null;
    keyLetters: string[] | null;
    section: string | null;
  };

  const parsed: ParsedQuestion[] = [];
  const errors: string[] = [];
  let currentSection: string | null = null;

  blocks.forEach((block, blockIndex) => {
    let optionLines: { letter: string; text: string }[] = [];
    const promptCandidates: { line: string; lineIndex: number }[] = [];
    const bodyLines: { line: string; lineIndex: number }[] = [];
    let correct: string | null = null;
    let points: number | null = null;

    block.lines.forEach((line, lineIndex) => {
      const cleanHeader = withoutNumber(line);
      if (isHeaderLine(cleanHeader) && /^(?:section|part)\b/i.test(cleanHeader)) {
        currentSection = cleanHeader;
      }
      const answerMatch = ANSWER_LINE.exec(line);
      if (answerMatch) {
        correct = answerMatch[1].toUpperCase();
        return;
      }
      const pointsMatch = POINTS_LINE.exec(line);
      if (pointsMatch) {
        points = Number(pointsMatch[1]);
        return;
      }
      bodyLines.push({ line, lineIndex });

      const optionMatch = OPTION_LINE.exec(line);
      if (optionMatch) {
        optionLines.push({ letter: optionMatch[1].toUpperCase(), text: optionMatch[2].trim() });
        return;
      }
      if (optionLines.length > 0) {
        // Wrapped continuation line of the preceding option.
        optionLines[optionLines.length - 1].text = `${optionLines[optionLines.length - 1].text} ${line}`.trim();
        return;
      }
      promptCandidates.push({ line, lineIndex });
    });

    const isSkippedStructureLine = (line: string, lineIndex: number) =>
      isHeaderLine(withoutNumber(line)) ||
      isLabelLine(withoutNumber(line)) ||
      isOpeningTitle(withoutNumber(line), blockIndex, lineIndex) ||
      (parsed.length === 0 &&
        blockIndex <= 1 &&
        lineIndex === 0 &&
        !QUESTION_NUMBER.test(line) &&
        !/[?.!]\s*$/.test(line) &&
        /^[a-z]/.test(line) &&
        line.length <= 60);

    const promptLines = promptCandidates.filter(
      ({ line, lineIndex }) => !isSkippedStructureLine(line, lineIndex)
    );

    const hasInlineInsideOptions =
      optionLines.length >= 2 &&
      optionLines.some((opt) => extractInlineOptions(`${opt.letter}. ${opt.text}`) !== null);

    let prompt: string | null = null;

    if (optionLines.length < 2 || hasInlineInsideOptions) {
      const filteredBody = bodyLines.filter(
        ({ line, lineIndex }) => !isSkippedStructureLine(line, lineIndex)
      );
      const joinedBody = filteredBody.map(({ line }) => line).join(" ").trim();
      const inline = joinedBody ? extractInlineOptions(joinedBody) : null;
      if (inline) {
        optionLines = inline.optionLines;
        prompt = inline.prompt || promptCandidates[0]?.line || null;
      } else if (promptLines.length > 0) {
        optionLines = [];
        prompt = promptLines.map(({ line }) => line).join(" ").trim();
      } else if (optionLines.length > 0) {
        prompt = promptCandidates[0]?.line ?? null;
      } else {
        return; // the whole block was a title / header — skip it
      }
    } else if (promptLines.length > 0) {
      prompt = promptLines.map(({ line }) => line).join(" ").trim();
    } else {
      prompt = promptCandidates[0]?.line ?? null;
    }
    if (!prompt) return;

    const label = `Question ${parsed.length + 1}`;
    const isObjective = optionLines.length >= 2;
    const resolvedPoints = points ?? (isObjective ? DEFAULT_OPTION_POINTS : DEFAULT_WRITTEN_POINTS);
    if (!Number.isInteger(resolvedPoints) || resolvedPoints < 1 || resolvedPoints > 100) {
      errors.push(`${label}: points must be a whole number between 1 and 100.`);
      return;
    }

    const numberMatch = QUESTION_NUMBER.exec(prompt);

    const storedPrompt = stripQuestionNumber(prompt);
    parsed.push({
      label,
      prompt: storedPrompt,
      optionLines,
      inlineLetters: correct ? parseAnswerLetters(correct) : null,
      points: resolvedPoints,
      questionNumber: numberMatch ? Number(numberMatch[1]) : null,
      keyLetters: null,
      section: currentSection,
    });
  });

  if (keyStart >= 0) {
    const entries = parseAnswerKey(lines.slice(keyStart));
    const answered = new Set<number>();
    const paperIsNumbered = parsed.some((question) => question.questionNumber !== null);
    for (const entry of entries) {
      if (entry.number !== null) {
        const numbered = parsed.findIndex(
          (question) => question.questionNumber === entry.number && question.optionLines.length >= 2
        );
        if (numbered >= 0) {
          const question = parsed[numbered];

          if (question.inlineLetters === null && !answered.has(numbered)) {
            parsed[numbered].keyLetters = entry.letters;
            answered.add(numbered);
          }
          continue;
        }

        if (paperIsNumbered) continue;

      }
      const target = parsed.findIndex(
        (question, index) =>
          question.optionLines.length >= 2 && question.inlineLetters === null && !answered.has(index)
      );
      if (target >= 0) {
        parsed[target].keyLetters = entry.letters;
        answered.add(target);
      }
    }
  }

  const questions: ImportedQuestion[] = [];
  for (const question of parsed) {
    const sectionFields = question.section ? { section: question.section } : {};
    if (question.optionLines.length === 0) {
      questions.push({
        type: "written",
        prompt: question.prompt,
        options: null,
        correctOption: null,
        correctOptions: null,
        points: question.points,
        ...sectionFields,
      });
      continue;
    }

    const letters = question.inlineLetters ?? question.keyLetters;
    const indices = letters
      ? letters.map(
          (letter) => question.optionLines.findIndex((option) => option.letter === letter)
        )
      : [];
    if (!letters || letters.length === 0 || indices.some((index) => index < 0)) {
      errors.push(`${question.label}: the "Answer:" line must match one of the listed options (A–F).`);
      continue;
    }

    questions.push(
      indices.length >= 2
        ? {
            type: "multiple",
            prompt: question.prompt,
            options: question.optionLines.map((option) => option.text),
            correctOption: null,
            correctOptions: [...new Set(indices)].sort(),
            points: question.points,
            ...sectionFields,
          }
        : {
            type: "objective",
            prompt: question.prompt,
            options: question.optionLines.map((option) => option.text),
            correctOption: indices[0],
            correctOptions: null,
            points: question.points,
            ...sectionFields,
          }
    );
  }

  if (errors.length > 0) return { ok: false, errors };
  if (questions.length === 0) return { ok: false, errors: ["No valid questions found in the document."] };
  return { ok: true, questions, imported: questions.length };
}

function isAnswerKeyHeader(line: string): boolean {
  const match =
    /^(?:(?:section|part)\s+[A-Z0-9]+\s*[:\-–—]?\s*)?(?:answer\s*(?:key|sheet)|marking\s*(?:guide|scheme)|suggested\s*answers?|solutions?|answers?|key)([::\-–—]?)\s*([A-Fa-f]?)(.*)$/i.exec(
      line.trim()
    );
  if (!match) return false;
  const separator = match[1];
  const letter = match[2] ?? "";
  const rest = match[3] ?? "";

  if (separator === "" && (letter + rest).trim() !== "") {
    return /^\d{1,3}\s*[-.):.]?\s*[A-Fa-f]\b/.test((letter + rest).trim());
  }

  const remainder = (letter + rest).trim();
  if (
    remainder !== "" &&
    /^[A-Fa-f](?:\s*(?:,|;|&|\/|and\s+|\s)\s*[A-Fa-f])*$/.test(remainder)
  ) {
    return false;
  }
  return true;
}

function parseAnswerKey(region: string[]): { number: number | null; letters: string[] }[] {
  const entries: { number: number | null; letters: string[] }[] = [];
  const ENTRY =
    /(\d{1,3})\s*(?:[-.):.]\s*)?([A-Fa-f](?:\s*(?:,|;|&|\/|and\s+|\s)\s*[A-Fa-f])*)/g;
  const text = region.join(" ");
  let match: RegExpExecArray | null;
  while ((match = ENTRY.exec(text)) !== null) {
    entries.push({ number: Number(match[1]), letters: parseAnswerLetters(match[2]) });
  }

  if (entries.length === 0) {

    for (const raw of region) {
      if (!/^[A-Fa-f][A-Fa-f\s,;]*$/.test(raw.trim())) continue;
      const letters = raw
        .split(/[\s,;]+/)
        .map((part) => part.trim())
        .filter((part) => /^[A-Fa-f]$/.test(part));
      for (const letter of letters) {
        entries.push({ number: null, letters: [letter.toUpperCase()] });
      }
    }
  }
  return entries;
}

function parseAnswerLetters(raw: string): string[] {
  return raw
    .replace(/\s+and\s+/gi, ",")
    .split(/[\s,;/]+/)
    .map((letter) => letter.trim().toUpperCase())
    .filter((letter) => /^[A-F]$/.test(letter));
}

function extractInlineOptions(
  text: string
): { prompt: string; optionLines: { letter: string; text: string }[] } | null {
  const MARKER = /(?:^|\s)(?:([A-F])[).:]|([a-f])\))\s+/g;
  type MarkerMatch = { letter: string; markerStart: number; contentStart: number };
  const matches: MarkerMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = MARKER.exec(text)) !== null) {
    const letter = (match[1] ?? match[2]).toUpperCase();
    const leadingSpace = match[0].startsWith(" ") ? 1 : 0;
    matches.push({
      letter,
      markerStart: match.index + leadingSpace,
      contentStart: match.index + match[0].length,
    });
  }

  if (matches.length < 2) return null;

  const firstB = matches.findIndex((m) => m.letter === "B");
  if (firstB < 0) return null;

  // Use the last "A" before the first "B" so prose like "Plan A. ... A. opt1 B. opt2" still works.
  let startIdx = -1;
  for (let i = firstB - 1; i >= 0; i -= 1) {
    if (matches[i].letter === "A") {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) return null;

  const expected = ["A", "B", "C", "D", "E", "F"];
  const selected: MarkerMatch[] = [matches[startIdx]];
  let nextExpected = 1;
  for (let i = startIdx + 1; i < matches.length && nextExpected < expected.length; i += 1) {
    if (matches[i].letter === expected[nextExpected]) {
      selected.push(matches[i]);
      nextExpected += 1;
    }
  }

  if (selected.length < 2) return null;

  const optionLines = selected.map((marker, idx) => {
    const end = idx + 1 < selected.length ? selected[idx + 1].markerStart : text.length;
    return {
      letter: marker.letter,
      text: text.slice(marker.contentStart, end).trim(),
    };
  });

  if (optionLines.some((opt) => opt.text.length === 0)) return null;

  return {
    prompt: text.slice(0, selected[0].markerStart).trim(),
    optionLines,
  };
}

const QUESTION_STARTER =
  /^(?:what|why|when|where|which|who|whose|how|is|are|was|were|do|does|did|can|could|should|would|will|state|write|define|explain|list|name|outline|describe|discuss|distinguish|compare|contrast|identify|enumerate|mention|give|draw|label|match|fill|complete|calculate|compute|evaluate|justify|show|prove|derive|convert|simplify|solve|find|differentiate)\b/i;

function isHeaderLine(line: string): boolean {
  const text = line.trim();

  if (
    /^question\s+(?:(?:no\.?|number|#)\s*)?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b(?:\s*of\s+\d+)?\s*[.:…\u2013\u2014\-]?\s*$/i.test(
      text
    )
  ) {
    return true;
  }

  if (/^(?:answer|attempt|choose)\s+(?:all|any)\b/i.test(text)) return true;

  if (
    /^(?:answer|attempt|choose)\s+(?:any\s+)?(?:all\s+the\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:\(\d+\))?\s+questions?\b/i.test(
      text
    )
  ) {
    return true;
  }
  if (/^(?:instructions?|duration|time\s+(?:allowed|suggested)|total\s+(?:questions?|marks?)|maximum\s+marks?|marks?\s*:)\b/i.test(text)) return true;
  if (/^(?:the end|end of (?:the )?(?:paper|examination|exam|test)|good luck)\b/i.test(text)) return true;

  if (/^use\s+(?:only\s+)?(?:a|an|blue|black|dark|red|green|ballpoint|biro|pencil|ink)\b/i.test(text)) return true;

  if (/^all\s+(?:answers?|work|questions?)\b/i.test(text)) return true;

  if (/^write\s+your\s+(?:name|full\s+name|registration\s+number|index\s+number)\b/i.test(text)) return true;

  if (
    /^(?:for|in)\s+(?:each|every)\s+question\b/i.test(text) ||
    /^(?:choose|select|pick|circle|underline|shade|tick)\s+(?:the\s+)?(?:best|most\s+appropriate|correct|right|answer|option|alternative|box|bubble)\b/i.test(text) ||
    /^(?:answer|attempt|write)\s+(?:the\s+)?(?:following\s+)?(?:questions?|items?)\b/i.test(text) ||
    /^(?:this|the)\s+(?:question\s+)?(?:exam|examination|test|paper|assessment|quiz)\s+(?:consists|comprises|has|contains|is\s+divided)\b/i.test(text) ||
    /^(?:each|every|all)\s+questions?\s+(?:carries|carry|are\s+worth|is\s+worth|worth|has|have)\b/i.test(text) ||
    /^(?:read|study)\s+(?:the\s+)?(?:questions?|instructions?|passage)\b/i.test(text) ||
    /^(?:write|provide|give)\s+your\s+(?:answers?|responses?)\b/i.test(text) ||
    /^(?:do\s+not|please\s+do\s+not)\s+(?:write|open|turn|touch|begin|unfold)\b/i.test(text) ||
    /^candidates?\s+(?:are\s+)?(?:required|advised|asked|expected|must|should|instructed)\b/i.test(text) ||
    /^there\s+(?:are|is)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:sections?|parts?|questions?)\b/i.test(text)
  ) {
    return true;
  }

  if (!/^(?:section|part|module|unit|paper|exam|examination|quiz|assessment|exercise|practical|comprehension|mock|assignment|objective|theory|written|essay|test)\b/i.test(text)) return false;

  if (/^test\b/i.test(text) && /\s(?:the|this|whether|if|that|for)\b/i.test(text)) return false;
  if (/^essay\b/i.test(text) && /\s(?:writing|is|are|about|on)\b/i.test(text)) return false;

  const allCaps = text === text.toUpperCase();

  const titleCase = text
    .split(/\s+/)
    .every((token) => /^[A-Z0-9]/.test(token) || /^[^A-Za-z0-9]+$/.test(token));
  const containsNumber = /\d/.test(text);
  const endsWithColon = /:\s*$/.test(text);
  const mentionsQuestions = /\b(?:all|any|questions?|attempt)\b/i.test(text) && text.length <= 80;
  return allCaps || titleCase || containsNumber || endsWithColon || mentionsQuestions;
}

function isLabelLine(line: string): boolean {
  const text = line.trim();
  return /:\s*$/.test(text) && !QUESTION_STARTER.test(text);
}

function isOpeningTitle(line: string, blockIndex: number, lineIndex: number): boolean {
  if (blockIndex !== 0 || lineIndex !== 0) return false;
  const text = line.trim();
  if (QUESTION_STARTER.test(text)) return false;
  if (/[?.!]\s*$/.test(text)) return false;
  return text.length <= 100;
}

export type ValidatedQuestions =
  | { ok: true; questions: ImportedQuestion[] }
  | { ok: false; error: string };

export function validateImportedQuestions(input: unknown): ValidatedQuestions {
  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, error: "No questions to import." };
  }
  if (input.length > MAX_QUESTIONS) {
    return { ok: false, error: `A maximum of ${MAX_QUESTIONS} questions per import is allowed.` };
  }

  const questions: ImportedQuestion[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const row = input[i] as Record<string, unknown> | null | undefined;
    const label = `Question ${i + 1}`;
    if (!row || typeof row !== "object") {
      return { ok: false, error: `${label}: invalid question.` };
    }

    const type = row.type;
    if (
      type !== "objective" &&
      type !== "multiple" &&
      type !== "written" &&
      type !== "spreadsheet"
    ) {
      return { ok: false, error: `${label}: type must be "objective", "multiple" or "written".` };
    }
    const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
    if (!prompt) return { ok: false, error: `${label}: missing the question text.` };
    const points = row.points;
    if (typeof points !== "number" || !Number.isInteger(points) || points < 1 || points > 100) {
      return { ok: false, error: `${label}: points must be a whole number between 1 and 100.` };
    }
    const section = typeof row.section === "string" ? row.section.trim() || null : null;
    const sectionFields = section ? { section } : {};

    if (type === "spreadsheet") {
      const config = row.spreadsheetData
        ? parseSpreadsheetConfig(
            typeof row.spreadsheetData === "string"
              ? row.spreadsheetData
              : JSON.stringify(row.spreadsheetData)
          )
        : { starter: emptySpreadsheetData() };
      if (!config) {
        return { ok: false, error: `${label}: invalid spreadsheet configuration.` };
      }
      questions.push({
        type,
        prompt,
        options: null,
        correctOption: null,
        correctOptions: null,
        points,
        ...sectionFields,
        spreadsheetData: config,
      });
      continue;
    }

    if (type === "written") {
      questions.push({
        type,
        prompt,
        options: null,
        correctOption: null,
        correctOptions: null,
        points,
        ...sectionFields,
      });
      continue;
    }

    const options = Array.isArray(row.options)
      ? row.options.map((option) => String(option ?? "").trim()).filter((option) => option !== "")
      : [];
    if (options.length < 2 || options.length > 6) {
      return { ok: false, error: `${label}: option questions need between 2 and 6 options.` };
    }

    if (type === "objective") {
      const correctOption = row.correctOption;
      if (
        typeof correctOption !== "number" ||
        !Number.isInteger(correctOption) ||
        correctOption < 0 ||
        correctOption >= options.length
      ) {
        return { ok: false, error: `${label}: the correct option must be one of the listed options.` };
      }
      questions.push({
        type,
        prompt,
        options,
        correctOption,
        correctOptions: null,
        points,
        ...sectionFields,
      });
    } else {
      const correctOptions = row.correctOptions;

      if (
        !Array.isArray(correctOptions) ||
        correctOptions.length < 1 ||
        correctOptions.some(
          (index) =>
            typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= options.length
        )
      ) {
        return { ok: false, error: `${label}: correct options must list valid option indexes.` };
      }
      questions.push({
        type,
        prompt,
        options,
        correctOption: null,
        correctOptions: [...new Set(correctOptions)].sort((a, b) => a - b),
        points,
        ...sectionFields,
      });
    }
  }

  return { ok: true, questions };
}

function cleanLine(raw: string): string {
  let line = raw.replace(/\u00a0/g, " ").trim();
  line = line.replace(/^>\s?/, ""); // blockquote
  line = line.replace(/^[-*+]\s+/, ""); // list bullet
  line = line.replace(/\*\*/g, "").replace(/`/g, ""); // bold / code
  line = line.replace(/\s+/g, " ").trim();
  return line;
}