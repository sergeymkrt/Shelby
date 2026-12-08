"use client";

import { EXAM_LIMITS, type ExamDepartment, type ExamKind, type ExamRules } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveExamRules } from "@/lib/exam-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/**
 * Экзамены или лекции отдела (Ж4; №79 — раздельно): список экзаменов (новые получают постоянный ключ при сохранении; убранный
 * экзамен остаётся в прежних записях под своим названием), предел неудачных попыток и пояснение.
 */
export function ExamRulesEditor({
  department,
  kind,
  version,
  initial,
}: {
  department: ExamDepartment;
  kind: ExamKind;
  version: number;
  initial: ExamRules;
}) {
  const router = useRouter();
  const lecture = kind === "lecture";
  const [exams, setExams] = useState(initial.exams.map((e) => ({ ...e })));
  const [attempts, setAttempts] = useState(initial.attempts === null ? "" : String(initial.attempts));
  const [note, setNote] = useState(initial.note);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveExamRules(
        department,
        version,
        {
          exams: exams.filter((e) => e.title.trim()),
          attempts: attempts.trim() === "" ? null : attempts,
          note,
        },
        kind,
      );
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <span className="text-sm font-medium">
          {lecture ? "Лекции" : "Экзамены"} {department}
        </span>
        {exams.length ? (
          <ol className="m-0 grid list-none gap-2 p-0">
            {exams.map((e, i) => (
              <li key={e.id || `new-${i}`} className="flex items-center gap-2">
                <span className="w-6 text-right font-mono text-xs text-muted-foreground">{i + 1}</span>
                <input
                  value={e.title}
                  maxLength={EXAM_LIMITS.title}
                  onChange={(ev) =>
                    setExams((list) => list.map((x, j) => (j === i ? { ...x, title: ev.target.value } : x)))
                  }
                  aria-label={`${lecture ? "Лекция" : "Экзамен"} ${i + 1}`}
                  className={field}
                />
                <button
                  type="button"
                  aria-label="Убрать"
                  onClick={() => setExams((list) => list.filter((_, j) => j !== i))}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-4" />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Список пуст: записаться пока нельзя.</p>
        )}
        <div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={exams.length >= EXAM_LIMITS.exams}
            onClick={() => setExams((list) => [...list, { id: "", title: "" }])}
          >
            {lecture ? "Добавить лекцию" : "Добавить экзамен"}
          </Button>
        </div>
      </div>
      {lecture ? null : (
        <label className="grid gap-1.5 sm:max-w-xs">
          <span className="text-sm font-medium">Сколько раз можно не сдать один экзамен</span>
          <input
            type="number"
            min={1}
            max={EXAM_LIMITS.attempts}
            value={attempts}
            onChange={(e) => setAttempts(e.target.value)}
            placeholder="без ограничений"
            className={cn(field, "font-mono")}
          />
          <span className="text-xs text-muted-foreground">
            Пусто — без ограничений. Сданный экзамен бессрочный.
          </span>
        </label>
      )}
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение на странице записи</span>
        <textarea
          rows={2}
          maxLength={EXAM_LIMITS.note}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={save}>
          Сохранить новую версию
        </Button>
        {result ? (
          <span
            role={result.ok ? "status" : "alert"}
            className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
