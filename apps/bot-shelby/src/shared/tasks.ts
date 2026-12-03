/**
 * Задачи: общее для modules/tasks.ts и раздела «Задачи» в /настройки (utils/tasks.py и функции
 * оформления из cogs/tasks.py старого бота). Теги форума задач (P1/P2/P3, «В работе», «Выполнено») бот создаёт сам.
 */
import { COLORS, pyLoads, sliceChars } from "@shelby/core";
import type { TaskRow } from "@shelby/db";
import { baseEmbed, infoEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const PREFIX = "task:";
export const NEW_ID = "task:new";

/** Приоритет: [метка, название, цвет, эмодзи]. */
export const PRIORITIES: Record<number, [string, string, number, string]> = {
  1: ["P1", "Срочно", COLORS.error, "🔴"],
  2: ["P2", "Обычный", COLORS.yellow, "🟡"],
  3: ["P3", "Низкий", COLORS.success, "🟢"],
};
export const TAG_IN_PROGRESS = "В работе";
export const TAG_DONE = "Выполнено";
/** Теги форума задач: имя → эмодзи, в порядке создания. */
export const TAGS: Record<string, string> = {
  ...Object.fromEntries(Object.values(PRIORITIES).map((p) => [p[0], p[3]])),
  [TAG_IN_PROGRESS]: "🛠️",
  [TAG_DONE]: "✅",
};
export const STATUS_TEXT: Record<string, string> = {
  OPEN: "🆕 Ждёт исполнителя",
  IN_PROGRESS: "🛠️ В работе",
  DONE: "✅ Выполнено",
};

export function panelPayload() {
  const embed = infoEmbed(
    "📋 Задачи",
    "Нажми кнопку ниже, чтобы поставить задачу: название, описание и приоритет, затем выбери исполнителя " +
      "(роль или человека).\n\nЗадача станет публикацией в форуме задач, исполнитель получит упоминание. " +
      "Ставить задачи могут руководство и старший состав.",
  );
  const button = new ButtonBuilder()
    .setLabel("Отправить задачу")
    .setEmoji("📋")
    .setStyle(ButtonStyle.Success)
    .setCustomId(NEW_ID);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

type TaskView = Pick<
  TaskRow,
  | "id"
  | "title"
  | "description"
  | "priority"
  | "authorId"
  | "status"
  | "takenBy"
  | "assigneeUserId"
  | "assigneeRoleId"
  | "assigneeRoleIds"
>;

/** Роли-исполнители задачи. У задач до выбора нескольких ролей есть только assignee_role_id. */
export function taskRoleIds(row: Pick<TaskRow, "assigneeRoleIds" | "assigneeRoleId">): string[] {
  if (row.assigneeRoleIds) {
    let ids: string[] = [];
    try {
      const value = pyLoads(row.assigneeRoleIds);
      if (Array.isArray(value)) {
        for (const item of value) {
          const text = String(item).trim();
          if (typeof item === "boolean" || !/^[+-]?\d+$/.test(text)) throw new Error("not int");
          ids.push(BigInt(text).toString());
        }
      }
    } catch {
      ids = [];
    }
    if (ids.length > 0) return ids;
  }
  return row.assigneeRoleId ? [row.assigneeRoleId] : [];
}

export const taskTitle = (row: Pick<TaskRow, "priority" | "title">) =>
  `[${PRIORITIES[row.priority]![0]}] ${row.title}`;

export function assigneeMention(row: TaskView): string {
  if (row.assigneeUserId) return `<@${row.assigneeUserId}>`;
  const roleIds = taskRoleIds(row);
  if (roleIds.length > 0) return roleIds.map((id) => `<@&${id}>`).join(", ");
  return "не указан";
}

/** <@id> как f"<@{row['taken_by']}>" в Python: пустое поле — «None». */
export const userMention = (id: string | null) => `<@${id ?? "None"}>`;

export function taskEmbed(row: TaskView): EmbedBuilder {
  const [label, name, priorityColor, emoji] = PRIORITIES[row.priority]!;
  const color = row.status === "DONE" ? COLORS.dark : priorityColor;
  const embed = baseEmbed(
    sliceChars(taskTitle(row), 256),
    sliceChars(row.description || "Без описания.", 4000),
    color,
  );
  embed.addFields(
    { name: "Автор", value: `<@${row.authorId}>`, inline: true },
    { name: "Приоритет", value: `${emoji} ${label} — ${name}`, inline: true },
    { name: "Исполнитель", value: assigneeMention(row), inline: true },
    { name: "Статус", value: STATUS_TEXT[row.status]!, inline: false },
  );
  if (row.takenBy) embed.addFields({ name: "Взял в работу", value: `<@${row.takenBy}>`, inline: true });
  if (row.status === "DONE")
    embed.addFields({ name: "Выполнил", value: userMention(row.takenBy), inline: true });
  embed.setFooter({ text: `Задача #${row.id}` });
  return embed;
}

export function taskComponents(row: Pick<TaskRow, "id" | "status">) {
  const tid = row.id;
  let button: ButtonBuilder;
  if (row.status === "OPEN") {
    button = new ButtonBuilder()
      .setLabel("Взять в работу")
      .setEmoji("🛠️")
      .setStyle(ButtonStyle.Success)
      .setCustomId(`${PREFIX}take:${tid}`);
  } else if (row.status === "IN_PROGRESS") {
    button = new ButtonBuilder()
      .setLabel("Завершить")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Primary)
      .setCustomId(`${PREFIX}done:${tid}`);
  } else {
    return [];
  }
  const deleteButton = new ButtonBuilder()
    .setLabel("Удалить")
    .setEmoji("🗑️")
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(`${PREFIX}delete:${tid}`);
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(button, deleteButton)];
}
