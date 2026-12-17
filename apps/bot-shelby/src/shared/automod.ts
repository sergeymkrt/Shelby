/**
 * Автомодерация: действия при нарушении фильтра и ступени наказаний (веб-панель → «Модерирование»).
 * Используют модуль automod (9 фильтров) и wordfilter («Плохие слова»).
 */
import {
  charLength,
  type Ladder,
  LADDER_ACTION_LABELS,
  ladderStep,
  mskIsoSeconds,
  parseLadder,
  parseWarnDuration,
  Setting,
  sliceChars,
} from "@shelby/core";
import { addAutomodStrike, getIdSetting, resetAutomodStrikes, setAutomodStrikeStep } from "@shelby/db";
import { resolveChannel, warningEmbed } from "@shelby/discord";
import { DiscordAPIError, type GuildMember, type Message } from "discord.js";
import type { BotContext } from "../framework/types";
import { issueWarning, tryDm } from "../modules/moderation";
import { filteredMessageIds } from "./wordfilter";

/** ID сообщений, удалённых автомодерацией: лог удалений их пропускает (общий набор с фильтром слов). */
const automodDeleted = filteredMessageIds;

export const cutText = (text: string, limit: number) =>
  charLength(text) <= limit ? text : `${sliceChars(text, limit - 1)}…`;

async function ladderOf(ctx: BotContext): Promise<Ladder> {
  return parseLadder(await ctx.settings.getSetting(Setting.AUTOMOD_LADDER));
}

/**
 * Добавить предупреждение и выполнить ступень. Возвращает строки «что сделано» для лога.
 * Ошибки Discord (иерархия, закрытые ЛС) не останавливают — пишутся строкой.
 */
export async function applyStrike(
  ctx: BotContext,
  member: GuildMember,
  filter: string,
  reason: string,
): Promise<string[]> {
  const ladder = await ladderOf(ctx);
  const since = ladder.expire_days
    ? mskIsoSeconds(new Date(Date.now() - ladder.expire_days * 86_400_000))
    : null;
  const { id, active } = await addAutomodStrike(
    ctx.db,
    { userId: member.id, filter, reason, createdAt: mskIsoSeconds(new Date()) },
    since,
  );
  const n = active.length;
  const done = [`предупреждение ${n}`];
  const { step, index, reset } = ladderStep(ladder, n);
  if (step && index !== null) {
    await setAutomodStrikeStep(ctx.db, id, index + 1);
    done.push(`ступень ${index + 1}: ${await runStep(ctx, member, step, reason, n)}`);
  }
  if (reset === "all") await resetAutomodStrikes(ctx.db, active);
  if (reset === "keep_last")
    await resetAutomodStrikes(
      ctx.db,
      active.filter((x) => x !== id),
    );
  if (reset !== "none")
    done.push(reset === "all" ? "предупреждения сброшены" : "предупреждения сброшены, кроме последнего");
  return done;
}

async function runStep(
  ctx: BotContext,
  member: GuildMember,
  step: Ladder["steps"][number],
  reason: string,
  n: number,
): Promise<string> {
  const label = LADDER_ACTION_LABELS[step.action];
  const why = `Автомодерация: ${reason}`;
  try {
    switch (step.action) {
      case "none":
        return label;
      case "dm": {
        const ok = await tryDm(
          member.user,
          warningEmbed("Предупреждение автомодерации", `${reason}\nЭто предупреждение №${n}.`),
        );
        return ok ? "ЛС отправлено" : "ЛС закрыты";
      }
      case "timeout":
        await member.timeout((step.minutes ?? 60) * 60_000, why);
        return `тайм-аут ${step.minutes ?? 60} мин.`;
      case "warning": {
        const ms = step.duration ? parseWarnDuration(step.duration) : null;
        const { warningId } = await issueWarning(ctx, {
          user: member.user,
          actor: ctx.client.user!,
          server: member.guild.name,
          reason: why,
          ms,
          evidence: null,
        });
        return `выговор #${warningId}`;
      }
      case "kick":
        await member.kick(why);
        return "кик";
      case "ban":
        await member.guild.bans.create(member.user, { reason: why });
        return "бан";
    }
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `${label.toLowerCase()} не выполнен (права или иерархия ролей)`;
  }
}

export interface ViolationActions {
  delete: boolean;
  dm: boolean;
  strike: boolean;
  timeout_minutes: number;
  log: boolean;
  alert: boolean;
}

/** Действия фильтра при нарушении: удалить, ЛС, тайм-аут, предупреждение, руководству, лог. */
export async function handleViolation(
  ctx: BotContext,
  message: Message,
  member: GuildMember,
  opts: { filter: string; title: string; detail: string; actions: ViolationActions; edited?: boolean },
): Promise<void> {
  const { actions: a, title, detail } = opts;
  const done: string[] = [];
  if (a.delete) {
    automodDeleted.add(message.id);
    try {
      await message.delete();
      done.push("сообщение удалено");
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      if (error.status !== 404) automodDeleted.delete(message.id);
      done.push(error.status === 404 ? "сообщение уже удалено" : "не удалось удалить сообщение");
    }
  }
  if (a.timeout_minutes) {
    try {
      await member.timeout(a.timeout_minutes * 60_000, `${title}: ${detail}`);
      done.push(`тайм-аут ${a.timeout_minutes} мин.`);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      done.push("тайм-аут не выдан");
    }
  }
  if (a.dm) {
    const ok = await tryDm(
      member.user,
      warningEmbed(
        title,
        `Твоё сообщение в ${message.channel.toString()} нарушает правила: ${detail}.` +
          (a.delete ? " Сообщение удалено." : "") +
          (a.timeout_minutes ? `\nТайм-аут: ${a.timeout_minutes} мин.` : ""),
      ),
    );
    done.push(ok ? "предупреждение в ЛС" : "ЛС закрыты");
  }
  if (a.strike) done.push(...(await applyStrike(ctx, member, opts.filter, `${title}: ${detail}`)));
  if (a.alert) {
    const channel = await resolveChannel(
      ctx.client,
      await getIdSetting(ctx.settings, Setting.MANAGEMENT_ALERT_CHANNEL),
    );
    if (channel?.isSendable()) {
      try {
        await channel.send({
          embeds: [
            warningEmbed(
              title,
              `${member.toString()} в ${message.channel.toString()}: ${detail}\n\n>>> ${cutText(message.content || "(без текста)", 1500)}`,
            ),
          ],
          allowedMentions: { parse: [] },
        });
        done.push("руководство уведомлено");
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        done.push("уведомление руководству не отправлено");
      }
    } else done.push("канал руководства не настроен");
  }
  if (a.log || a.strike) {
    await ctx.logger.log("moderation", "automod_hit", {
      user: member,
      labels: { user: "Автор" },
      fields: [
        ["Фильтр", title, true],
        ["Канал", message.channel.toString(), true],
        ["Нарушение", cutText(detail, 200), true],
        ["Действия", done.join(", ") || "только запись в лог", false],
        ["Сообщение", "```\n" + cutText(message.content || " ", 1000).replaceAll("```", "`​``") + "\n```"],
      ],
      metadata: { фильтр: opts.filter, "изменённое сообщение": opts.edited ? "да" : null },
      jumpLink: a.delete ? null : message.url,
    });
  }
}
