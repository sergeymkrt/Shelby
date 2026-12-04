"use client";

import {
  FORM_AUDIENCE_TITLE,
  FORM_AUDIENCES,
  FORM_LIMITS,
  FORM_MEDIA,
  FORM_QUESTION_TYPE_TITLE,
  FORM_QUESTION_TYPES,
  FORM_REPORT_KIND_TITLE,
  FORM_REPORT_KINDS,
  FORM_RIGHTS_OBJECT_TITLE,
  FORM_RIGHTS_OBJECTS,
  type FormQuestion,
  type FormQuestionType,
  type FormSchema,
  parseFormSchema,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useEffect, useState, useTransition } from "react";
import {
  archiveForm,
  type BuilderSettings,
  publishForm,
  saveForm,
  type SaveResult,
} from "@/app/(shell)/admin/forms/actions";
import { FormFill } from "./form-fill";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";
const area = "w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid content-start gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/** Вопрос в редакторе: все поля всех типов, чтобы смена типа не теряла введённое. */
type Draft = FormQuestion & Record<string, unknown>;

function blank(type: FormQuestionType, n: number): Draft {
  return {
    id: `q${n}`,
    type,
    title: "",
    hint: "",
    required: false,
    showIf: null,
    multiline: false,
    maxLength: 1000,
    min: null,
    max: null,
    integer: false,
    options: [""],
    mode: "datetime",
    maxFiles: type === "video" ? FORM_MEDIA.video.maxFiles : FORM_MEDIA.photo.maxFiles,
    links: true,
    weight: null,
  } as Draft;
}

const LEAVE = "Есть несохранённые изменения формы. Уйти без сохранения?";

/**
 * Конструктор формы (Ж3): настройки, вопросы с типами, условия показа, предпросмотр, черновик
 * и публикация версии. Проверяет схему та же функция, что и при подаче.
 */
export function FormBuilder({
  formId,
  revision: initialRevision,
  settings: initialSettings,
  schema,
  departments,
  channels,
  published,
  archived,
}: {
  formId: number;
  revision: number;
  settings: BuilderSettings;
  schema: FormSchema;
  /** Отделы, куда можно перенести форму: "" — общая. */
  departments: string[];
  channels: { id: string; label: string }[];
  published: number | null;
  archived: boolean;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState(initialSettings);
  const [questions, setQuestions] = useState<Draft[]>(() =>
    schema.questions.map((q) => ({ ...blank(q.type, 0), ...q }) as Draft),
  );
  const [revision, setRevision] = useState(initialRevision);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank") return;
      if (!window.confirm(LEAVE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const touch = () => {
    setDirty(true);
    setResult(null);
  };
  const setS = (p: Partial<BuilderSettings>) => {
    setSettings((s) => ({ ...s, ...p }));
    touch();
  };
  const setQ = (i: number, p: Partial<Draft>) => {
    setQuestions((qs) => qs.map((q, j) => (j === i ? ({ ...q, ...p } as Draft) : q)));
    touch();
  };
  const move = (i: number, d: -1 | 1) => {
    setQuestions((qs) => {
      const next = [...qs];
      [next[i], next[i + d]] = [next[i + d]!, next[i]!];
      return next;
    });
    touch();
  };
  const add = () => {
    const used = new Set(questions.map((q) => q.id));
    let n = questions.length + 1;
    while (used.has(`q${n}`)) n++;
    setQuestions((qs) => [...qs, blank("text", n)]);
    touch();
  };

  const parsed = parseFormSchema({ questions });

  const save = (then?: (revision: number) => Promise<SaveResult>) =>
    start(async () => {
      const r = await saveForm(formId, revision, settings, { questions });
      if (!r.ok) return setResult(r);
      setRevision(r.revision);
      setDirty(false);
      const after = then ? await then(r.revision) : r;
      setResult(after);
      router.refresh();
    });

  const toggleArchive = () =>
    start(async () => {
      setResult(await archiveForm(formId, !archived));
      router.refresh();
    });

  return (
    <div className="grid gap-5">
      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em] sm:col-span-2">
          Настройки
        </h2>
        <Field label="Название">
          <input
            value={settings.title}
            maxLength={200}
            onChange={(e) => setS({ title: e.target.value })}
            className={control}
          />
        </Field>
        <Field label="Отдел">
          <select
            value={settings.department}
            onChange={(e) => setS({ department: e.target.value })}
            className={control}
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                {d || "Общая (без отдела)"}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Пояснение под заголовком" hint="Необязательно. Видно в списке форм и над формой.">
            <textarea
              rows={2}
              maxLength={1000}
              value={settings.description}
              onChange={(e) => setS({ description: e.target.value })}
              className={area}
            />
          </Field>
        </div>
        <Field label="Кто подаёт" hint="Войти через Discord нужно в любом случае.">
          <select
            value={settings.audience}
            onChange={(e) => setS({ audience: e.target.value })}
            className={control}
          >
            {FORM_AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {FORM_AUDIENCE_TITLE[a]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Вид формы"
          hint="От вида зависит, кто рассматривает: права §7.2–7.4 и точечные права в «Ролях и правах»."
        >
          <select
            value={settings.rightsObject}
            onChange={(e) =>
              setS({
                rightsObject: e.target.value,
                reportKind: e.target.value === "reports" ? (settings.reportKind ?? "promotion") : null,
              })
            }
            className={control}
          >
            {FORM_RIGHTS_OBJECTS.map((o) => (
              <option key={o} value={o}>
                {FORM_RIGHTS_OBJECT_TITLE[o]}
              </option>
            ))}
          </select>
        </Field>
        {settings.rightsObject === "reports" ? (
          <Field label="Отчёт">
            <select
              value={settings.reportKind ?? "promotion"}
              onChange={(e) => setS({ reportKind: e.target.value })}
              className={control}
            >
              {FORM_REPORT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {FORM_REPORT_KIND_TITLE[k]}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field
          label="Канал Discord для копии"
          hint={
            channels.length ? "Туда бот EMS отправит заявку." : "Каналов нет: бот EMS ещё не сверял сервер."
          }
        >
          <select
            value={settings.channelId ?? ""}
            onChange={(e) => setS({ channelId: e.target.value || null })}
            className={control}
          >
            <option value="">Без копии в Discord</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-start gap-3 sm:col-span-2">
          <input
            type="checkbox"
            checked={settings.anonymous}
            onChange={(e) => setS({ anonymous: e.target.checked })}
            className="mt-1 size-4 accent-[var(--color-primary)]"
          />
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">Анонимная форма</span>
            <span className="text-xs text-muted-foreground">
              Автора не видит никто, кроме техадминистратора. По публичной ссылке — только номер и статус, в
              Discord — без автора и ответов.
            </span>
          </span>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-auto font-display text-lg font-semibold tracking-[-0.015em]">
          Вопросы <span className="font-mono text-sm text-muted-foreground">{questions.length}</span>
        </h2>
        <Button variant={preview ? "default" : "secondary"} size="sm" onClick={() => setPreview((p) => !p)}>
          {preview ? "К редактору" : "Предпросмотр"}
        </Button>
      </div>

      {preview ? (
        <FormFill
          formId={formId}
          schema={parsed.schema}
          initial={{}}
          identity={{ name: "Имя Фамилия", staticId: "000000" }}
          mode={{ kind: "preview" }}
        />
      ) : (
        <>
          {questions.map((q, i) => (
            <QuestionEditor
              key={i}
              n={i + 1}
              q={q}
              earlier={questions.slice(0, i)}
              onChange={(p) => setQ(i, p)}
              onMove={(d) => move(i, d)}
              onRemove={() => {
                setQuestions((qs) => qs.filter((_, j) => j !== i));
                touch();
              }}
              first={i === 0}
              last={i === questions.length - 1}
            />
          ))}
          <Button variant="secondary" className="justify-self-start" onClick={add}>
            <PlusIcon />
            Добавить вопрос
          </Button>
        </>
      )}

      {parsed.errors.length ? (
        <section role="note" className="grid gap-1 rounded-xl border border-primary/40 bg-card p-4 text-sm">
          <span className="font-medium">Перед публикацией исправьте:</span>
          <ul className="m-0 grid gap-0.5 pl-5">
            {parsed.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <Button variant="secondary" onClick={() => save()} disabled={pending || !dirty}>
          Сохранить черновик
        </Button>
        <Button
          onClick={() => save((rev) => publishForm(formId, rev))}
          disabled={pending || parsed.errors.length > 0}
        >
          {published ? `Опубликовать версию ${published + 1}` : "Опубликовать"}
        </Button>
        {published ? (
          <Button variant="ghost" onClick={toggleArchive} disabled={pending}>
            {archived ? "Снова принимать заявки" : "Снять с подачи"}
          </Button>
        ) : null}
        <span className="text-sm">
          {result ? (
            <span
              role={result.ok ? "status" : "alert"}
              className={result.ok ? "text-success" : "text-ems-foreground"}
            >
              {result.message}
            </span>
          ) : dirty ? (
            <span className="text-muted-foreground">Есть несохранённые изменения</span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function QuestionEditor({
  n,
  q,
  earlier,
  onChange,
  onMove,
  onRemove,
  first,
  last,
}: {
  n: number;
  q: Draft;
  earlier: Draft[];
  onChange: (p: Partial<Draft>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  first: boolean;
  last: boolean;
}) {
  const choices = earlier.filter((x) => x.type === "select" || x.type === "checkboxes");
  const target = q.showIf ? choices.find((x) => x.id === q.showIf!.questionId) : undefined;
  const options = Array.isArray(q.options) ? (q.options as string[]) : [];
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-muted-foreground">{n}.</span>
        <select
          aria-label={`Тип вопроса ${n}`}
          value={q.type}
          onChange={(e) => onChange({ type: e.target.value as FormQuestionType })}
          className={cn(control, "h-9 w-auto")}
        >
          {FORM_QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {FORM_QUESTION_TYPE_TITLE[t]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={q.required}
            onChange={(e) => onChange({ required: e.target.checked })}
            className="size-4 accent-[var(--color-primary)]"
          />
          Обязательный
        </label>
        <span className="ml-auto flex gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Выше"
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Ниже" disabled={last} onClick={() => onMove(1)}>
            <ArrowDownIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Удалить вопрос ${n}`} onClick={onRemove}>
            <Trash2Icon />
          </Button>
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
        <Field label="Вопрос">
          <input
            value={q.title}
            maxLength={300}
            onChange={(e) => onChange({ title: e.target.value })}
            className={control}
          />
        </Field>
        <Field label="Ключ" hint="Латиница, для данных">
          <input
            value={q.id}
            maxLength={32}
            onChange={(e) => onChange({ id: e.target.value.trim() })}
            className={cn(control, "font-mono text-sm")}
          />
        </Field>
      </div>
      <Field label="Подсказка" hint="Необязательно: что приложить, в каком виде.">
        <textarea
          rows={2}
          maxLength={1000}
          value={q.hint}
          onChange={(e) => onChange({ hint: e.target.value })}
          className={area}
        />
      </Field>

      {q.type === "text" ? (
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={q.multiline === true}
              onChange={(e) => onChange({ multiline: e.target.checked })}
              className="size-4 accent-[var(--color-primary)]"
            />
            Несколько строк
          </label>
          <Field label="Длина ответа, не больше">
            <input
              type="number"
              min={1}
              max={8000}
              value={Number(q.maxLength) || 1000}
              onChange={(e) => onChange({ maxLength: Number(e.target.value) })}
              className={cn(control, "w-32 font-mono")}
            />
          </Field>
        </div>
      ) : null}

      {q.type === "number" ? (
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Не меньше">
            <input
              type="number"
              value={(q.min as number | null) ?? ""}
              onChange={(e) => onChange({ min: e.target.value === "" ? null : Number(e.target.value) })}
              className={cn(control, "w-32 font-mono")}
            />
          </Field>
          <Field label="Не больше">
            <input
              type="number"
              value={(q.max as number | null) ?? ""}
              onChange={(e) => onChange({ max: e.target.value === "" ? null : Number(e.target.value) })}
              className={cn(control, "w-32 font-mono")}
            />
          </Field>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={q.integer === true}
              onChange={(e) => onChange({ integer: e.target.checked })}
              className="size-4 accent-[var(--color-primary)]"
            />
            Только целое
          </label>
        </div>
      ) : null}

      {q.type === "select" || q.type === "checkboxes" ? (
        <Field label="Варианты" hint="По одному на строку.">
          <textarea
            rows={Math.min(10, Math.max(3, options.length + 1))}
            value={options.join("\n")}
            onChange={(e) => onChange({ options: e.target.value.split("\n") })}
            className={area}
          />
        </Field>
      ) : null}

      {q.type === "datetime" ? (
        <Field label="Что спросить">
          <select
            value={String(q.mode)}
            onChange={(e) => onChange({ mode: e.target.value as "date" })}
            className={cn(control, "w-56")}
          >
            <option value="datetime">Дату и время</option>
            <option value="date">Только дату</option>
            <option value="time">Только время</option>
          </select>
        </Field>
      ) : null}

      {q.type === "photo" || q.type === "video" ? (
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Файлов, не больше" hint={`До ${FORM_MEDIA[q.type].maxFiles}`}>
            <input
              type="number"
              min={1}
              max={FORM_MEDIA[q.type].maxFiles}
              value={Number(q.maxFiles) || 1}
              onChange={(e) => onChange({ maxFiles: Number(e.target.value) })}
              className={cn(control, "w-32 font-mono")}
            />
          </Field>
          <Field label="Вес" hint="Баллов за засчитанное; пусто — без баллов">
            <input
              type="number"
              min={0}
              max={FORM_LIMITS.weight}
              step="any"
              value={typeof q.weight === "number" ? q.weight : ""}
              onChange={(e) => onChange({ weight: e.target.value === "" ? null : Number(e.target.value) })}
              placeholder="—"
              className={cn(control, "w-32 font-mono")}
            />
          </Field>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={q.links === true}
              onChange={(e) => onChange({ links: e.target.checked })}
              className="size-4 accent-[var(--color-primary)]"
            />
            Можно добавить ссылки
          </label>
        </div>
      ) : null}

      {choices.length ? (
        <div className="grid gap-2 rounded-md border border-dashed p-3">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Показывать, только если в вопросе
            <select
              value={q.showIf?.questionId ?? ""}
              onChange={(e) =>
                onChange({ showIf: e.target.value ? { questionId: e.target.value, anyOf: [] } : null })
              }
              className={cn(control, "h-9 w-auto max-w-[260px]")}
            >
              <option value="">— всегда показывать —</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || c.id}
                </option>
              ))}
            </select>
            {target ? "выбрано:" : null}
          </label>
          {target ? (
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {(target.options as string[]).filter(Boolean).map((o) => (
                <label key={o} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={q.showIf!.anyOf.includes(o)}
                    onChange={(e) =>
                      onChange({
                        showIf: {
                          questionId: target.id,
                          anyOf: e.target.checked
                            ? [...q.showIf!.anyOf, o]
                            : q.showIf!.anyOf.filter((x) => x !== o),
                        },
                      })
                    }
                    className="size-4 accent-[var(--color-primary)]"
                  />
                  {o}
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
