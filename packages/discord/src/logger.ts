/**
 * Логгер бота, как utils/logger.py старого бота: событие пишется в таблицу logs, в консоль и в
 * лог-канал категории. Канал — настройка log_<категория>_channel_id, а если она не задана, общий
 * log_default_channel_id (кроме шумных категорий LOG_NO_FALLBACK). log() никогда не бросает исключений.
 */
import {
  COLORS,
  createConsoleLog,
  dumpsPy,
  FOOTER_TEXT,
  LOG_ACTION_LABELS,
  LOG_CATEGORIES,
  LOG_CATEGORY_LABELS,
  LOG_DEFAULT_KEY,
  LOG_NO_FALLBACK,
  logChannelKey,
  sliceChars,
  charLength,
  pyStr,
  isLogDisabled,
  Setting,
} from "@shelby/core";
import { toId, type LogRow, type SettingsStore } from "@shelby/db";
import {
  AttachmentBuilder,
  DiscordAPIError,
  GuildMember,
  PermissionFlagsBits,
  User,
  type Client,
  type EmbedBuilder,
  type Guild,
  type SendableChannels,
} from "discord.js";
import { baseEmbed } from "./embeds";

const console_ = createConsoleLog("shelby");

const CATEGORY_COLORS: Record<string, number> = {
  verification: COLORS.info,
  roles: COLORS.dark,
  nicknames: COLORS.info,
  moderation: COLORS.error,
  warnings: COLORS.error,
  points: COLORS.success,
  cases: COLORS.dark,
  commands: COLORS.dark,
  threads: COLORS.info,
  members: COLORS.info,
  messages: COLORS.yellow,
  voice: COLORS.info,
  news: COLORS.success,
  contracts: COLORS.success,
  settings: COLORS.dark,
  errors: COLORS.red,
};

type LabelKey = "user" | "actor" | "target";
const DEFAULT_LABELS: Record<LabelKey, string> = { user: "Участник", actor: "Кто выполнил", target: "Цель" };
/** Подписи по категориям, чтобы с первого взгляда было ясно, кто есть кто. Вызов может задать свои (labels). */
const CATEGORY_LABELS: Record<string, Partial<Record<LabelKey, string>>> = {
  moderation: { actor: "Модератор" },
  warnings: { actor: "Выдал" },
  points: { actor: "Изменил" },
  nicknames: { actor: "Изменил" },
  roles: { actor: "Изменил" },
  cases: { actor: "Изменил" },
  verification: { user: "Заявитель", actor: "Рекрутёр" },
  commands: { user: "Кто вызвал" },
  messages: { user: "Автор" },
};

/** Права бота в лог-канале: флаг и подпись. */
export const REQUIRED_PERMS: [bigint, string][] = [
  [PermissionFlagsBits.ViewChannel, "Просматривать канал"],
  [PermissionFlagsBits.SendMessages, "Отправлять сообщения"],
  [PermissionFlagsBits.EmbedLinks, "Встраивать ссылки"],
];

export type Person = User | GuildMember | string | null | undefined;
export type LogField = [name: string, value: string | null | undefined, inline?: boolean];

export interface LogOptions {
  user?: Person;
  actor?: Person;
  target?: Person;
  message?: string | null;
  metadata?: Record<string, unknown> | null;
  jumpLink?: string | null;
  details?: string | null;
  /** Вложения к сообщению в лог-канале: [имя, текст или байты]. В базу не пишутся. */
  files?: [name: string, content: string | Buffer][];
  /** Свои подписи полей людей: {user: "Автор", actor: "Удалил"}. */
  labels?: Partial<Record<LabelKey, string>>;
  /** Поля эмбеда после людей. Пустые значения пропускаются. */
  fields?: LogField[];
}

/** Обрезка до limit символов с «…» в конце (_cut). */
export function cut(text: unknown, limit: number): string {
  const value = String(text);
  return charLength(value) <= limit ? value : `${sliceChars(value, limit - 1)}…`;
}

function personId(person: Person): string | null {
  if (!person) return null;
  return typeof person === "string" ? toId(person) : person.id;
}

function mention(id: string | null): string | null {
  return id ? `<@${id}> (\`${id}\`)` : null;
}

/** Discord-ошибка «нет прав» (Forbidden в disnake). */
export function isForbidden(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.status === 403;
}

/** Текст ошибки: «Тип: сообщение» и трейсбек (как traceback.format_exception). */
export function describeError(error: unknown): { short: string; trace: string } {
  if (error instanceof Error) {
    return {
      short: `${error.name}: ${error.message}`,
      trace: error.stack ?? `${error.name}: ${error.message}`,
    };
  }
  return { short: `Error: ${String(error)}`, trace: String(error) };
}

/** Куда логгер пишет: таблица logs и настройки лог-каналов. В боте — база, в тестах — заглушка. */
export interface LogStore extends Pick<SettingsStore, "getSetting"> {
  addLog(row: LogRow): Promise<void>;
}

export class Logger {
  /** Последняя ошибка отправки по каждой категории: видна в /настройки → «Логи». */
  readonly lastErrors = new Map<string, string>();

  constructor(
    private readonly store: LogStore,
    private readonly client: Pick<Client, "channels">,
  ) {}

  async log(category: string, action: string, options: LogOptions = {}): Promise<void> {
    try {
      await this.write(category, action, options);
    } catch (error) {
      console_.error(`Сбой логирования ${category}/${action}`, error);
    }
  }

  /** Ошибка с трейсбеком: в консоль целиком, в канал errors — последние строки. */
  async logException(
    action: string,
    error: unknown,
    options: { user?: Person; message?: string | null; metadata?: Record<string, unknown> | null } = {},
  ): Promise<void> {
    const { short, trace } = describeError(error);
    console_.error(`${action}: ${options.message ?? ""}\n${trace}`);
    const text = options.message ? `${options.message}\n${short}` : short;
    await this.log("errors", action, {
      user: options.user,
      message: text,
      metadata: options.metadata,
      details: trace,
    });
  }

  private async write(category: string, action: string, options: LogOptions): Promise<void> {
    let metadata = options.metadata ?? null;
    if (!(LOG_CATEGORIES as readonly string[]).includes(category)) {
      console_.warn(`Неизвестная категория лога '${category}' (действие ${action}), пишу в errors`);
      metadata = { ...(metadata ?? {}), исходная_категория: category };
      category = "errors";
    }

    const userId = personId(options.user);
    const actorId = personId(options.actor);
    const targetId = personId(options.target);
    const msgText = cut(options.message ?? "", 1500);
    const fields = (options.fields ?? []).filter((f) => f[1] !== null && f[1] !== undefined && f[1] !== "");
    // В базу поля пишутся текстом после message: так их видно и без лог-канала.
    const dbText = [...(msgText ? [msgText] : []), ...fields.map((f) => `${f[0]}: ${f[1]}`)].join("\n");
    const metaText = sliceChars(dumpsPy(metadata ?? {}), 1000);

    const row: LogRow = {
      category,
      action,
      userId,
      actorId,
      targetId,
      message: cut(dbText, 1500),
      metadata: metaText,
      jumpLink: options.jumpLink ?? null,
    };
    try {
      await this.store.addLog(row);
    } catch (error) {
      console_.error(`Не удалось записать лог ${category}/${action} в БД`, error);
    }

    const line = `[${category}] ${action} user=${userId ?? "None"} actor=${actorId ?? "None"} target=${targetId ?? "None"} ${msgText}`;
    if (category === "errors") console_.error(line);
    else console_.info(line);

    // Выключенные на панели категория или событие: в базе запись есть, в канал не шлём.
    if (isLogDisabled(await this.store.getSetting(Setting.LOG_DISABLED), category, action)) return;
    const channel = await this.resolveChannel(category);
    if (!channel) return;

    const embed = this.buildEmbed(category, action, options, {
      userId,
      actorId,
      targetId,
      msgText,
      metadata,
      fields,
    });
    const files = (options.files ?? []).map(
      ([name, content]) =>
        new AttachmentBuilder(typeof content === "string" ? Buffer.from(content, "utf8") : content, { name }),
    );
    try {
      try {
        await channel.send({ embeds: [embed], files, allowedMentions: { parse: [], repliedUser: false } });
      } catch (error) {
        if (!isForbidden(error) || files.length === 0) throw error;
        // Нет права «Прикреплять файлы»: запись в канал важнее вложения.
        embed.addFields({ name: "Вложение", value: "не приложено: у бота нет права прикреплять файлы" });
        await channel.send({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } });
      }
      this.lastErrors.delete(category);
    } catch (error) {
      if (isForbidden(error)) {
        this.sendFailed(
          category,
          channel,
          "у бота нет прав писать в канал (нужны: просмотр, отправка, встраивание ссылок)",
        );
      } else if (error instanceof DiscordAPIError) {
        this.sendFailed(category, channel, `Discord вернул ошибку ${error.status}: ${error.message}`);
      } else {
        throw error;
      }
    }
  }

  private sendFailed(category: string, channel: SendableChannels, reason: string): void {
    this.lastErrors.set(category, reason);
    const name = "name" in channel ? channel.name : "?";
    console_.warn(`Лог ${category} не отправлен в #${name} (${channel.id}): ${reason}`);
  }

  /** Лог-канал категории или общий. null, если не настроен или недоступен. */
  async resolveChannel(category: string): Promise<SendableChannels | null> {
    let channelId = toId(await this.store.getSetting(logChannelKey(category)));
    if (!channelId && !LOG_NO_FALLBACK.has(category)) {
      channelId = toId(await this.store.getSetting(logChannelKey(LOG_DEFAULT_KEY)));
    }
    if (!channelId) return null;

    const cached = this.client.channels.cache.get(channelId);
    if (cached) return cached.isSendable() ? cached : null;

    let reason: string;
    try {
      const fetched = await this.client.channels.fetch(channelId);
      if (fetched?.isSendable()) return fetched;
      reason = `канал ${channelId} не найден (удалён?)`;
    } catch (error) {
      if (error instanceof DiscordAPIError && error.status === 404)
        reason = `канал ${channelId} не найден (удалён?)`;
      else if (isForbidden(error)) reason = `у бота нет доступа к каналу ${channelId}`;
      else
        reason = `не удалось получить канал ${channelId}: ${error instanceof Error ? error.message : String(error)}`;
    }
    this.lastErrors.set(category, reason);
    console_.warn(`Лог ${category}: ${reason}`);
    return null;
  }

  private buildEmbed(
    category: string,
    action: string,
    options: LogOptions,
    data: {
      userId: string | null;
      actorId: string | null;
      targetId: string | null;
      msgText: string;
      metadata: Record<string, unknown> | null;
      fields: LogField[];
    },
  ): EmbedBuilder {
    const categoryLabel = LOG_CATEGORY_LABELS[category] ?? category;
    const actionLabel = LOG_ACTION_LABELS[action] ?? action;
    const embed = baseEmbed(
      cut(`${categoryLabel} · ${actionLabel}`, 256),
      data.msgText ? cut(data.msgText, 2000) : "",
      CATEGORY_COLORS[category] ?? COLORS.info,
    );
    embed.setFooter({ text: `${FOOTER_TEXT} · ${category}/${action}` });

    const user = options.user;
    if (user instanceof User || user instanceof GuildMember) {
      const tag = user instanceof GuildMember ? user.user.tag : user.tag;
      embed.setAuthor({ name: tag, iconURL: user.displayAvatarURL() });
    }

    const labels = { ...DEFAULT_LABELS, ...(CATEGORY_LABELS[category] ?? {}), ...(options.labels ?? {}) };
    // Цель — тот же человек, что и участник: второе поле только запутывает.
    const targetId = data.targetId === data.userId ? null : data.targetId;
    for (const [key, value] of [
      ["user", data.userId],
      ["actor", data.actorId],
      ["target", targetId],
    ] as [LabelKey, string | null][]) {
      const text = mention(value);
      if (text) embed.addFields({ name: labels[key], value: text, inline: true });
    }

    for (const [name, value, inline] of data.fields) {
      embed.addFields({ name: cut(name, 256), value: cut(value, 1024), inline: inline ?? false });
    }

    if (data.metadata) {
      const lines = Object.entries(data.metadata)
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([key, value]) => `**${key}:** ${pyStr(value)}`);
      if (lines.length > 0)
        embed.addFields({ name: "Подробности", value: cut(lines.join("\n"), 1024), inline: false });
    }

    if (options.jumpLink)
      embed.addFields({ name: "Ссылка", value: `[Перейти](${options.jumpLink})`, inline: false });

    if (options.details) {
      const tail = options.details.slice(-1000);
      embed.addFields({ name: "Трейсбек", value: `\`\`\`py\n${tail}\n\`\`\``, inline: false });
    }
    return embed;
  }

  /** Строки отчёта по каждой категории: куда идёт лог и всё ли с каналом в порядке (/настройки → «Логи»). */
  async diagnose(guild: Guild | null): Promise<string[]> {
    const lines: string[] = [];
    const defaultId = toId(await this.store.getSetting(logChannelKey(LOG_DEFAULT_KEY)));
    const targets: [string, string][] = [
      [LOG_DEFAULT_KEY, "Общий канал"],
      ...LOG_CATEGORIES.map((c): [string, string] => [c, LOG_CATEGORY_LABELS[c] ?? c]),
    ];

    for (const [category, label] of targets) {
      const ownId = toId(await this.store.getSetting(logChannelKey(category)));
      let source = "";
      let channelId: string;
      if (ownId) {
        channelId = ownId;
      } else if (category !== LOG_DEFAULT_KEY && !LOG_NO_FALLBACK.has(category) && defaultId) {
        source = " (общий)";
        channelId = defaultId;
      } else {
        lines.push(`⚪ **${label}**: не задан, лог пишется только в БД`);
        continue;
      }

      const channel = this.client.channels.cache.get(channelId);
      if (!channel) {
        lines.push(`🔴 **${label}**: канал \`${channelId}\` не найден${source}`);
        continue;
      }

      let problem: string | null = null;
      const me = guild?.members.me;
      if (me && "permissionsFor" in channel) {
        const perms = channel.permissionsFor(me);
        const missing = REQUIRED_PERMS.filter(([flag]) => !perms?.has(flag)).map(([, text]) => text);
        if (missing.length > 0) problem = `нет прав: ${missing.join(", ")}`;
      }
      problem = problem ?? this.lastErrors.get(category) ?? null;
      const status = problem ? "🔴" : "🟢";
      lines.push(`${status} **${label}**: ${channel.toString()}${source}${problem ? ` — ${problem}` : ""}`);
    }
    return lines;
  }
}

/** Текст ошибки Discord для пользователя (exc.text в disnake): сообщение API или текст исключения. */
export function discordErrorText(error: unknown): string {
  if (error instanceof DiscordAPIError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
