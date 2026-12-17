/**
 * Модуль automod: фильтры сообщений автомодерации (веб-панель → «Модерирование»): ссылки, приглашения,
 * скам, повторы, капс, эмодзи, упоминания, zalgo, ловушка. Новый модуль, у старого бота был только фильтр слов
 * (модуль wordfilter, «Плохие слова»). Не трогает ботов, руководство, модераторов и исключения фильтра.
 */
import {
  AUTOMOD_FILTERS,
  AUTOMOD_SPECS,
  type AutomodConfig,
  type AutomodFilter,
  automodConfig,
  capsPercent,
  countEmoji,
  countMentions,
  findInvite,
  findLink,
  findScam,
  repeatKey,
  Setting,
  zalgoRun,
} from "@shelby/core";
import { canModerate } from "@shelby/discord";
import { Events, GuildMember, type Message, type PartialMessage, PermissionFlagsBits } from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";
import { cutText, handleViolation } from "../shared/automod";

/** Последние сообщения людей для фильтра повторов: id → [[текст, время], …]. */
const recent = new Map<string, [string, number][]>();

/** Нарушение фильтра: текст для лога или null. */
export function detect(
  filter: AutomodFilter,
  cfg: AutomodConfig,
  message: { content: string; channelId: string; authorId: string; canEveryone: boolean; now: number },
): string | null {
  const text = message.content;
  switch (filter) {
    case "links": {
      const d = findLink(text, cfg.allow as string[]);
      return d ? `ссылка на ${d}` : null;
    }
    case "invites": {
      const inv = findInvite(text);
      return inv ? `приглашение ${inv}` : null;
    }
    case "scam": {
      const s = findScam(text, cfg.domains as string[]);
      return s ? `похоже на скам: ${s}` : null;
    }
    case "caps": {
      const p = capsPercent(text, cfg.min_letters as number);
      return p !== null && p >= (cfg.percent as number) ? `заглавных ${p}%` : null;
    }
    case "emoji": {
      const n = countEmoji(text);
      return n > (cfg.max as number) ? `эмодзи: ${n}` : null;
    }
    case "mentions": {
      const m = countMentions(text);
      if (m.everyone && !message.canEveryone) return "@everyone/@here без права";
      return m.people > (cfg.max as number) ? `упоминаний: ${m.people}` : null;
    }
    case "zalgo": {
      const n = zalgoRun(text);
      return n > (cfg.max_marks as number) ? "zalgo-текст" : null;
    }
    case "trap":
      return (cfg.channels as string[]).includes(message.channelId) ? "сообщение в канале-ловушке" : null;
    case "repeat": {
      const key = repeatKey(text);
      if (!key) return null;
      const windowMs = (cfg.window_sec as number) * 1000;
      const list = (recent.get(message.authorId) ?? []).filter(([, t]) => message.now - t <= windowMs);
      list.push([key, message.now]);
      recent.set(message.authorId, list.slice(-20));
      const same = list.filter(([k]) => k === key).length;
      return same >= (cfg.count as number) ? `повтор ${same} раз` : null;
    }
  }
}

export function resetAutomodState(): void {
  recent.clear();
}

async function check(ctx: BotContext, message: Message, edited = false): Promise<void> {
  if (!message.guild || message.guild.id !== ctx.config.serverId || message.author.bot) return;
  const member = message.member;
  if (!(member instanceof GuildMember)) return;
  const raw = await ctx.settings.getSetting(Setting.AUTOMOD);
  const enabled = AUTOMOD_FILTERS.map((f) => [f, automodConfig(f, raw)] as const).filter(
    ([, c]) => c.enabled,
  );
  if (!enabled.length) return;
  if (await canModerate(member, ctx.env)) return;
  const roles = new Set(member.roles.cache.keys());
  const channelId = message.channel.isThread()
    ? (message.channel.parentId ?? message.channelId)
    : message.channelId;
  for (const [filter, cfg] of enabled) {
    if (filter === "repeat" && edited) continue;
    if (cfg.exempt_channels.includes(channelId) || cfg.exempt_roles.some((r) => roles.has(r))) continue;
    if (filter !== "trap" && !message.content) continue;
    const detail = detect(filter, cfg, {
      content: message.content,
      channelId,
      authorId: member.id,
      canEveryone: member.permissionsIn(message.channelId).has(PermissionFlagsBits.MentionEveryone),
      now: Date.now(),
    });
    if (!detail) continue;
    await handleViolation(ctx, message, member, {
      filter,
      title: `Автомодерация: ${AUTOMOD_SPECS[filter].title}`,
      detail: cutText(detail, 200),
      actions: cfg,
      edited,
    });
    return; // одно нарушение — одно наказание
  }
}

export const automodModule: Module = {
  name: "automod",
  events: [
    on(Events.MessageCreate, "on_message", (ctx, message: Message) => check(ctx, message)),
    on(
      Events.MessageUpdate,
      "on_message_edit",
      async (ctx, before: Message | PartialMessage, after: Message) => {
        if (before.partial || before.content === after.content) return;
        await check(ctx, after, true);
      },
    ),
  ],
};
