/**
 * Кто сделал действие, по журналу аудита (utils/audit_log.py старого бота). Нужно право
 * «Просматривать журнал аудита»; без него — null. Запись появляется не мгновенно, поэтому сначала пауза 1,5 с.
 */
import type { AuditLogEvent, Guild, User } from "discord.js";

/** То, что нужно от записи журнала аудита (GuildAuditLogsEntry). */
export interface AuditEntry {
  id: string;
  executor: User | null;
  executorId: string | null;
  targetId: string | null;
  createdAt: Date;
  extra: unknown;
}

export interface AuditSource {
  fetchAuditLogs(options: {
    limit: number;
    type: AuditLogEvent;
  }): Promise<{ entries: { values(): Iterable<AuditEntry> } }>;
}

/** Автор действия: пользователь из журнала или хотя бы его ID. */
export type Actor = User | string;

export const AUDIT_DELAY_MS = 1500;
let sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Для тестов: убрать паузы. */
export function setAuditSleep(fn: (ms: number) => Promise<void>): void {
  sleep = fn;
}

export async function auditEntries(
  guild: Guild | AuditSource,
  type: AuditLogEvent,
  limit: number,
): Promise<AuditEntry[]> {
  try {
    const logs = await (guild as AuditSource).fetchAuditLogs({ limit, type });
    return [...logs.entries.values()];
  } catch {
    return [];
  }
}

function actorOf(entry: AuditEntry): Actor | null {
  return entry.executor ?? entry.executorId;
}

function ageSeconds(entry: AuditEntry): number {
  return (Date.now() - entry.createdAt.getTime()) / 1000;
}

/** Кто сделал действие с участником targetId за последние 30 секунд (find_actor). */
export async function findActor(
  guild: Guild | AuditSource,
  type: AuditLogEvent,
  targetId: string,
): Promise<Actor | null> {
  await sleep(AUDIT_DELAY_MS);
  for (const entry of await auditEntries(guild, type, 10)) {
    if (entry.targetId === targetId && ageSeconds(entry) < 30) return actorOf(entry);
  }
  return null;
}

/** Кто сделал действие за последнюю минуту по своему условию (_audit_actor в логах сообщений). */
export async function findRecentActor(
  guild: Guild | AuditSource | null,
  type: AuditLogEvent,
  match: (entry: AuditEntry) => boolean,
): Promise<Actor | null> {
  if (!guild) return null;
  await sleep(AUDIT_DELAY_MS);
  for (const entry of await auditEntries(guild, type, 10)) {
    if (ageSeconds(entry) < 60 && match(entry)) return actorOf(entry);
  }
  return null;
}

function extraCount(entry: AuditEntry): number {
  const count = Number((entry.extra as { count?: unknown } | null)?.count);
  return Number.isFinite(count) && count > 0 ? count : 1;
}

function extraChannelId(entry: AuditEntry): string | null {
  const channel = (entry.extra as { channel?: { id?: string } } | null)?.channel;
  return channel?.id ?? null;
}

/**
 * Кто перетащил участника в другой голосовой канал или отключил его от войса.
 *
 * У записей member_move / member_disconnect нет цели: известен только, кто сделал, канал (для перемещения)
 * и счётчик. Discord склеивает повторные действия одного человека в одну запись и увеличивает count, не меняя
 * время создания. Поэтому трекер помнит count каждой записи: действие «принадлежит» событию, если запись новая
 * или её count вырос. Без права на журнал аудита — всегда null (событие считается своим).
 */
export class VoiceActorTracker {
  static readonly MAX_AGE = 60;
  private readonly counts = new Map<string, number>();
  private readonly primed = new Set<AuditLogEvent>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly actions: { move: AuditLogEvent; disconnect: AuditLogEvent }) {}

  /** Одна операция за раз (asyncio.Lock). */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Запоминает текущие счётчики, чтобы старые записи не приписались новым событиям. */
  prime(guild: Guild | AuditSource): Promise<void> {
    return this.locked(async () => {
      for (const action of [this.actions.move, this.actions.disconnect]) {
        for (const entry of await auditEntries(guild, action, 15))
          this.counts.set(entry.id, extraCount(entry));
        this.primed.add(action);
      }
    });
  }

  /** Автор действия (для перемещения — в канал channelId) или null, если участник сам. */
  async find(
    guild: Guild | AuditSource,
    action: AuditLogEvent,
    channelId: string | null = null,
  ): Promise<Actor | null> {
    await sleep(AUDIT_DELAY_MS);
    return this.locked(async () => {
      // Первый вызов после запуска: записи до этого момента неизвестны, новыми считаем только свежие одиночные.
      const freshOnly = !this.primed.has(action);
      this.primed.add(action);
      let found: Actor | null = null;
      for (const entry of await auditEntries(guild, action, 15)) {
        const count = extraCount(entry);
        const previous = this.counts.get(entry.id);
        this.counts.set(entry.id, count);
        if (found !== null) continue;
        if (channelId !== null && extraChannelId(entry) !== channelId) continue;
        const fresh = ageSeconds(entry) < VoiceActorTracker.MAX_AGE && (!freshOnly || count === 1);
        const isNew = previous === undefined ? fresh : count > previous;
        if (isNew) {
          found = actorOf(entry);
          if (previous !== undefined) this.counts.set(entry.id, previous + 1); // одно событие — одно приращение
        }
      }
      if (this.counts.size > 500) {
        const keys = [...this.counts.keys()].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
        for (const key of keys.slice(0, -200)) this.counts.delete(key);
      }
      return found;
    });
  }
}
