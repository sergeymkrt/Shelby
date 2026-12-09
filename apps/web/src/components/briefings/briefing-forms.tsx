"use client";

import {
  BRIEFING_LIMITS,
  EMS_DEPARTMENTS,
  type EmsDepartment,
  type FormMediaAnswer,
  type FormQuestion,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { FileField } from "@/components/forms/form-fill";
import { control, Result } from "@/components/work/fields";
import { requestEvidenceUpload } from "@/lib/punishment-actions";

type Action = (raw: unknown) => Promise<{ ok: boolean; message: string; id?: number }>;
type Done = { ok: boolean; message: string } | null;

const label = "grid gap-1.5";
const caption = "text-sm font-medium";
const hint = "m-0 text-xs text-muted-foreground";

/** Создать брифинг: отделы из доступных, время начала (МСК), место, с отчётом или без. */
export function BriefingCreateForm({
  departments,
  approvalForMany,
  defaultLocation,
  defaultStart,
  create,
}: {
  departments: EmsDepartment[];
  approvalForMany: boolean;
  defaultLocation: string;
  defaultStart: string;
  create: Action;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<EmsDepartment[]>(departments.length === 1 ? departments : []);
  const [startsAt, setStartsAt] = useState(defaultStart);
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [withReport, setWithReport] = useState(true);
  const [result, setResult] = useState<Done>(null);
  const [pending, start] = useTransition();

  const all =
    departments.length === EMS_DEPARTMENTS.length && EMS_DEPARTMENTS.every((d) => chosen.includes(d));
  const toggle = (d: EmsDepartment) =>
    setChosen((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]));
  const submit = () =>
    start(async () => {
      const r = await create({ departments: chosen, startsAt, location, note, withReport });
      setResult(r);
      if (r.ok && r.id) router.push(`/ems/briefings/${r.id}`);
    });

  return (
    <div className="grid max-w-2xl gap-4 rounded-xl border bg-card p-5">
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className={caption}>Для каких отделов</legend>
        <div className="flex flex-wrap gap-2">
          {departments.length === EMS_DEPARTMENTS.length ? (
            <label
              className={cn(
                "flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
                all ? "border-primary/60 bg-primary/10" : "bg-card",
              )}
            >
              <input
                type="checkbox"
                checked={all}
                onChange={() => setChosen(all ? [] : [...departments])}
                className="size-4 shrink-0 accent-[var(--color-primary)]"
              />
              Все отделы
            </label>
          ) : null}
          {departments.map((d) => (
            <label
              key={d}
              className={cn(
                "flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
                chosen.includes(d) ? "border-primary/60 bg-primary/10" : "bg-card",
              )}
            >
              <input
                type="checkbox"
                checked={chosen.includes(d)}
                onChange={() => toggle(d)}
                className="size-4 shrink-0 accent-[var(--color-primary)]"
              />
              {d}
            </label>
          ))}
        </div>
        {all ? <p className={hint}>В объявлении — роль всех сотрудников EMS вместо ролей отделов.</p> : null}
        {approvalForMany ? (
          <p className={hint}>
            Брифинг для нескольких отделов уходит на согласование старшему составу HAD или руководству.
          </p>
        ) : null}
      </fieldset>
      <label className={label}>
        <span className={caption}>Начало, МСК</span>
        <input
          type="datetime-local"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
          className={cn(control, "max-w-64")}
        />
        <span className={hint}>
          Не раньше чем за {BRIEFING_LIMITS.announceMaxMinutes} и не позднее чем за{" "}
          {BRIEFING_LIMITS.announceMinMinutes} минут до начала. Брифинг длится не больше{" "}
          {BRIEFING_LIMITS.maxMinutes} минут, завершает его проводящий.
        </span>
      </label>
      <label className={label}>
        <span className={caption}>Место</span>
        <input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder={defaultLocation}
          maxLength={BRIEFING_LIMITS.location}
          className={control}
        />
        <span className={hint}>Пусто — «{defaultLocation}».</span>
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={withReport}
          onChange={(e) => setWithReport(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
        />
        <span>
          С отчётом: после брифинга тем, кто был, придёт запрос отчёта о работе (ПМП или больница) за период
          до часа. Сдать — за 30 минут, позже не принимается.
        </span>
      </label>
      <label className={label}>
        <span className={caption}>Комментарий (необязательно)</span>
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={BRIEFING_LIMITS.note}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={pending}>
          Объявить брифинг
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Статья устава за неявку и место по умолчанию (CD/DCD). */
export function BriefingRulesForm({
  article,
  location,
  save,
}: {
  article: string;
  location: string;
  save: Action;
}) {
  const router = useRouter();
  const [a, setA] = useState(article);
  const [l, setL] = useState(location);
  const [result, setResult] = useState<Done>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid max-w-2xl gap-3 rounded-xl border bg-card p-5">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className={label}>
          <span className={caption}>Статья устава</span>
          <input
            value={a}
            onChange={(e) => setA(e.target.value)}
            maxLength={BRIEFING_LIMITS.article}
            className={control}
          />
        </label>
        <label className={label}>
          <span className={caption}>Место по умолчанию</span>
          <input
            value={l}
            onChange={(e) => setL(e.target.value)}
            maxLength={BRIEFING_LIMITS.location}
            className={control}
          />
        </label>
      </div>
      <p className={hint}>Статья — в выговоре за неявку. Канал объявлений — в «Discord» администрирования.</p>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await save({ article: a, location: l });
              setResult(r);
              if (r.ok) router.refresh();
            })
          }
        >
          Сохранить
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Согласовать брифинг на несколько отделов: с комментарием или без. */
export function BriefingDecision({ approve, reject }: { approve: Action; reject: Action }) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [result, setResult] = useState<Done>(null);
  const [pending, start] = useTransition();
  const run = (fn: Action) =>
    start(async () => {
      const r = await fn(comment);
      setResult(r);
      if (r.ok) router.refresh();
    });
  return (
    <div className="grid gap-3">
      <label className={label}>
        <span className={caption}>Комментарий (необязательно)</span>
        <input
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={BRIEFING_LIMITS.comment}
          className={control}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => run(approve)} disabled={pending}>
          Согласовать
        </Button>
        <Button type="button" variant="outline" onClick={() => run(reject)} disabled={pending}>
          Отклонить
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

const SHOT_Q = {
  id: "shots",
  title: "Скриншоты",
  hint: "",
  required: false,
  showIf: null,
  type: "photo",
  maxFiles: BRIEFING_LIMITS.photos,
  links: false,
  weight: null,
} satisfies FormQuestion;

const asAnswer = (files: string[]): FormMediaAnswer => ({ files, links: [] });

/**
 * Ход брифинга: скриншоты планшета и строя (сохраняются сразу), затем завершение — кто был, кто в онлайне,
 * период отчёта. Отменить можно до завершения.
 */
export function BriefingRun({
  media,
  running,
  withReport,
  defaultPeriod,
  saveMedia,
  finish,
  cancel,
}: {
  media: { tablet: string[]; formation: string[] };
  running: boolean;
  withReport: boolean;
  defaultPeriod: { from: string; to: string };
  saveMedia: Action;
  finish: Action;
  cancel: () => Promise<{ ok: boolean; message: string }>;
}) {
  const router = useRouter();
  const [tablet, setTablet] = useState<FormMediaAnswer>(asAnswer(media.tablet));
  const [formation, setFormation] = useState<FormMediaAnswer>(asAnswer(media.formation));
  const [uploading, setUploading] = useState(0);
  const [present, setPresent] = useState("");
  const [online, setOnline] = useState("");
  const [from, setFrom] = useState(defaultPeriod.from);
  const [to, setTo] = useState(defaultPeriod.to);
  const [result, setResult] = useState<Done>(null);
  const [pending, start] = useTransition();
  const shots = { tablet: tablet.files, formation: formation.files };

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) router.refresh();
    });
  const onFinish = async () => {
    const absent = online.split(/[\s,;]+/).filter((s) => s && !present.split(/[\s,;]+/).includes(s)).length;
    const ok = await confirmAction(
      absent
        ? `Завершить брифинг? Не пришли ${absent}: каждому из отделов брифинга — проект выговора на одобрение.`
        : "Завершить брифинг?",
      { action: "Завершить" },
    );
    if (ok) run(() => finish({ present, online, periodFrom: from, periodTo: to, media: shots }));
  };

  return (
    <div className="grid gap-5">
      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-base font-semibold">Скриншоты</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={cn(label, "content-start")}>
            <span className={caption}>Планшет: кто в онлайне</span>
            <FileField
              q={SHOT_Q}
              value={tablet}
              update={(fn) => setTablet((v) => fn(v))}
              request={(file) => requestEvidenceUpload("photo", file)}
              invalid={false}
              onUploading={(d) => setUploading((n) => n + d)}
            />
          </div>
          <div className={cn(label, "content-start")}>
            <span className={caption}>Строй</span>
            <FileField
              q={SHOT_Q}
              value={formation}
              update={(fn) => setFormation((v) => fn(v))}
              request={(file) => requestEvidenceUpload("photo", file)}
              invalid={false}
              onUploading={(d) => setUploading((n) => n + d)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending || uploading > 0}
            onClick={() => run(() => saveMedia(shots))}
          >
            Сохранить скриншоты
          </Button>
          {uploading > 0 ? <span className="text-sm text-muted-foreground">Загружаются файлы…</span> : null}
        </div>
      </section>

      {running ? (
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <h2 className="m-0 font-display text-base font-semibold">Завершить брифинг</h2>
          <label className={label}>
            <span className={caption}>Static ID на брифинге</span>
            <textarea
              rows={2}
              value={present}
              onChange={(e) => setPresent(e.target.value)}
              placeholder="12345 23456 34567"
              className={cn(control, "h-auto resize-y py-2 font-mono")}
            />
          </label>
          <label className={label}>
            <span className={caption}>Static ID в онлайне (по планшету)</span>
            <textarea
              rows={2}
              value={online}
              onChange={(e) => setOnline(e.target.value)}
              placeholder="12345 23456 34567 45678"
              className={cn(control, "h-auto resize-y py-2 font-mono")}
            />
            <span className={hint}>
              Через пробел. Кто в онлайне, из отделов брифинга, но не на брифинге — получит проект выговора от
              вас; одобряет старший состав HAD или руководство.
            </span>
          </label>
          {withReport ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>
                <span className={caption}>Отчёт за период: с, МСК</span>
                <input
                  type="datetime-local"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className={control}
                />
              </label>
              <label className={label}>
                <span className={caption}>по, МСК</span>
                <input
                  type="datetime-local"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className={control}
                />
              </label>
              <p className={cn(hint, "sm:col-span-2")}>
                Не больше часа. Отчёт сдают за 30 минут после завершения — позже он не принимается.
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={onFinish} disabled={pending || uploading > 0}>
              Завершить брифинг
            </Button>
          </div>
        </section>
      ) : null}

      <div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={async () => {
            if (
              await confirmAction("Отменить брифинг?", {
                action: "Отменить брифинг",
                cancel: "Не отменять",
                danger: true,
              })
            )
              run(cancel);
          }}
        >
          Отменить брифинг
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
