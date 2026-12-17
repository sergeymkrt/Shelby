"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ChipOption } from "@/components/family/automod-input";
import type { GameEventItem, GameItem } from "@/lib/bot-panel";
import {
  announceGame,
  changeGameEvent,
  type GameResult,
  removeGame,
  saveGame,
  toggleGame,
} from "@/lib/game-actions";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";
const label = "grid gap-1.5 text-sm font-medium";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<GameResult | null>(null);
  const run = (fn: () => Promise<GameResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { pending, result, run };
}

function Status({ result }: { result: GameResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
      {result.message}
    </p>
  );
}

/** Сейчас + 1 час по Москве, «YYYY-MM-DDTHH:00». */
function soonMsk(): string {
  const d = new Date(Date.now() + 3 * 3_600_000 + 3_600_000);
  return `${d.toISOString().slice(0, 13)}:00`;
}

/** ISO с поясом → «YYYY-MM-DDTHH:MM» по Москве. */
function toMskLocal(iso: string): string {
  const d = new Date(Date.parse(iso) + 3 * 3_600_000);
  return d.toISOString().slice(0, 16);
}

const mskText = (iso: string) =>
  toMskLocal(iso)
    .replace("T", " ")
    .replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3.$2.$1");

interface Options {
  roles: ChipOption[];
  channels: ChipOption[];
}

/** Каталог игр для /игра: название, картинка, роль, канал анонсов, включение. */
export function GamesCatalog({ games, roles, channels }: Options & { games: GameItem[] }) {
  const [editing, setEditing] = useState<GameItem | "new" | null>(null);
  return (
    <section className="grid gap-3" aria-labelledby="games-head">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="games-head" className="m-0 font-display text-lg font-semibold">
          Каталог игр
        </h2>
        {editing ? null : <Button onClick={() => setEditing("new")}>Добавить игру</Button>}
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        Игры для <code>/игра</code> в Discord и анонсов с сайта. Роль бот тегает в анонсе; без канала анонс из
        Discord уходит туда, где вызвана команда. Выключенной игры нет в <code>/игра</code>.
      </p>
      {editing ? (
        <GameEditor
          key={editing === "new" ? "new" : editing.id}
          game={editing === "new" ? null : editing}
          roles={roles}
          channels={channels}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {games.length ? (
        <ul className="m-0 grid list-none gap-2 p-0 md:grid-cols-2">
          {games.map((g) => (
            <GameCard key={g.id} game={g} roles={roles} channels={channels} onEdit={() => setEditing(g)} />
          ))}
        </ul>
      ) : editing ? null : (
        <p className="m-0 rounded-xl border bg-card p-5 text-sm text-muted-foreground">Игр пока нет.</p>
      )}
    </section>
  );
}

function GameCard({ game, roles, channels, onEdit }: Options & { game: GameItem; onEdit: () => void }) {
  const { pending, result, run } = useAction();
  const role = roles.find((r) => r.id === game.roleId)?.label;
  const channel = channels.find((c) => c.id === game.channelId)?.label;
  return (
    <li className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex gap-3">
        {game.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- внешняя картинка игры по ссылке
          <img src={game.imageUrl} alt="" className="size-16 shrink-0 rounded-md border object-cover" />
        ) : (
          <div className="grid size-16 shrink-0 place-items-center rounded-md border bg-muted text-2xl">
            🎮
          </div>
        )}
        <div className="grid min-w-0 gap-0.5 text-sm">
          <span className="font-medium">
            {game.name}{" "}
            {game.enabled ? null : (
              <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                выключена
              </span>
            )}
          </span>
          <span className="text-muted-foreground">
            Роль: {game.roleId ? (role ?? `удалена (${game.roleId})`) : "нет"}
          </span>
          <span className="text-muted-foreground">
            Канал: {game.channelId ? (channel ?? `удалён (${game.channelId})`) : "где вызвана команда"}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={pending} onClick={onEdit}>
          Изменить
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => toggleGame(game.id, !game.enabled))}
        >
          {game.enabled ? "Выключить" : "Включить"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Удалить игру «${game.name}»? Опубликованные анонсы останутся.`))
              run(() => removeGame(game.id));
          }}
        >
          Удалить
        </Button>
      </div>
      <Status result={result} />
    </li>
  );
}

function GameEditor({
  game,
  roles,
  channels,
  onClose,
}: Options & { game: GameItem | null; onClose: () => void }) {
  const { pending, result, run } = useAction();
  const [name, setName] = useState(game?.name ?? "");
  const [imageUrl, setImageUrl] = useState(game?.imageUrl ?? "");
  const [roleId, setRoleId] = useState(game?.roleId ?? "");
  const [channelId, setChannelId] = useState(game?.channelId ?? "");
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveGame(game?.id ?? null, { name, imageUrl, roleId, channelId }), onClose);
      }}
    >
      <h3 className="m-0 font-display text-base font-semibold md:col-span-2">
        {game ? `Игра «${game.name}»` : "Новая игра"}
      </h3>
      <label className={label}>
        Название
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className={control} />
      </label>
      <label className={label}>
        Картинка (ссылка)
        <input
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          placeholder="https://…"
          maxLength={1000}
          className={control}
        />
      </label>
      <label className={label}>
        Роль для упоминания
        <select value={roleId} onChange={(e) => setRoleId(e.target.value)} className={control}>
          <option value="">Без роли</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Канал анонсов
        <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={control}>
          <option value="">Где вызвана команда</option>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <Button type="submit" disabled={pending}>
          {game ? "Сохранить" : "Добавить"}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Отмена
        </Button>
        <Status result={result} />
      </div>
    </form>
  );
}

const STATUS: Record<string, [string, string]> = {
  SCHEDULED: ["Запланирована", "bg-info/15 text-info"],
  STARTED: ["Идёт", "bg-success/15 text-success"],
  CANCELLED: ["Отменена", "bg-destructive/15 text-destructive"],
  FINISHED: ["Завершена", "bg-muted text-muted-foreground"],
  DELETED: ["Завершена, пост удалён", "bg-muted text-muted-foreground"],
};

/** Анонсы: новый анонс с сайта, ближайшие и прошедшие, перенос, отмена, завершение. */
export function GameEvents({
  games,
  events,
  jobs,
  members,
}: {
  games: GameItem[];
  events: GameEventItem[];
  jobs: { id: number; status: string; result: string | null; error: string | null; at: string }[];
  members: ChipOption[];
}) {
  const { pending, result, run } = useAction();
  const ready = games.filter((g) => g.enabled && g.channelId);
  const [gameId, setGameId] = useState(ready[0]?.id ?? 0);
  const [at, setAt] = useState(soonMsk());
  const [extra, setExtra] = useState("");
  const name = (id: string) => members.find((m) => m.id === id)?.label ?? id;
  const active = events.filter((e) => e.status === "SCHEDULED" || e.status === "STARTED");
  const past = events.filter((e) => !(e.status === "SCHEDULED" || e.status === "STARTED"));
  return (
    <div className="grid gap-6">
      <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="announce-head">
        <h2 id="announce-head" className="m-0 font-display text-lg font-semibold">
          Новый анонс
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Как <code>/игра</code>: анонс с кнопкой «Участвую» в канале игры, в назначенное время бот тегает
          записавшихся. Время — по Москве. Доступны включённые игры с каналом анонсов.
        </p>
        {ready.length ? (
          <form
            className="grid gap-4 md:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => announceGame(gameId, at, extra),
                () => setExtra(""),
              );
            }}
          >
            <label className={label}>
              Игра
              <select value={gameId} onChange={(e) => setGameId(Number(e.target.value))} className={control}>
                {ready.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Начало (МСК)
              <input
                type="datetime-local"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                className={control}
              />
            </label>
            <label className={`${label} md:col-span-3`}>
              Дополнительно (необязательно)
              <textarea
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="Ссылки на паки, моды и т. п."
                className="w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px]"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2 md:col-span-3">
              <Button type="submit" disabled={pending}>
                Опубликовать
              </Button>
              <Status result={result} />
            </div>
          </form>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            Нет включённых игр с каналом анонсов: настройте их во вкладке «Игры».
          </p>
        )}
        {jobs.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Последние поручения боту</summary>
            <ul className="m-0 mt-2 grid list-none gap-1 p-0">
              {jobs.map((j) => (
                <li key={j.id} className="text-muted-foreground">
                  {new Date(j.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} —{" "}
                  {j.status === "pending"
                    ? "ждёт бота"
                    : j.status === "failed"
                      ? `не получилось: ${j.error ?? ""}`
                      : (j.result ?? "готово")}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <EventList title="Ближайшие и идущие" events={active} name={name} empty="Запланированных игр нет." />
      <EventList title="Прошедшие" events={past} name={name} empty="Пока пусто." />
    </div>
  );
}

function EventList({
  title,
  events,
  name,
  empty,
}: {
  title: string;
  events: GameEventItem[];
  name: (id: string) => string;
  empty: string;
}) {
  return (
    <section className="grid gap-2">
      <h2 className="m-0 font-display text-lg font-semibold">{title}</h2>
      {events.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {events.map((e) => (
            <EventRow key={e.id} event={e} name={name} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function EventRow({ event, name }: { event: GameEventItem; name: (id: string) => string }) {
  const { pending, result, run } = useAction();
  const [moving, setMoving] = useState(false);
  const [at, setAt] = useState(toMskLocal(event.startsAt));
  const [label_, cls] = STATUS[event.status] ?? [event.status, "bg-muted"];
  return (
    <li className="grid gap-2 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <span className="font-medium">
            {event.gameName} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${cls}`}>{label_}</span>
          </span>
          <span className="text-muted-foreground">
            {mskText(event.startsAt)} МСК · организатор {name(event.authorId)} · записались:{" "}
            {event.participants}
          </span>
          {event.extra ? (
            <span className="whitespace-pre-wrap text-muted-foreground">{event.extra}</span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {event.status === "SCHEDULED" ? (
            <>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setMoving(!moving)}>
                Перенести
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Отменить «${event.gameName}»? Записавшихся тегнут.`))
                    run(() => changeGameEvent(event.id, "cancel"));
                }}
              >
                Отменить
              </Button>
            </>
          ) : null}
          {event.status === "SCHEDULED" || event.status === "STARTED" ? (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Завершить «${event.gameName}»? Пост удалится через 3 минуты.`))
                  run(() => changeGameEvent(event.id, "finish"));
              }}
            >
              Завершить
            </Button>
          ) : null}
        </div>
      </div>
      {moving ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => changeGameEvent(event.id, "reschedule", at),
              () => setMoving(false),
            );
          }}
        >
          <label className={label}>
            Новое начало (МСК)
            <input
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              className={control}
            />
          </label>
          <Button type="submit" size="sm" disabled={pending}>
            Сохранить
          </Button>
        </form>
      ) : null}
      <Status result={result} />
    </li>
  );
}
