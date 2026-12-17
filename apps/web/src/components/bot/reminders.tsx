"use client";

import {
  CONTRACT_REMINDER_VARS,
  type ContractReminders,
  REMINDER_KIND_LABELS,
  REMINDER_KINDS,
  type ReminderKind,
  WEEKDAY_LABELS,
} from "@shelby/core";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EmbedPreview } from "@/components/discord/embed-preview";
import { ChipsSelect, type ChipOption } from "@/components/family/automod-input";
import { ColorInput } from "@/components/family/notify-input";
import type { ReminderItem } from "@/lib/bot-panel";
import {
  removeReminder,
  type ReminderResult,
  saveContractReminders,
  saveReminder,
  sendReminderNow,
  toggleReminder,
} from "@/lib/reminder-actions";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";
const label = "grid gap-1.5 text-sm font-medium";

const hexToInt = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : 0x5865f2);

function when(iso: string | null, tz: string): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: tz,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Сейчас в поясе сервера, «YYYY-MM-DDTHH:MM» — для поля даты по умолчанию. */
function nowLocal(tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(Date.now() + 3_600_000))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
}

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ReminderResult | null>(null);
  const run = (fn: () => Promise<ReminderResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { pending, result, run, setResult };
}

function Status({ result }: { result: ReminderResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
      {result.message}
    </p>
  );
}

interface Options {
  channels: ChipOption[];
  roles: ChipOption[];
  members: ChipOption[];
}

/** Вкладка «Напоминания»: список, редактор и напоминания о контрактах. */
export function Reminders({
  items,
  contract,
  timezone,
  reportChannel,
  ...options
}: Options & {
  items: ReminderItem[];
  contract: ContractReminders;
  timezone: string;
  reportChannel: string | null;
}) {
  const [editing, setEditing] = useState<ReminderItem | "new" | null>(null);
  return (
    <div className="grid gap-6">
      <section className="grid gap-3" aria-labelledby="reminders-head">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="reminders-head" className="m-0 font-display text-lg font-semibold">
            Напоминания по расписанию
          </h2>
          {editing ? null : <Button onClick={() => setEditing("new")}>Новое напоминание</Button>}
        </div>
        <p className="m-0 text-sm text-muted-foreground">
          Время — в поясе сервера ({timezone}, меняется во вкладке «Общие»). Бот проверяет раз в 30 секунд;
          пропущенное больше чем на час не отправляется.
        </p>
        {editing ? (
          <ReminderEditor
            key={editing === "new" ? "new" : editing.id}
            item={editing === "new" ? null : editing}
            timezone={timezone}
            onClose={() => setEditing(null)}
            {...options}
          />
        ) : null}
        {items.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {items.map((r) => (
              <ReminderRow
                key={r.id}
                item={r}
                timezone={timezone}
                onEdit={() => setEditing(r)}
                channels={options.channels}
                members={options.members}
              />
            ))}
          </ul>
        ) : editing ? null : (
          <p className="m-0 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
            Напоминаний пока нет.
          </p>
        )}
      </section>
      <ContractRemindersForm initial={contract} reportChannel={reportChannel} channels={options.channels} />
    </div>
  );
}

function ReminderRow({
  item,
  timezone,
  onEdit,
  channels,
  members,
}: {
  item: ReminderItem;
  timezone: string;
  onEdit: () => void;
  channels: ChipOption[];
  members: ChipOption[];
}) {
  const { pending, result, run } = useAction();
  const where =
    item.target === "dm"
      ? `ЛС: ${members.find((m) => m.id === item.userId)?.label ?? item.userId}`
      : (channels.find((c) => c.id === item.channelId)?.label ?? `канал ${item.channelId}`);
  return (
    <li className="grid gap-2 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <span className="font-medium">
            {item.title}{" "}
            <span
              className={`ml-1 rounded-full px-2 py-0.5 text-xs ${item.enabled ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}
            >
              {item.enabled ? "включено" : "выключено"}
            </span>
          </span>
          <span className="text-sm text-muted-foreground">
            {item.scheduleText} · {where}
          </span>
          <span className="text-sm text-muted-foreground">
            Следующее: {item.enabled ? when(item.nextAt, timezone) : "—"} · Отправлено: {item.sentCount}
            {item.lastSentAt ? ` (последнее ${when(item.lastSentAt, timezone)})` : ""}
          </span>
          {item.lastError ? <span className="text-sm text-destructive">Ошибка: {item.lastError}</span> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={pending} onClick={onEdit}>
            Изменить
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => run(() => toggleReminder(item.id, !item.enabled))}
          >
            {item.enabled ? "Выключить" : "Включить"}
          </Button>
          {item.enabled ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run(() => sendReminderNow(item.id))}
            >
              Отправить сейчас
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Удалить напоминание «${item.title}»?`)) run(() => removeReminder(item.id));
            }}
          >
            Удалить
          </Button>
        </div>
      </div>
      <Status result={result} />
    </li>
  );
}

function ReminderEditor({
  item,
  timezone,
  onClose,
  channels,
  roles,
  members,
}: Options & { item: ReminderItem | null; timezone: string; onClose: () => void }) {
  const { pending, result, run } = useAction();
  const s = item?.schedule;
  const [title, setTitle] = useState(item?.title ?? "");
  const [text, setText] = useState(item?.text ?? "");
  const [color, setColor] = useState(item?.color ?? "");
  const [target, setTarget] = useState<"channel" | "dm">(item?.target ?? "channel");
  const [channelId, setChannelId] = useState(item?.channelId ?? "");
  const [userId, setUserId] = useState(item?.userId ?? "");
  const [mentionRoles, setMentionRoles] = useState(item?.mentionRoles ?? []);
  const [mentionUsers, setMentionUsers] = useState(item?.mentionUsers ?? []);
  const [kind, setKind] = useState<ReminderKind>(s?.kind ?? "weekly");
  const [at, setAt] = useState(s?.at ?? nowLocal(timezone));
  const [time, setTime] = useState(s?.time ?? "20:00");
  const [weekdays, setWeekdays] = useState<number[]>(s?.weekdays ?? [1]);
  const [every, setEvery] = useState(String(s?.every ?? 60));
  const [enabled, setEnabled] = useState(item?.enabled ?? true);

  const mentions = [
    ...mentionRoles.map((r) => `@${roles.find((x) => x.id === r)?.label ?? r}`),
    ...mentionUsers.map((u) => `@${members.find((x) => x.id === u)?.label ?? u}`),
  ].join(" ");
  const submit = () =>
    run(
      () =>
        saveReminder(item?.id ?? null, {
          title,
          text,
          color,
          target,
          channelId,
          userId,
          mentionRoles,
          mentionUsers,
          enabled,
          schedule: { kind, at, time, weekdays, every: Number(every) },
        }),
      onClose,
    );
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="m-0 font-display text-base font-semibold">
        {item ? `Напоминание «${item.title}»` : "Новое напоминание"}
      </h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <label className={label}>
            Заголовок
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={256}
              className={control}
            />
          </label>
          <label className={label}>
            Текст
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              rows={5}
              className="min-h-28 w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px]"
            />
          </label>
          <div className={label}>
            Цвет
            <ColorInput
              value={color}
              onChange={setColor}
              label="Цвет"
              emptyLabel="Цвет бота"
              fallback={0x5865f2}
            />
          </div>
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Куда</legend>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={target === "channel"} onChange={() => setTarget("channel")} /> В
                канал
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={target === "dm"} onChange={() => setTarget("dm")} /> В ЛС
                участнику
              </label>
            </div>
            {target === "channel" ? (
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className={control}
                aria-label="Канал"
              >
                <option value="">Выберите канал…</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className={control}
                aria-label="Кому"
              >
                <option value="">Выберите участника…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </fieldset>
          {target === "channel" ? (
            <>
              <div className={label}>
                Упомянуть роли
                <ChipsSelect
                  value={mentionRoles}
                  onChange={setMentionRoles}
                  options={roles}
                  placeholder="Добавить роль…"
                  empty="Без упоминания ролей."
                />
              </div>
              <div className={label}>
                Упомянуть участников
                <ChipsSelect
                  value={mentionUsers}
                  onChange={setMentionUsers}
                  options={members}
                  placeholder="Добавить участника…"
                  empty="Без упоминания участников."
                />
              </div>
            </>
          ) : null}
        </div>
        <div className="grid content-start gap-4">
          <label className={label}>
            Расписание
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ReminderKind)}
              className={control}
            >
              {REMINDER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {REMINDER_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          {kind === "once" || kind === "interval" ? (
            <label className={label}>
              {kind === "once" ? "Дата и время" : "Начиная с"}
              <input
                type="datetime-local"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                className={control}
              />
            </label>
          ) : (
            <label className={label}>
              Время
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={control} />
            </label>
          )}
          {kind === "weekly" ? (
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Дни недели</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_LABELS.map((d, i) => {
                  const n = i + 1;
                  const on = weekdays.includes(n);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setWeekdays(on ? weekdays.filter((x) => x !== n) : [...weekdays, n])}
                      className={`h-9 min-w-11 rounded-md border px-2 text-sm ${on ? "border-primary bg-primary text-primary-foreground" : "bg-muted"}`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          {kind === "interval" ? (
            <label className={label}>
              Каждые, минут
              <input
                type="number"
                min={5}
                value={every}
                onChange={(e) => setEvery(e.target.value)}
                className={control}
              />
              <span className="text-xs font-normal text-muted-foreground">
                60 — час, 1440 — сутки, 10080 — неделя.
              </span>
            </label>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
            Включено
          </label>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Как будет выглядеть</span>
            <EmbedPreview
              message={{
                content: mentions || undefined,
                embeds: [
                  { title: title || "Заголовок", description: text || "Текст", color: hexToInt(color) },
                ],
              }}
            />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {item ? "Сохранить" : "Создать"}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Отмена
        </Button>
        <Status result={result} />
      </div>
    </form>
  );
}

function ContractRemindersForm({
  initial,
  reportChannel,
  channels,
}: {
  initial: ContractReminders;
  reportChannel: string | null;
  channels: ChipOption[];
}) {
  const { pending, result, run } = useAction();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [weekday, setWeekday] = useState(initial.weekday);
  const [time, setTime] = useState(initial.time);
  const [before, setBefore] = useState(initial.before.join(", "));
  const [title, setTitle] = useState(initial.title);
  const [text, setText] = useState(initial.text);
  const channel = reportChannel ? channels.find((c) => c.id === reportChannel)?.label : null;
  const sample = (t: string) =>
    t.replace(/\{(\w+)\}/g, (m, k: string) => (k === "left" ? "24 ч" : k === "deadline" ? "Вс, 20:00" : m));
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="contract-reminders">
      <h2 id="contract-reminders" className="m-0 font-display text-lg font-semibold">
        Напоминания о контрактах
      </h2>
      <p className="m-0 text-sm text-muted-foreground">
        Перед дедлайном сдачи контрактов бот пишет в канал отчётов контрактов
        {channel ? ` (${channel})` : " (не задан: вкладка «Контракты»)"}. Дедлайн — каждую неделю в выбранный
        день и время.
      </p>
      <form
        className="grid gap-4 lg:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveContractReminders({ enabled, weekday, time, before, title, text }));
        }}
      >
        <div className="grid content-start gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
            Включены
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              День дедлайна
              <select
                value={weekday}
                onChange={(e) => setWeekday(Number(e.target.value))}
                className={control}
              >
                {WEEKDAY_LABELS.map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Время дедлайна
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={control} />
            </label>
          </div>
          <label className={label}>
            За сколько часов напомнить
            <input value={before} onChange={(e) => setBefore(e.target.value)} className={control} />
            <span className="text-xs font-normal text-muted-foreground">
              Через запятую, например «24, 2».
            </span>
          </label>
          <label className={label}>
            Заголовок
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={256}
              className={control}
            />
          </label>
          <label className={label}>
            Текст
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              rows={4}
              className="min-h-24 w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px]"
            />
            <span className="text-xs font-normal text-muted-foreground">
              Переменные:{" "}
              {Object.entries(CONTRACT_REMINDER_VARS)
                .map(([k, v]) => `{${k}} — ${v}`)
                .join(", ")}
              .
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending}>
              Сохранить
            </Button>
            <Status result={result} />
          </div>
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Как будет выглядеть</span>
          <EmbedPreview
            message={{ embeds: [{ title: sample(title), description: sample(text), color: 0x5865f2 }] }}
          />
        </div>
      </form>
    </section>
  );
}
