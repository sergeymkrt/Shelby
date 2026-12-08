"use client";

import { EXAM_LIMITS, type ExamDepartment, type ExamItem } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, Result } from "@/components/work/fields";
import type { ExamActionResult } from "@/lib/exam-actions";
import { RichText } from "@/components/content/rich-text";

export interface SignupOption {
  department: ExamDepartment;
  exams: ExamItem[];
  note: string;
}

/**
 * Запись на экзамен или лекцию (вид — вкладка страницы; лекция — только IN): отдел, экзамен из списка отдела, комментарий.
 * Пустой список отдела — записаться нельзя, пока куратор его не заполнит.
 */
export function ExamSignupForm({
  options,
  kind,
  initial,
  signUp,
}: {
  options: SignupOption[];
  kind: "exam" | "lecture";
  initial?: ExamDepartment;
  signUp: (raw: unknown) => Promise<ExamActionResult>;
}) {
  const router = useRouter();
  const [department, setDepartment] = useState<ExamDepartment>(initial ?? options[0]?.department ?? "PM");
  const [examId, setExamId] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ExamActionResult | null>(null);
  const [pending, start] = useTransition();
  const opt = options.find((o) => o.department === department);

  const submit = () =>
    start(async () => {
      const r = await signUp({ department, kind, examId, note });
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
      {opt?.note ? <RichText text={opt.note} className="text-sm text-muted-foreground" /> : null}
      {opt?.exams.length ? (
        <>
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">{kind === "lecture" ? "Лекция" : "Экзамен"}</span>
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
              {kind === "lecture" ? "Записаться на лекцию" : "Записаться на экзамен"}
            </Button>
          </div>
        </>
      ) : (
        <p className="m-0 text-[15px]">
          Список {kind === "lecture" ? "лекций" : "экзаменов"} {department} пока пуст: его заполнит куратор{" "}
          {department === "IN" ? "DI" : department}.
        </p>
      )}
      <Result result={result} />
    </div>
  );
}
