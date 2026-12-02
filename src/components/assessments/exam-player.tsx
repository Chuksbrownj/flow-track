"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Loader2,
  MonitorX,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SpreadsheetEditor } from "@/components/assessments/spreadsheet-editor";
import { emptySpreadsheetData, parseSpreadsheetAnswer } from "@/lib/spreadsheet";
import {
  getExamOpenStatus,
  recordViolation,
  saveAnswer,
  submitExam,
  type ExamSession,
} from "@/lib/actions/exams";

const MAX_VIOLATIONS = 3;
const VIOLATION_COOLDOWN_MS = 2000;

const CLOSE_POLL_MS = 10_000;
const FULLSCREEN_RETRY_MS = 250;
const FULLSCREEN_RETRY_ATTEMPTS = 8; // ~2s — covers the browser's Escape cooldown

function parseSelected(value: string | undefined): number[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed.filter(Number.isInteger) as number[]) : [];
  } catch {
    return [];
  }
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function enterFullscreen() {
  const element = document.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => Promise<void>;
  };
  const request = element.requestFullscreen ?? element.webkitRequestFullscreen;
  request?.call(element).catch(() => {
    
  });
}

function exitFullscreen() {
  const doc = document as Document & { exitFullscreen?: () => Promise<void>; webkitExitFullscreen?: () => Promise<void> };
  const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
  exit?.call(doc).catch(() => {});
}

export function ExamPlayer({
  session,
  onDone,
}: {
  session: ExamSession;
  onDone: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(session.answers);
  const [index, setIndex] = useState(session.currentQuestion);
  const [violations, setViolations] = useState(session.fullscreenViolations);
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, new Date(session.endsAt).getTime() - Date.now())
  );
  const [result, setResult] = useState<NonNullable<ExamSession["result"]> | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const lastViolation = useRef(0);
  const submittingRef = useRef(false);
  const unloadingRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answersRef = useRef(answers);
  const indexRef = useRef(index);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const finished =
    session.status === "submitted" || session.status === "graded" || result !== null;

  const finishedRef = useRef(finished);
  useEffect(() => {
    finishedRef.current = finished;
  }, [finished]);

  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => onDoneRef.current(), 2500);
    return () => clearTimeout(timer);
  }, [result]);

  useEffect(() => {
    if (finished) {
      try {
        sessionStorage.removeItem("flowtrack_active_exam");
      } catch {}
      return;
    }

    try {
      sessionStorage.setItem("flowtrack_active_exam", session.examId);
    } catch {}

    const isInsideSpreadsheet = (target: EventTarget | null) =>
      target instanceof Element && target.closest("[data-spreadsheet-editor='true']") !== null;

    const blockClipboard = (event: ClipboardEvent) => {
      if (isInsideSpreadsheet(event.target)) return;
      event.preventDefault();
    };
    const blockContext = (event: MouseEvent) => event.preventDefault();
    const handleBeforeUnload = () => {
      unloadingRef.current = true;
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
        void saveAnswer(session.examId, answersRef.current, indexRef.current).catch(() => {});
      }
    };
    const blockShortcuts = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.key === "F12") {
        event.preventDefault();
        return;
      }
      if (event.key === "F5" || ((event.ctrlKey || event.metaKey) && key === "r")) {
        unloadingRef.current = true;
        if (saveTimer.current) {
          clearTimeout(saveTimer.current);
          saveTimer.current = null;
          void saveAnswer(session.examId, answersRef.current, indexRef.current).catch(() => {});
        }
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      // Block DevTools, Print, View Source, and Save on all questions.
      if (
        (event.shiftKey && (key === "i" || key === "j" || key === "c")) ||
        key === "p" ||
        key === "u" ||
        key === "s"
      ) {
        event.preventDefault();
        return;
      }
      // Allow Ctrl+C / Ctrl+V / Ctrl+X / Ctrl+A inside Excel/Spreadsheet editor; block elsewhere.
      if ((key === "c" || key === "v" || key === "x" || key === "a") && !isInsideSpreadsheet(event.target)) {
        event.preventDefault();
      }
    };

    document.body.classList.add("exam-mode");
    document.addEventListener("copy", blockClipboard);
    document.addEventListener("cut", blockClipboard);
    document.addEventListener("paste", blockClipboard);
    document.addEventListener("contextmenu", blockContext);
    document.addEventListener("keydown", blockShortcuts);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.body.classList.remove("exam-mode");
      document.removeEventListener("copy", blockClipboard);
      document.removeEventListener("cut", blockClipboard);
      document.removeEventListener("paste", blockClipboard);
      document.removeEventListener("contextmenu", blockContext);
      document.removeEventListener("keydown", blockShortcuts);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [finished, session.examId]);

  async function doSubmit(reason?: string) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    exitFullscreen();
    const res = await submitExam(session.examId);
    submittingRef.current = false;
    setSubmitting(false);
    if (res.ok && res.result) {
      if (reason) toast.info(reason);
      setResult(res.result);
    } else {
      toast.error(res.error ?? "Could not submit the exam.");
    }
  }

  function handleViolation() {
    if (submittingRef.current || finishedRef.current || unloadingRef.current) return;
    const now = Date.now();
    if (now - lastViolation.current < VIOLATION_COOLDOWN_MS) return;
    lastViolation.current = now;
    void recordViolation(session.examId).then((res) => {
      if (!res.ok || res.violations === undefined) return;
      setViolations(res.violations);
      if (res.violations >= MAX_VIOLATIONS) {
        void doSubmit(
          `Auto-submitted — ${MAX_VIOLATIONS} window switches were detected. Ask a trainer to override if needed.`
        );
      }
    });
  }

  function scheduleSave(nextAnswers: Record<string, string>, nextIndex: number) {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void saveAnswer(session.examId, nextAnswers, nextIndex).catch(() => {
        
      });
    }, 2000);
  }

  function setAnswer(questionId: string, value: string) {
    if (finished) return;
    const next = { ...answersRef.current, [questionId]: value };
    setAnswers(next);
    scheduleSave(next, index);
  }

  function toggleOption(questionId: string, optionIndex: number) {
    if (finished) return;
    let selected: number[] = [];
    try {
      selected = JSON.parse(answersRef.current[questionId] ?? "[]") as number[];
    } catch {
      selected = [];
    }
    const next = selected.includes(optionIndex)
      ? selected.filter((value) => value !== optionIndex)
      : [...selected, optionIndex];
    const nextAnswers = { ...answersRef.current, [questionId]: JSON.stringify(next) };
    setAnswers(nextAnswers);
    scheduleSave(nextAnswers, index);
  }

  function goNext() {
    if (finished || !currentAnswered) return;
    const nextIndex = Math.min(index + 1, session.questions.length - 1);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    void saveAnswer(session.examId, answersRef.current, nextIndex).catch(() => {});
    setIndex(nextIndex);
  }

  function goPrev() {
    if (finished) return;
    const prevIndex = Math.max(index - 1, 0);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    void saveAnswer(session.examId, answersRef.current, prevIndex).catch(() => {});
    setIndex(prevIndex);
  }

  useEffect(() => {
    enterFullscreen();

    const alreadyFinished = session.status === "submitted" || session.status === "graded";
    if (alreadyFinished) return undefined;

    if (new Date(session.endsAt).getTime() <= Date.now()) {
      const id = setTimeout(() => {
        void doSubmit("Time is up — your exam was submitted automatically.");
      }, 0);
      return () => clearTimeout(id);
    }

    const timer = setInterval(() => {
      if (finishedRef.current) {
        clearInterval(timer);
        return;
      }
      const rem = new Date(session.endsAt).getTime() - Date.now();
      if (rem <= 0) {
        clearInterval(timer);
        void doSubmit("Time is up — your exam was submitted automatically.");
      } else {
        setRemainingMs(rem);
      }
    }, 1000);

    const pollClosed = setInterval(() => {
      if (submittingRef.current || finishedRef.current) return;
      void getExamOpenStatus(session.examId).then(({ open }) => {
        if (!open && !submittingRef.current && !finishedRef.current) {
          void doSubmit("The exam was closed — your answers were submitted automatically.");
        }
      });
    }, CLOSE_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "hidden") handleViolation();
    };
    const onBlur = () => handleViolation();

    const onPointerDown = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
        enterFullscreen();
      }
    };
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
    };

    let reenterTimer: ReturnType<typeof setTimeout> | null = null;
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      if (document.fullscreenElement || doc.webkitFullscreenElement) return;
      if (submittingRef.current || finishedRef.current) return;
      if (reenterTimer) clearTimeout(reenterTimer);
      let attempts = 0;
      const tryReenter = () => {
        if (submittingRef.current || finishedRef.current) return;
        if (document.fullscreenElement || doc.webkitFullscreenElement) return;
        if (attempts >= FULLSCREEN_RETRY_ATTEMPTS) return;
        attempts += 1;
        enterFullscreen();
        reenterTimer = setTimeout(tryReenter, FULLSCREEN_RETRY_MS);
      };
      tryReenter();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);

    return () => {
      clearInterval(timer);
      clearInterval(pollClosed);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (reenterTimer) clearTimeout(reenterTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
      exitFullscreen();
    };

  }, []);

  if (finished) {
    const grade = result ?? session.result;
    return (
      <div className="mx-auto max-w-md space-y-6 py-8">
        <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-8 text-center shadow-sm">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-semibold tracking-tight">{session.title}</h2>
          {grade?.graded ? (
            <>
              <p className="text-sm text-muted-foreground">Your final grade</p>
              <p className="text-4xl font-bold tracking-tight">
                {grade.percent !== null ? `${grade.percent}%` : "—"}
              </p>
              <p className="text-sm text-muted-foreground">
                {grade.autoScore + (grade.writtenScore ?? 0)} / {grade.totalPoints} points
              </p>
            </>
          ) : (
            <>
              <p className="text-base font-semibold">Submitted Successfully, Await Grading</p>
              <p className="text-sm text-muted-foreground">
                Your answers have been submitted. The final grade will appear here once your
                trainer finishes grading.
              </p>
            </>
          )}
          <Button className="mt-2" onClick={onDone}>
            Back to exams
          </Button>
        </div>
      </div>
    );
  }

  const question = session.questions[index];
  const isLast = index === session.questions.length - 1;
  const currentAnswered = question
    ? question.type === "objective"
      ? answers[question.id] !== undefined
      : question.type === "multiple"
        ? (() => {
            try {
              return (JSON.parse(answers[question.id] ?? "[]") as number[]).length > 0;
            } catch {
              return false;
            }
          })()
        : (answers[question.id] ?? "").trim() !== ""
    : false;
  const selectedOptions = question?.type === "multiple" ? parseSelected(answers[question.id]) : [];
  const lowTime = remainingMs < 5 * 60_000;

  return (
    <div
      className={`mx-auto space-y-4 select-none ${
        question?.type === "spreadsheet" ? "max-w-[96vw]" : "max-w-2xl"
      }`}
    >
      <div className="sticky top-0 z-20 -mx-1 rounded-xl border bg-card/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{session.title}</p>
            <p className="text-xs text-muted-foreground">
              Question {index + 1} of {session.questions.length}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {violations > 0 ? (
              <span
                className={`flex items-center gap-1 text-xs font-medium ${
                  violations >= MAX_VIOLATIONS - 1 ? "text-destructive" : "text-gold-foreground"
                }`}
              >
                <MonitorX className="h-4 w-4" />
                {violations}/{MAX_VIOLATIONS} window switches
              </span>
            ) : null}
            <span
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold tabular-nums ${
                lowTime ? "bg-destructive/10 text-destructive" : "bg-muted text-foreground"
              }`}
            >
              <Clock3 className="h-4 w-4" />
              {formatClock(remainingMs)}
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-sm">
        {question?.section ? (
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">
            {question.section}
          </p>
        ) : null}
        <p className="text-sm font-medium leading-relaxed">
          {index + 1}. {question?.prompt}
          <span className="ml-1 text-xs text-muted-foreground">({question?.points} pt{question && question.points !== 1 ? "s" : ""})</span>
        </p>

        {question?.options && (question.type === "objective" || question.type === "multiple") ? (
          <div className="mt-4 space-y-2">
            {(question.optionOrder ?? question.options.map((_, idx) => idx)).map(
              (originalIndex, displayIndex) => {
                const option = question.options![originalIndex];
                const selected =
                  question.type === "multiple"
                    ? selectedOptions.includes(originalIndex)
                    : answers[question.id] === String(originalIndex);
                return (
                  <button
                    key={originalIndex}
                    type="button"
                    onClick={() =>
                      question.type === "multiple"
                        ? toggleOption(question.id, originalIndex)
                        : setAnswer(question.id, String(originalIndex))
                    }
                    className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left text-sm transition-colors ${
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "hover:bg-muted/60"
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                        selected ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {String.fromCharCode(65 + displayIndex)}
                    </span>
                    {option}
                  </button>
                );
              }
            )}
            {question.type === "multiple" ? (
              <p className="pt-1 text-xs text-muted-foreground">
                Select all answers that apply.
              </p>
            ) : null}
          </div>
        ) : question?.type === "spreadsheet" ? (
          <div data-spreadsheet-editor="true" className="mt-4">
            <SpreadsheetEditor
              value={parseSpreadsheetAnswer(
                answers[question.id],
                question.spreadsheetStarter ?? emptySpreadsheetData()
              )}
              starter={question.spreadsheetStarter ?? emptySpreadsheetData()}
              fullScreen
              onChange={(next) => setAnswer(question.id, JSON.stringify(next))}
            />
          </div>
        ) : (
          <Textarea
            className="mt-4 min-h-64"
            placeholder="Type your answer here..."
            value={answers[question?.id ?? ""] ?? ""}
            onChange={(event) => question && setAnswer(question.id, event.target.value)}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          className="gap-1.5"
          disabled={index === 0 || submitting}
          onClick={goPrev}
        >
          <ArrowLeft className="h-4 w-4" />
          Previous question
        </Button>
        {isLast ? (
          <Button
            className="gap-1.5"
            disabled={!currentAnswered || submitting}
            onClick={() => void doSubmit()}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {submitting ? "Submitting..." : "Submit exam"}
          </Button>
        ) : (
          <Button className="gap-1.5" disabled={!currentAnswered} onClick={goNext}>
            Next question
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
