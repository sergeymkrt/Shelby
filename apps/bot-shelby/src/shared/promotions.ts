/**
 * Повышение после смены фамилии: панель подачи и оформление заявки. Панель публикует /настройки →
 * «Повышение», кнопки и формы обрабатывает modules/promotions.ts по префиксу custom_id `promo:`,
 * поэтому они работают после перезапуска.
 */
import { COLORS, generateNickname, sliceChars } from "@shelby/core";
import type { PromotionRequestRow } from "@shelby/db";
import { baseEmbed, infoEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const PREFIX = "promo:";
export const APPLY_ID = "promo:apply";
export const FORM_ID = "promo:form";

export const STATUS: Record<string, [string, number]> = {
  PENDING: ["⏳ Ждёт решения", COLORS.info],
  APPROVED: ["✅ Одобрена", COLORS.success],
  REJECTED: ["❌ Отклонена", COLORS.error],
  CANCELLED: ["⚪ Закрыта", COLORS.dark],
};

export function panelPayload() {
  const embed = infoEmbed(
    "⬆️ Повышение после смены фамилии",
    "Тебя приняли на 1 ранг до смены фамилии? Сменил фамилию в игре — подай заявку на повышение " +
      "кнопкой ниже.\n\n" +
      "В форме укажи новый ник в игре и приложи скриншот, где видна новая фамилия (УДО или паспорт). " +
      "Заявку рассмотрят руководство и рекрутёры, результат придёт тебе в личные сообщения.",
  );
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Подать на повышение")
      .setEmoji("⬆️")
      .setStyle(ButtonStyle.Primary)
      .setCustomId(APPLY_ID),
  );
  return { embeds: [embed], components: [buttons] };
}

type RequestView = Pick<
  PromotionRequestRow,
  "id" | "status" | "userId" | "oldNick" | "newNick" | "screenshotName" | "reviewedBy" | "reviewComment"
>;

/** givenRoles — ID ролей, выданных при одобрении. */
export function requestEmbed(
  row: RequestView,
  realName: string | null = null,
  givenRoles: string[] = [],
): EmbedBuilder {
  const [label, color] = STATUS[row.status] ?? STATUS.PENDING!;
  const embed = baseEmbed(`⬆️ Повышение · заявка #${row.id}`, `<@${row.userId}>`, color);
  const nick = generateNickname(row.newNick, realName);
  embed.addFields(
    { name: "Ник в деле", value: row.oldNick ? `\`${row.oldNick}\`` : "—", inline: true },
    { name: "Новый ник", value: `\`${row.newNick}\``, inline: true },
    { name: "Ник на сервере", value: nick ? `\`${nick}\`` : "—", inline: true },
    { name: "Статус", value: label, inline: true },
  );
  if (givenRoles.length > 0) {
    embed.addFields({
      name: "Выданы роли",
      value: sliceChars(givenRoles.map((id) => `<@&${id}>`).join(", "), 1024),
      inline: false,
    });
  }
  if (row.reviewedBy) {
    let decision = `<@${row.reviewedBy}>`;
    if (row.reviewComment) decision += `: ${row.reviewComment}`;
    embed.addFields({ name: "Решение", value: sliceChars(decision, 1024), inline: false });
  }
  if (row.screenshotName) embed.setImage(`attachment://${row.screenshotName}`);
  return embed;
}

export function requestComponents(row: Pick<PromotionRequestRow, "id" | "status">) {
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

/** Какие роли снять при повышении: роль 1 ранга и доп. роли, которых нет среди выданных. */
export function rolesToRemove(
  memberRoleIds: Iterable<string>,
  extraRoleIds: Iterable<string>,
  rank1RoleId: string | null,
  givenRoleIds: Iterable<string>,
): string[] {
  const given = new Set(givenRoleIds);
  const candidates = new Set(extraRoleIds);
  if (rank1RoleId) candidates.add(rank1RoleId);
  return [...memberRoleIds].filter((id) => candidates.has(id) && !given.has(id));
}

/** Имя файла скриншота во вложениях сообщения заявки: расширение из имени загруженного файла. */
export function screenshotFileName(uploadedName: string): string {
  const dot = uploadedName.lastIndexOf(".");
  const ext = dot === -1 ? "" : uploadedName.slice(dot + 1).toLowerCase();
  return `screenshot.${/^[a-z0-9]{1,5}$/.test(ext) ? ext : "png"}`;
}
