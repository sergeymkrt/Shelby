"use client";

import { EXAM_LIMITS, type ExamDepartment, type ExamItem } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, Result } from "@/components/work/fields";
import type { ExamActionResult } from "@/lib/exam-actions";

export interface SignupOption {
  department: ExamDepartment;
  exams: ExamItem[];
  note: string;
}

/**
 * Запись на экзамен или лекцию: отдел, вид (лекция — только IN), экзамен из списка отдела, комментарий.
 * Пустой список отдела — записаться нельзя, пока куратор его не заполнит.
 */
export function ExamSignupForm({
  options,
  initial,
  signUp,
}: {
  options: SignupOption[];
  initial?: { department?: ExamDepartment; kind?: "exam" | "lecture" };
  signUp: (raw: unknown) => Promise<ExamActionResult>;
}) {
  const router = useRouter();
  const [department, setDepartment] = useState<ExamDepartment>(
    initial?.department ?? options[0]?.department ?? "PM",
  );
  const [kind, setKind] = useState<"exam" | "lecture">(initial?.kind ?? "exam");
  const [examId, setExamId] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ExamActionResult | null>(null);
  const [pending, start] = useTransition();
  const opt = options.find((o) => o.department === department);
  const lectureOk = department === "IN";
  const k = lectureOk ? kind : "exam";

  const submit = () =>
    start(async () => {
      const r = await signUp({ department, kind: k, examId, note });
      setResult(r);
      if (r.ok) {
        setExamId("");
        setNote("");
        router.refresh();
      }
    });

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Отдел">
        {options.map((o) => (
          <Button
            key={o.department}
            type="button"
            size="sm"
            variant={o.department === department ? "default" : "secondary"}
            aria-pressed={o.department === department}
            onClick={() => {
              setDepartment(o.department);
              setExamId("");
            }}
          >
            {o.department}
          </Button>
        ))}
      </div>
      {lectureOk ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Что">
          {(["exam", "lecture"] as const).map((x) => (
            <Button
              key={x}
              type="button"
              size="sm"
              variant={x === k ? "default" : "ghost"}
              aria-pressed={x === k}
              onClick={() => setKind(x)}
            >
              {x === "exam" ? "Экзамен" : "Лекция"}
            </Button>
          ))}
        </div>
      ) : null}
      {opt?.note ? <p className="m-0 text-sm whitespace-pre-line text-muted-foreground">{opt.note}</p> : null}
      {opt?.exams.length ? (
        <>
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">
              {k === "lecture" ? "Какой экзамен хотите сдать" : "Экзамен"}
            </span>
            <select value={examId} onChange={(e) => setExamId(e.target.value)} className={control}>
              <option value="">— выберите —</option>
              {opt.exams.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">Комментарий (необязательно)</span>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={EXAM_LIMITS.signupNote}
              placeholder={department === "PSID" ? "Например, ссылка на инструктаж" : "Удобное время и т. п."}
              className={cn(control, "h-auto resize-y py-2")}
            />
          </label>
          <div>
            <Button type="button" onClick={submit} disabled={pending || !examId}>
              {k === "lecture" ? "Записаться на лекцию" : "Записаться на экзамен"}
            </Button>
          </div>
        </>
      ) : (
        <p className="m-0 text-[15px]">
          Список экзаменов {department} пока пуст: его заполнит куратор{" "}
          {department === "IN" ? "DI" : department}.
        </p>
      )}
      <Result result={result} />
    </div>
  );
}
