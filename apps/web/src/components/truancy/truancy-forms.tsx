"use client";

import {
  type FormMediaAnswer,
  formatTruancyTime,
  parseTruancyStart,
  TRUANCY_LIMITS,
  TRUANCY_PHASE_TITLE,
  truancyPhase,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useEffect, useState, useTransition } from "react";
import { control, EMPTY_EVIDENCE, EvidenceField, mergeEvidence, Result } from "@/components/work/fields";
import type { TruancyResult } from "@/lib/truancy-actions";

const MIN = 60_000;

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<TruancyResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<TruancyResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { result, pending, run };
}

/** Текущее время, раз в секунду: фаза проверки меняется без перезагрузки страницы. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

const label = "text-sm font-medium";
const PHASE_TONE: Record<string, string> = {
  waiting: "text-amber-300",
  active: "text-success",
  overdue: "text-ems-foreground",
  review: "text-amber-300",
  approved: "text-success",
  rejected: "text-ems-foreground",
  cancelled: "text-muted-foreground",
};

export function PhaseBadge({ phase }: { phase: keyof typeof TRUANCY_PHASE_TITLE }) {
  return <span className={cn("text-sm font-medium", PHASE_TONE[phase])}>{TRUANCY_PHASE_TITLE[phase]}</span>;
}

export function PointList({ points }: { points: string[] }) {
  return (
    <ol className="m-0 grid gap-0.5 pl-5 text-sm">
      {points.map((p, i) => (
        <li key={`${i}-${p}`}>{p}</li>
      ))}
    </ol>
  );
}

// ---------------- Бронь ----------------

export interface RouteOption {
  id: number;
  number: number;
  points: string[];
}

/** Форма бронирования: имя и Static из профиля, маршрут, время начала; конец — +30 минут. */
export function BookingForm({
  routes,
  name,
  staticId,
  book,
}: {
  routes: RouteOption[];
  name: string;
  staticId: string | null;
  book: (raw: unknown) => Promise<TruancyResult>;
}) {
  const { result, pending, run } = useRun();
  const now = useNow();
  const [routeId, setRouteId] = useState(routes[0] ? String(routes[0].id) : "");
  const [time, setTime] = useState("");
  const route = routes.find((r) => String(r.id) === routeId);
  const start = time ? parseTruancyStart(time, new Date(now)) : null;
  const end = start ? new Date(start.getTime() + TRUANCY_LIMITS.duration * MIN) : null;
  if (!routes.length) return <p className="m-0 text-sm text-muted-foreground">Маршрутов пока нет.</p>;
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className={label}>Имя и фамилия</span>
          <input value={name} readOnly className={cn(control, "bg-muted")} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Статик</span>
          <input value={staticId ?? "—"} readOnly className={cn(control, "bg-muted font-mono")} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Номер маршрута</span>
          <select value={routeId} onChange={(e) => setRouteId(e.target.value)} className={control}>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                №{r.number}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5">
            <span className={label}>Начало, МСК</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={cn(control, "font-mono")}
            />
          </label>
          <label className="grid gap-1.5">
            <span className={label}>Окончание</span>
            <input
              value={end ? formatTruancyTime(end) : "—"}
              readOnly
              className={cn(control, "bg-muted font-mono")}
            />
          </label>
        </div>
      </div>
      {route ? (
        <div className="grid gap-1">
          <span className={label}>Точки маршрута</span>
          <PointList points={route.points} />
        </div>
      ) : null}
      <p className="m-0 text-xs text-muted-foreground">
        Бронь — за 1 минуту … 2 часа до начала, проверка длится {TRUANCY_LIMITS.duration} минут. КД от начала:
        свои проверки — раз в 30 минут, тот же маршрут — раз в 120 минут, маршрут разными сотрудниками — раз в
        60 минут. Одновременно — не больше двух броней.
      </p>
      <div>
        <Button
          type="button"
          disabled={pending || !route || !time}
          onClick={() => run(() => book({ routeId, time }))}
        >
          Забронировать маршрут
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

// ---------------- Своя проверка ----------------

export interface LiveCheckValue {
  id: number;
  routeNumber: number;
  points: string[];
  startsAt: number;
  status: string;
  finishedAt: number | null;
  rejectReason: string | null;
  statics: string;
  comment: string;
  evidence: FormMediaAnswer;
}

/**
 * Своя проверка: ждёт — отсчёт до начала; с началом сама переходит в проведение (таймер, отчёт);
 * просрочена — отчёт по-прежнему можно отправить; отклонена — исправить и отправить снова.
 */
export function LiveCheck({
  check,
  cancel,
  submit,
}: {
  check: LiveCheckValue;
  cancel: () => Promise<TruancyResult>;
  submit: (raw: unknown) => Promise<TruancyResult>;
}) {
  const now = useNow();
  const { result, pending, run } = useRun();
  const [sure, setSure] = useState(false);
  const startsAt = new Date(check.startsAt);
  const phase = truancyPhase({ status: check.status, startsAt }, new Date(now));
  const end = check.startsAt + TRUANCY_LIMITS.duration * MIN;
  const booked = check.status === "booked";
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-display text-lg font-semibold">Маршрут №{check.routeNumber}</span>
        <span className="font-mono text-sm">
          {formatTruancyTime(startsAt)}–{formatTruancyTime(new Date(end))} МСК
        </span>
        <PhaseBadge phase={phase} />
        {phase === "waiting" ? (
          <span className="font-mono text-sm text-muted-foreground">
            начало через {clock(check.startsAt - now)}
          </span>
        ) : phase === "active" ? (
          <span className="font-mono text-sm text-success">осталось {clock(end - now)}</span>
        ) : null}
      </div>
      <PointList points={check.points} />
      {phase === "overdue" ? (
        <p className="m-0 text-sm text-ems-foreground">
          30 минут прошло: слот брони освобождён. Отчёт ещё можно отправить — конец проверки останется
          {` ${formatTruancyTime(new Date(end))}`}.
        </p>
      ) : null}
      {check.status === "rejected" && check.rejectReason ? (
        <p className="m-0 text-sm">
          <span className="text-ems-foreground">Отклонено: </span>
          {check.rejectReason}
        </p>
      ) : null}
      {(booked && phase !== "waiting") || check.status === "rejected" ? (
        <ReportForm check={check} submit={submit} />
      ) : null}
      {booked ? (
        <div className="flex flex-wrap gap-2">
          {sure ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => run(cancel)}
              >
                Да, отменить
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setSure(false)}
              >
                Не отменять
              </Button>
              <span className="self-center text-xs text-muted-foreground">
                {phase === "waiting" ? "До начала: КД не останется." : "После начала: КД сохранится."}
              </span>
            </>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => setSure(true)}>
              Отменить проверку
            </Button>
          )}
        </div>
      ) : null}
      <Result result={result} />
    </div>
  );
}

/** Отчёт: доказательства (скриншоты или ссылки) и Static прогульщиков. */
function ReportForm({
  check,
  submit,
}: {
  check: LiveCheckValue;
  submit: (raw: unknown) => Promise<TruancyResult>;
}) {
  const { result, pending, run } = useRun();
  const [photos, setPhotos] = useState<FormMediaAnswer>(() => ({
    files: check.evidence.files.filter((f) => !/\.(mp4|webm|mov)$/.test(f)),
    links: check.evidence.links,
  }));
  const [videos, setVideos] = useState<FormMediaAnswer>(() => ({
    files: check.evidence.files.filter((f) => /\.(mp4|webm|mov)$/.test(f)),
    links: [],
  }));
  const [statics, setStatics] = useState(check.statics);
  const [comment, setComment] = useState(check.comment);
  const [uploading, setUploading] = useState(0);
  return (
    <div className="grid gap-3 rounded-lg border bg-muted p-4">
      <EvidenceField
        photos={photos}
        videos={videos.files.length ? videos : EMPTY_EVIDENCE}
        setPhotos={(fn) => setPhotos((v) => fn(v))}
        setVideos={(fn) => setVideos((v) => fn(v))}
        onUploading={(d) => setUploading((n) => n + d)}
      />
      <label className="grid gap-1.5">
        <span className={label}>Статики выявленных прогульщиков</span>
        <input
          value={statics}
          onChange={(e) => setStatics(e.target.value)}
          placeholder="Через пробел или запятую; пусто — не выявлены"
          className={cn(control, "font-mono")}
        />
      </label>
      <label className="grid gap-1.5">
        <span className={label}>Комментарий</span>
        <textarea
          rows={2}
          value={comment}
          maxLength={TRUANCY_LIMITS.comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Необязательно"
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending || uploading > 0}
          onClick={() => run(() => submit({ evidence: mergeEvidence(photos, videos), statics, comment }))}
        >
          {check.status === "rejected" ? "Отправить исправленный отчёт" : "Отправить отчёт"}
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

// ---------------- Решение ----------------

/** Одобрить или отклонить (с причиной). override — смена решения в архиве. */
export function DecisionForm({
  decide,
  approveLabel = "Одобрить",
  rejectLabel = "Отклонить",
  allowApprove = true,
  allowReject = true,
}: {
  decide: (approve: boolean, reason: string) => Promise<TruancyResult>;
  approveLabel?: string;
  rejectLabel?: string;
  allowApprove?: boolean;
  allowReject?: boolean;
}) {
  const { result, pending, run } = useRun();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="grid gap-2">
      {rejecting ? (
        <textarea
          rows={2}
          value={reason}
          maxLength={TRUANCY_LIMITS.reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Причина отклонения — придёт автору в личные сообщения"
          className={cn(control, "h-auto resize-y py-2")}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {allowApprove && !rejecting ? (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(() => decide(true, ""))}>
            {approveLabel}
          </Button>
        ) : null}
        {allowReject ? (
          rejecting ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending || !reason.trim()}
                onClick={() => run(() => decide(false, reason))}
              >
                {rejectLabel}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>
                Не отклонять
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" variant="secondary" onClick={() => setRejecting(true)}>
              {rejectLabel}
            </Button>
          )
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}

// ---------------- Маршруты и настройки ----------------

/** Маршрут: номер и точки (по строке на точку). */
export function RouteForm({
  initial,
  save,
  remove,
  onDone,
}: {
  initial: RouteOption | null;
  save: (raw: unknown) => Promise<TruancyResult>;
  remove?: () => Promise<TruancyResult>;
  onDone?: () => void;
}) {
  const { result, pending, run } = useRun();
  const [number, setNumber] = useState(initial ? String(initial.number) : "");
  const [points, setPoints] = useState(initial?.points.join("\n") ?? "");
  const [sure, setSure] = useState(false);
  return (
    <div className="grid gap-3">
      <label className="grid max-w-40 gap-1.5">
        <span className={label}>Номер маршрута</span>
        <input
          inputMode="numeric"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          className={cn(control, "font-mono")}
        />
      </label>
      <label className="grid gap-1.5">
        <span className={label}>Точки проверки — по одной на строку</span>
        <textarea
          rows={5}
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => run(() => save({ number, points }), onDone)}
        >
          {initial ? "Сохранить" : "Добавить маршрут"}
        </Button>
        {remove ? (
          sure ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => run(remove, onDone)}
              >
                Да, удалить
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setSure(false)}>
                Не удалять
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => setSure(true)}>
              Удалить маршрут
            </Button>
          )
        ) : null}
        {onDone ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Закрыть
          </Button>
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}

/** Строка маршрута с кнопкой «Редактировать маршрут». */
export function RouteEdit({
  children,
  ...props
}: Omit<Parameters<typeof RouteForm>[0], "onDone"> & { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="grid min-w-0 flex-1 gap-1">{children}</div>
        {!open ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
            Редактировать маршрут
          </Button>
        ) : null}
      </div>
      {open ? <RouteForm {...props} onDone={() => setOpen(false)} /> : null}
    </div>
  );
}

export function RouteAdd({ save }: { save: (raw: unknown) => Promise<TruancyResult> }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <div>
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          Добавить маршрут
        </Button>
      </div>
    );
  return (
    <div className="rounded-lg border bg-muted p-4">
      <RouteForm initial={null} save={save} onDone={() => setOpen(false)} />
    </div>
  );
}

/** Настройки: канал «Проверка на прогулы», статья устава за прогул, пояснение. */
export function RulesForm({
  initial,
  channels,
  save,
}: {
  initial: { channelId: string | null; article: string; note: string };
  channels: { channelId: string; name: string; parentName: string | null }[];
  save: (raw: unknown) => Promise<TruancyResult>;
}) {
  const { result, pending, run } = useRun();
  const [channelId, setChannelId] = useState(initial.channelId ?? "");
  const [article, setArticle] = useState(initial.article);
  const [note, setNote] = useState(initial.note);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className={label}>Канал «Проверка на прогулы»</span>
          <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={control}>
            <option value="">Не публиковать</option>
            {initial.channelId && !channels.some((c) => c.channelId === initial.channelId) ? (
              <option value={initial.channelId}>канал {initial.channelId} (нет на сервере)</option>
            ) : null}
            {channels.map((c) => (
              <option key={c.channelId} value={c.channelId}>
                #{c.name}
                {c.parentName ? ` · ${c.parentName}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Статья устава за прогул</span>
          <input
            value={article}
            onChange={(e) => setArticle(e.target.value)}
            placeholder="Например, 5.2 В.У."
            className={cn(control, "font-mono")}
          />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className={label}>Пояснение над формой</span>
        <textarea
          rows={2}
          value={note}
          maxLength={TRUANCY_LIMITS.note}
          onChange={(e) => setNote(e.target.value)}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => run(() => save({ channelId: channelId || null, article, note }))}
        >
          Сохранить настройки
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
