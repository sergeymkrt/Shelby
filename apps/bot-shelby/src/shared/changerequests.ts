/**
 * Заявки на смену ника и фракции: панель подачи и оформление заявки (utils/changerequests.py старого бота).
 * Панель публикует /настройки → «Смена ника и фракции», кнопки обрабатывает modules/changerequests.ts
 * по префиксу custom_id `change:`, поэтому они работают после перезапуска.
 */
import { COLORS, generateNickname, sliceChars } from "@shelby/core";
import type { ChangeRequestRow } from "@shelby/db";
import { baseEmbed, infoEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const PREFIX = "change:";
export const NICK_ID = "change:nick";
export const FACTION_ID = "change:faction";

/** Вид заявки: [эмодзи, название, родительный падеж]. */
export const KINDS: Record<string, [string, string, string]> = {
  nick: ["✏️", "Смена ника", "ника"],
  faction: ["🏷", "Смена фракции", "фракции"],
};
export const STATUS: Record<string, [string, number]> = {
  PENDING: ["⏳ Ждёт решения", COLORS.info],
  APPROVED: ["✅ Одобрена", COLORS.success],
  REJECTED: ["❌ Отклонена", COLORS.error],
  CANCELLED: ["⚪ Отменена", COLORS.dark],
};

export function panelPayload() {
  const embed = infoEmbed(
    "✏️ Смена ника или фракции",
    "Сменил ник в игре или перешёл в другую фракцию? Подай заявку кнопкой ниже.\n\n" +
      "Заявку рассмотрит руководство. После одобрения бот сам обновит личное дело, ник на сервере " +
      "или роль фракции, а результат придёт тебе в личные сообщения.",
  );
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Сменить ник")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Primary)
      .setCustomId(NICK_ID),
    new ButtonBuilder()
      .setLabel("Сменить фракцию")
      .setEmoji("🏷")
      .setStyle(ButtonStyle.Primary)
      .setCustomId(FACTION_ID),
  );
  return { embeds: [embed], components: [buttons] };
}

type RequestView = Pick<
  ChangeRequestRow,
  "id" | "kind" | "status" | "userId" | "oldValue" | "newValue" | "reason" | "reviewedBy" | "reviewComment"
>;

export function requestEmbed(row: RequestView, realName: string | null = null): EmbedBuilder {
  const [emoji, title] = KINDS[row.kind]!;
  const [label, color] = STATUS[row.status] ?? STATUS.PENDING!;
  const embed = baseEmbed(`${emoji} ${title} · заявка #${row.id}`, `<@${row.userId}>`, color);
  embed.addFields(
    { name: "Было", value: row.oldValue ? `\`${row.oldValue}\`` : "—", inline: true },
    { name: "Стало", value: `\`${row.newValue}\``, inline: true },
  );
  if (row.kind === "nick") {
    const nick = generateNickname(row.newValue, realName);
    embed.addFields({ name: "Ник на сервере", value: nick ? `\`${nick}\`` : "—", inline: true });
  }
  embed.addFields(
    { name: "Причина", value: sliceChars(row.reason || "—", 1024), inline: false },
    { name: "Статус", value: label, inline: true },
  );
  if (row.reviewedBy) {
    let decision = `<@${row.reviewedBy}>`;
    if (row.reviewComment) decision += `: ${row.reviewComment}`;
    embed.addFields({ name: "Решение", value: sliceChars(decision, 1024), inline: false });
  }
  return embed;
}

export function requestComponents(row: Pick<ChangeRequestRow, "id" | "status">) {
  if (row.status !== "PENDING") return [];
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Одобрить")
        .setEmoji("✅")
        .setStyle(ButtonStyle.Success)
        .setCustomId(`${PREFIX}approve:${row.id}`),
      new ButtonBuilder()
        .setLabel("Отказать")
        .setEmoji("✖️")
        .setStyle(ButtonStyle.Danger)
        .setCustomId(`${PREFIX}reject:${row.id}`),
    ),
  ];
}
