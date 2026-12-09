"use client";

import {
  archiveTypeOf,
  checkAnswers,
  evidenceItems,
  evidencePoints,
  FORM_ARCHIVE,
  FORM_ARCHIVE_KEY,
  FORM_MEDIA,
  type FormAnswers,
  type FormMediaAnswer,
  type FormQuestion,
  type FormSchema,
  isQuestionVisible,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import {
  FileArchiveIcon,
  FilmIcon,
  FolderOpenIcon,
  LinkIcon,
  RotateCwIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { confirmAction, useUnsavedGuard } from "@/components/confirm";
import type * as React from "react";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { requestUpload, saveFillDraft, submissionCommand, submitForm } from "@/lib/form-actions";
import { putFile } from "@/lib/put-file";
import type { UploadTicket } from "@/lib/uploads";
import { useFileDrop } from "@/lib/use-file-drop";
import { RichLine, RichText } from "@/components/content/rich-text";

/** Ответы в форме: как в FormAnswers, но число — строкой, пока его набирают. */
type Draft = Record<string, unknown>;

export type FillMode =
  | { kind: "new"; parentId: number | null; submitKey: string }
  | { kind: "edit" | "resubmit"; token: string }
  /** Предпросмотр в конструкторе: без черновика и отправки. */
  | { kind: "preview" };

const control =
  "w-full rounded-md border border-input bg-card px-3 text-[15px] text-foreground placeholder:text-muted-foreground aria-[invalid=true]:border-ems-foreground";
// Время — МСК, как везде на сайте.
const timeFmt = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/**
 * Заполнение формы (§8.1): вопросы по схеме, ветки по условиям, файлы прямо в бакет, автосохранение
 * черновика. Проверка в браузере — та же функция, что на сервере; решает всё равно сервер.
 */
export function FormFill({
  formId,
  schema,
  initial,
  identity,
  mode,
  helpers,
}: {
  formId: number;
  schema: FormSchema;
  initial: FormAnswers;
  identity: { name: string | null; staticId: string | null };
  mode: FillMode;
  /** Помощь старшего состава: кто помог — из списка (сверка по Discord ID). */
  helpers?: { discordId: string; name: string; staticId: string | null }[];
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(0);
  const [saved, setSaved] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [helperId, setHelperId] = useState("");
  const changed = useRef(false);
  // Правка поданного: черновика у неё нет, поэтому уход — с вопросом.
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(
    dirty && (mode.kind === "edit" || mode.kind === "resubmit"),
    "Уйти без сохранения? Правки заявки пропадут.",
  );

  /** value — новое значение или функция от прежнего (файлы приходят из нескольких загрузок сразу). */
  const set = useCallback((id: string, value: unknown) => {
    changed.current = true;
    setDirty(true);
    setAnswers((a) => ({
      ...a,
      [id]: typeof value === "function" ? (value as (prev: unknown) => unknown)(a[id]) : value,
    }));
    setErrors((e) => {
      if (!e[id]) return e;
      const { [id]: _, ...rest } = e;
      return rest;
    });
  }, []);

  // Автосохранение черновика через 1,5 с после правки (только новая заявка).
  useEffect(() => {
    if (mode.kind !== "new" || !changed.current) return;
    const t = setTimeout(async () => {
      const r = await saveFillDraft(formId, answers, mode.parentId);
      setSaved(
        !r.ok
          ? r.message
          : r.cleared
            ? "Пусто — черновик не сохраняется"
            : `Черновик сохранён в ${timeFmt.format(new Date(r.savedAt))} МСК`,
      );
    }, 1500);
    return () => clearTimeout(t);
  }, [answers, formId, mode]);

  const visible = schema.questions.filter((q) => isQuestionVisible(schema, q, answers as FormAnswers));

  // «Заполнено N из M» — по обязательным вопросам; баллы — все доказательства × вес, до проверки.
  const required = visible.filter((q) => q.required);
  const { errors: gaps, answers: ready } = checkAnswers(schema, answers, true);
  const filled = required.filter((q) => !gaps[q.id]).length;
  const points = evidencePoints(schema, evidenceItems(schema, ready), new Map());

  const send = () => {
    const local = checkAnswers(schema, answers, true);
    if (Object.keys(local.errors).length) {
      setErrors(local.errors);
      setMessage("Проверьте отмеченные вопросы.");
      document.getElementById(`q-${Object.keys(local.errors)[0]}`)?.scrollIntoView({ block: "center" });
      return;
    }
    if (helpers && mode.kind === "new" && !helperId) {
      setMessage("Выберите, кто из старшего состава помог.");
      return;
    }
    if (mode.kind === "preview") {
      setErrors({});
      setMessage(null);
      setSaved("Проверка пройдена. В предпросмотре заявка не отправляется.");
      return;
    }
    startTransition(async () => {
      if (mode.kind === "new") {
        const r = await submitForm(formId, answers, mode.submitKey, mode.parentId, {
          helperId: helpers ? helperId : undefined,
        });
        if (r.ok) {
          changed.current = false;
          router.push(`/r/${r.token}?new=1`);
          return;
        }
        setErrors(r.errors ?? {});
        setMessage(r.message);
      } else {
        const r = await submissionCommand(mode.token, { action: mode.kind, answers });
        if (r.ok) {
          setDirty(false);
          router.push(`/r/${mode.token}`);
          router.refresh();
          return;
        }
        setErrors("errors" in r ? (r.errors ?? {}) : {});
        setMessage(r.message);
      }
    });
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="grid max-w-[760px] gap-5"
    >
      <section
        className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border bg-card px-5 py-4"
        aria-label="Кто подаёт"
      >
        <ReadOnly label="Имя и фамилия" value={identity.name} />
        <ReadOnly label="Static ID" value={identity.staticId} mono />
        <p className="m-0 col-span-2 text-xs text-muted-foreground">
          Из вашего ника на сервере EMS. Неверно — поменяйте ник в Discord.
        </p>
      </section>

      {helpers && mode.kind === "new" ? (
        <label className="grid gap-1.5 rounded-xl border bg-card p-5">
          <span className="text-[15px] font-medium">
            Кто из старшего состава помог? <span className="text-ems-foreground">*</span>
          </span>
          <select
            value={helperId}
            onChange={(e) => {
              setHelperId(e.target.value);
              setMessage(null);
            }}
            className={cn(control, "h-10")}
          >
            <option value="">Выберите из списка</option>
            {helpers.map((h) => (
              <option key={h.discordId} value={h.discordId}>
                {h.staticId ? `${h.name} · ${h.staticId}` : h.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">После проверки помощь засчитается ему.</span>
        </label>
      ) : null}

      {visible.map((q, i) => (
        <Question
          key={q.id}
          n={i + 1}
          q={q}
          value={answers[q.id]}
          error={errors[q.id]}
          onChange={(v) => set(q.id, v)}
          points={points.weighted && q.type === "number" && /балл/i.test(q.title) ? points.preliminary : null}
          formId={formId}
          onUploading={(d) => setUploading((n) => n + d)}
        />
      ))}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur md:mx-0 md:px-0">
        <Button type="submit" disabled={pending || uploading > 0}>
          {pending
            ? "Отправляем"
            : uploading
              ? "Ждём загрузки файлов"
              : mode.kind === "new" || mode.kind === "preview"
                ? "Отправить"
                : mode.kind === "resubmit"
                  ? "Вернуть проверяющему"
                  : "Сохранить изменения"}
        </Button>
        {required.length > 1 || points.weighted ? (
          <span className="text-sm tabular-nums">
            {[
              required.length > 1 ? `Заполнено ${filled} из ${required.length}` : null,
              points.weighted ? `баллов пока ${points.preliminary.toLocaleString("ru-RU")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
        {message ? (
          <span role="alert" className="text-sm text-ems-foreground">
            {message}
          </span>
        ) : saved ? (
          <span role="status" className="text-sm text-muted-foreground">
            {saved}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function ReadOnly({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div className="grid gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("text-[15px]", mono && "font-mono", !value && "text-muted-foreground")}>
        {value ?? "нет в нике"}
      </span>
    </div>
  );
}

function Question({
  n,
  q,
  value,
  error,
  onChange,
  points,
  formId,
  onUploading,
}: {
  n: number;
  q: FormQuestion;
  value: unknown;
  error?: string;
  onChange: (v: unknown) => void;
  /** Вопрос о баллах: сколько выходит по приложенным доказательствам; null — не показывать. */
  points: number | null;
  formId: number;
  onUploading: (delta: number) => void;
}) {
  const id = `q-${q.id}`;
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const described = [q.hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;
  const common = { id: `${id}-input`, "aria-invalid": !!error, "aria-describedby": described };
  const str = typeof value === "string" || typeof value === "number" ? String(value) : "";
  const group = q.type === "select" || q.type === "checkboxes";

  let input: React.ReactNode;
  switch (q.type) {
    case "text":
      input = q.multiline ? (
        <textarea
          {...common}
          rows={4}
          maxLength={q.maxLength}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control, "resize-y py-2 leading-relaxed")}
        />
      ) : (
        <input
          {...common}
          maxLength={q.maxLength}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control, "h-10")}
        />
      );
      break;
    case "number":
      input = (
        <input
          {...common}
          inputMode={q.integer ? "numeric" : "decimal"}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control, "h-10 max-w-[200px] font-mono")}
        />
      );
      break;
    case "datetime":
      input = (
        <input
          {...common}
          type={q.mode === "date" ? "date" : q.mode === "time" ? "time" : "datetime-local"}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control, "h-10 max-w-[260px] font-mono")}
        />
      );
      break;
    case "url":
      input = (
        <input
          {...common}
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={str}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control, "h-10 font-mono text-sm")}
        />
      );
      break;
    case "select":
      input = (
        <div className="grid gap-2" role="radiogroup" aria-describedby={described}>
          {q.options.map((o) => (
            <label key={o} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md border px-3">
              <input
                type="radio"
                name={id}
                checked={value === o}
                onChange={() => onChange(o)}
                className="size-4 accent-[var(--color-primary)]"
              />
              <span className="text-[15px]">{o}</span>
            </label>
          ))}
          {value && !q.required ? (
            <button
              type="button"
              onClick={() => onChange("")}
              className="justify-self-start text-sm text-muted-foreground hover:text-foreground"
            >
              Снять выбор
            </button>
          ) : null}
        </div>
      );
      break;
    case "checkboxes": {
      const picked = Array.isArray(value) ? (value as string[]) : [];
      input = (
        <div className="grid gap-2" aria-describedby={described}>
          {q.options.map((o) => (
            <label key={o} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md border px-3">
              <input
                type="checkbox"
                checked={picked.includes(o)}
                onChange={(e) => onChange(e.target.checked ? [...picked, o] : picked.filter((p) => p !== o))}
                className="size-4 accent-[var(--color-primary)]"
              />
              <span className="text-[15px]">{o}</span>
            </label>
          ))}
        </div>
      );
      break;
    }
    case "photo":
    case "video":
      input = (
        <FileField
          q={q}
          value={media(value)}
          update={(fn) => onChange((prev: unknown) => fn(media(prev)))}
          request={(file) => requestUpload(formId, q.id, file)}
          invalid={!!error}
          describedBy={described}
          onUploading={onUploading}
          archives
        />
      );
      break;
  }

  const Label = group || q.type === "photo" || q.type === "video" ? "p" : "label";
  return (
    <section id={id} className="grid gap-2 rounded-xl border bg-card p-5 scroll-mt-20">
      <Label
        {...(Label === "label" ? { htmlFor: `${id}-input` } : {})}
        className="m-0 flex gap-2 text-[15px] font-medium"
      >
        <span className="font-mono text-muted-foreground">{n}.</span>
        <span>
          <RichLine text={q.title} links={false} />
          {q.required ? (
            <span className="text-primary" aria-label="обязательный">
              {" "}
              *
            </span>
          ) : null}
        </span>
      </Label>
      {q.hint ? (
        <div id={hintId}>
          <RichText text={q.hint} className="text-sm text-muted-foreground" />
        </div>
      ) : null}
      {input}
      {points !== null ? (
        <p className="m-0 text-sm text-muted-foreground">
          По приложенным доказательствам: {points.toLocaleString("ru-RU")}.{" "}
          {points > 0 && str !== String(points) ? (
            <button
              type="button"
              onClick={() => onChange(String(points))}
              className="cursor-pointer border-0 bg-transparent p-0 text-sm text-amber-300 hover:underline"
            >
              Подставить
            </button>
          ) : null}
        </p>
      ) : null}
      {error ? (
        <p id={errId} className="m-0 text-sm text-ems-foreground">
          {error}
        </p>
      ) : null}
    </section>
  );
}

// ---------------- Файлы ----------------

const media = (v: unknown): FormMediaAnswer =>
  typeof v === "object" && v !== null && !Array.isArray(v)
    ? { files: (v as FormMediaAnswer).files ?? [], links: (v as FormMediaAnswer).links ?? [] }
    : { files: [], links: [] };

interface Upload {
  id: string;
  /** Порядок выбора: файлы встают в ответ в том порядке, в каком их выбрали, а не как догрузились. */
  seq: number;
  name: string;
  file: File;
  /** Тип для загрузки: у архивов и части файлов браузер его не знает — берём по расширению. */
  type: string;
  archive: boolean;
  progress: number;
  error: string | null;
  preview: string | null;
}

const MEDIA_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

/** Имя для сортировки: у файлов из папки — путь внутри неё. */
const pathOf = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
/** «Скрин 2» раньше «Скрин 10»: по номерам, как в проводнике. */
const byName = (a: File, b: File) =>
  pathOf(a).localeCompare(pathOf(b), "ru", { numeric: true, sensitivity: "base" });

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const filesWord = (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")}`;
/** Первые три имени и «и ещё N». */
const few = (names: string[]) =>
  names.slice(0, 3).join(", ") + (names.length > 3 ? ` и ещё ${names.length - 3}` : "");

let uploadSeq = 0;

/**
 * FileField (дизайн-система): фото или видео в бакет, ссылки, превью, прогресс, повтор. request — где
 * взять ссылку на загрузку (вопрос формы, доказательства взыскания). Можно выбрать сразу много файлов или
 * целую папку; в вопросах формы (`archives`) — ещё и архив, который проверяют целиком.
 */
export function FileField({
  q,
  value,
  update,
  request,
  invalid,
  describedBy,
  onUploading,
  archives = false,
}: {
  q: Extract<FormQuestion, { type: "photo" | "video" }>;
  value: FormMediaAnswer;
  update: (fn: (prev: FormMediaAnswer) => FormMediaAnswer) => void;
  request: (file: { type: string; size: number }) => Promise<UploadTicket>;
  invalid: boolean;
  describedBy?: string;
  onUploading: (delta: number) => void;
  /** Принимать ZIP, RAR, 7z (вопросы формы): сервер выдаёт на них ссылку только там. */
  archives?: boolean;
}) {
  const rules = FORM_MEDIA[q.type];
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const inputId = useId();
  const folderRef = useRef<HTMLInputElement>(null);
  const seqOf = useRef(new Map<string, number>());
  const files = value.files;
  const left = q.maxFiles - files.length - uploads.filter((u) => !u.error).length;
  const failed = uploads.filter((u) => u.error);

  // Выбор папки: атрибута нет в типах React.
  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  const patch = (id: string, p: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...p } : u)));

  const run = async (u: Upload) => {
    onUploading(1);
    patch(u.id, { error: null, progress: 0 });
    try {
      const ticket = await request({ type: u.type, size: u.file.size });
      if (!ticket.ok) throw new Error(ticket.message);
      // Связь оборвалась — ещё две попытки с паузой: на сотне файлов сбой одного не повод начинать заново.
      for (let attempt = 1; ; attempt++) {
        try {
          await putFile(ticket.url, u.file, ticket.contentType, (p) => patch(u.id, { progress: p }));
          break;
        } catch (e) {
          if (attempt >= 3) throw e;
          patch(u.id, { progress: 0 });
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      seqOf.current.set(ticket.key, u.seq);
      if (u.preview) setPreviews((m) => ({ ...m, [ticket.key]: u.preview! }));
      if (u.archive) setNames((m) => ({ ...m, [ticket.key]: u.name }));
      update((v) => {
        const list = [...v.files];
        const at = list.findIndex((k) => (seqOf.current.get(k) ?? -1) > u.seq);
        if (at < 0) list.push(ticket.key);
        else list.splice(at, 0, ticket.key);
        return { ...v, files: list };
      });
      setUploads((list) => list.filter((x) => x.id !== u.id));
    } catch (e) {
      const msg = e instanceof Error && e.message.length > 12 ? e.message : "Не загрузилось";
      patch(u.id, { error: msg });
    } finally {
      onUploading(-1);
    }
  };

  /** Очередь загрузки: не больше трёх файлов сразу. */
  const start = (list: Upload[]) => {
    const queue = [...list];
    const worker = async () => {
      for (let u = queue.shift(); u; u = queue.shift()) await run(u);
    };
    void Promise.all([worker(), worker(), worker()]);
  };

  const add = (raw: File[]) => {
    const sorted = raw.length > 1 ? [...raw].sort(byName) : raw;
    const good: Upload[] = [];
    const skipped: string[] = [];
    const tooBig: string[] = [];
    for (const file of sorted) {
      const ext = file.name.toLowerCase().split(".").pop() ?? "";
      const media = rules.types[file.type] ? file.type : MEDIA_EXT[ext];
      const archive = archives ? archiveTypeOf(file.name) : null;
      const type = media && rules.types[media] ? media : archive;
      if (!type) {
        skipped.push(file.name);
        continue;
      }
      if (file.size > (archive && type === archive ? FORM_ARCHIVE.maxBytes : rules.maxBytes)) {
        tooBig.push(file.name);
        continue;
      }
      const seq = ++uploadSeq;
      good.push({
        id: `upload-${seq}`,
        seq,
        name: pathOf(file),
        file,
        type,
        archive: type === archive,
        progress: 0,
        error: null,
        preview: q.type === "photo" && type !== archive ? URL.createObjectURL(file) : null,
      });
    }
    const room = Math.max(left, 0);
    const picked = good.slice(0, room);
    const notes = [
      good.length > room
        ? `Добавлено ${picked.length} из ${good.length}: в этом вопросе не больше ${q.maxFiles}. Остальное — архивом${q.links ? " или ссылкой" : ""}.`
        : null,
      skipped.length ? `Пропущено ${filesWord(skipped.length)} не того формата: ${few(skipped)}.` : null,
      tooBig.length ? `Слишком большие, не добавлены: ${few(tooBig)}.` : null,
    ].filter(Boolean);
    setNotice(notes.length ? notes.join(" ") : null);
    if (!picked.length) return;
    setUploads((u) => [...u, ...picked]);
    start(picked);
  };

  const retryAll = () => start(failed);

  const removeAll = async () => {
    if (
      !(await confirmAction(`Убрать все файлы этого вопроса (${files.length})?`, {
        action: "Убрать все",
        danger: true,
      }))
    )
      return;
    update((v) => ({ ...v, files: [] }));
  };

  const addLink = (raw = link) => {
    const l = raw.trim();
    if (!/^https:\/\/\S+$/i.test(l)) return;
    update((v) => ({ ...v, links: [...new Set([...v.links, l])] }));
    setLink("");
  };

  const { zone, over } = useFileDrop(add, left <= 0);
  const Icon = q.type === "video" ? FilmIcon : UploadIcon;
  const archiveCount = files.filter((f) => FORM_ARCHIVE_KEY.test(f)).length;
  const pickClass =
    "inline-flex h-9 cursor-pointer items-center gap-2 rounded-sm bg-secondary px-3 text-sm text-secondary-foreground hover:bg-ink-700";
  return (
    <div {...zone} className="grid gap-3" aria-describedby={describedBy}>
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-input bg-ink-900 px-3 py-2.5",
          over && "border-solid border-primary",
          invalid && "border-ems-foreground",
        )}
      >
        <div className="relative flex flex-wrap gap-2">
          <label
            htmlFor={inputId}
            aria-disabled={left <= 0}
            className={cn(pickClass, left <= 0 && "pointer-events-none opacity-50")}
          >
            <Icon aria-hidden className="size-4" strokeWidth={1.75} />
            {left <= 0 ? `Уже ${q.maxFiles} — больше нельзя` : "Выбрать файлы"}
          </label>
          <input
            id={inputId}
            type="file"
            multiple
            accept={[
              ...Object.keys(rules.types),
              ...(archives ? [".zip", ".rar", ".7z", ...Object.keys(FORM_ARCHIVE.types)] : []),
            ].join(",")}
            className="sr-only"
            disabled={left <= 0}
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {/* Папку выбирают на компьютере; на телефоне такого окна нет. Только доказательства в отчётах:
              скрину отпуска или взыскания папка ни к чему. */}
          {archives ? (
            <label
              className={cn(
                pickClass,
                "pointer-coarse:hidden",
                left <= 0 && "pointer-events-none opacity-50",
              )}
            >
              <FolderOpenIcon aria-hidden className="size-4" strokeWidth={1.75} />
              Папку целиком
              <input
                ref={folderRef}
                type="file"
                multiple
                className="sr-only"
                disabled={left <= 0}
                onChange={(e) => {
                  add([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
            </label>
          ) : null}
        </div>
        <span className="grid min-w-0 flex-1 basis-40 text-xs text-muted-foreground">
          {/* Телефону перетаскивание и Ctrl+V не нужны. */}
          <span className="pointer-coarse:hidden">
            {over
              ? "Отпустите, чтобы добавить"
              : `Можно перетащить сюда файлы${archives ? " или папку" : ""}, вставить через Ctrl+V`}
          </span>
          <span>
            {rules.label}
            {archives ? `; или ${FORM_ARCHIVE.label}` : ""}
          </span>
        </span>
      </div>

      <p className="m-0 flex flex-wrap items-center gap-x-3 font-mono text-xs text-muted-foreground">
        <span>
          {q.type === "video" ? "Видео" : "Фото"} {files.length - archiveCount} / {q.maxFiles}
          {archiveCount ? ` · Архивов ${archiveCount}` : ""}
          {uploads.length - failed.length ? ` · загружается ${uploads.length - failed.length}` : ""}
          {q.links ? ` · Ссылок ${value.links.length} · достаточно чего-то одного` : ""}
        </span>
        {files.length > 6 ? (
          <button
            type="button"
            onClick={() => void removeAll()}
            className="cursor-pointer border-0 bg-transparent p-0 font-sans text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Убрать все
          </button>
        ) : null}
      </p>

      {notice ? (
        <p role="status" className="m-0 text-sm text-amber-300">
          {notice}
        </p>
      ) : null}
      {failed.length ? (
        <p
          role="alert"
          className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ems-foreground"
        >
          Не загрузилось: {filesWord(failed.length)} — в заявку они не попадут.
          <button
            type="button"
            onClick={retryAll}
            className="cursor-pointer border-0 bg-transparent p-0 text-amber-300 hover:underline"
          >
            Повторить все
          </button>
          <button
            type="button"
            onClick={() => setUploads((l) => l.filter((x) => !x.error))}
            className="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground hover:underline"
          >
            Убрать
          </button>
        </p>
      ) : null}

      {files.length || uploads.length ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 p-0">
          {files.map((key, n) => (
            <li key={key} className="relative aspect-square overflow-hidden rounded-md border bg-muted">
              {FORM_ARCHIVE_KEY.test(key) ? (
                <span className="grid size-full content-center justify-items-center gap-1 p-2 text-center text-muted-foreground">
                  <FileArchiveIcon className="size-6" strokeWidth={1.5} />
                  <span className="line-clamp-2 text-[11px] break-all">{names[key] ?? "Архив"}</span>
                </span>
              ) : q.type === "photo" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previews[key] ?? `/media/${key}`}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
              ) : (
                <span className="grid size-full place-items-center text-muted-foreground">
                  <FilmIcon className="size-6" strokeWidth={1.5} />
                </span>
              )}
              <span className="absolute bottom-1 left-1 rounded-sm bg-ink-900/80 px-1 font-mono text-[10px] text-muted-foreground">
                {n + 1}
              </span>
              <button
                type="button"
                aria-label="Убрать файл"
                onClick={() => update((v) => ({ ...v, files: v.files.filter((f) => f !== key) }))}
                className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-ink-900/80 text-foreground hover:bg-ink-900"
              >
                <XIcon className="size-4" />
              </button>
            </li>
          ))}
          {uploads.map((u) => (
            <li
              key={u.id}
              className={cn(
                "relative grid aspect-square place-items-center overflow-hidden rounded-md border bg-muted text-center",
                u.error && "border-ems-foreground",
              )}
            >
              {u.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={u.preview} alt="" className="absolute inset-0 size-full object-cover opacity-40" />
              ) : u.archive ? (
                <FileArchiveIcon className="absolute top-2 size-5 text-muted-foreground" strokeWidth={1.5} />
              ) : null}
              <span className="relative line-clamp-2 px-2 text-[11px] break-all">{u.error ?? u.name}</span>
              {u.error ? (
                <span className="absolute right-1 bottom-1 flex gap-1">
                  <button
                    type="button"
                    aria-label="Повторить"
                    onClick={() => void run(u)}
                    className="grid size-7 place-items-center rounded-full bg-ink-900/80"
                  >
                    <RotateCwIcon className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Убрать"
                    onClick={() => setUploads((l) => l.filter((x) => x.id !== u.id))}
                    className="grid size-7 place-items-center rounded-full bg-ink-900/80"
                  >
                    <XIcon className="size-4" />
                  </button>
                </span>
              ) : (
                <span className="absolute inset-x-0 bottom-0 h-1 bg-ink-700">
                  <span
                    className="block h-full bg-primary"
                    style={{ width: `${Math.round(u.progress * 100)}%` }}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {q.links ? (
        <div className="grid gap-2">
          {value.links.map((l) => (
            <div key={l} className="flex items-center gap-2 rounded-md border px-3 py-1.5">
              <LinkIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{l}</span>
              <button
                type="button"
                aria-label="Убрать ссылку"
                onClick={() => update((v) => ({ ...v, links: v.links.filter((x) => x !== l) }))}
                className="grid size-7 place-items-center text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              aria-label="Ссылка на доказательство"
              placeholder="https://… — папка, альбом или видео"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              // Ссылка добавляется сама: вставили адрес или ушли из поля, не нажав «Добавить ссылку».
              onPaste={(e) => {
                const l = e.clipboardData.getData("text").trim();
                if (link.trim() || !/^https:\/\/\S+$/i.test(l)) return;
                e.preventDefault();
                addLink(l);
              }}
              onBlur={() => addLink()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLink();
                }
              }}
              className={cn(control, "h-9 font-mono text-sm")}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => addLink()}
              disabled={!/^https:\/\/\S+$/i.test(link.trim())}
            >
              Добавить ссылку
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
