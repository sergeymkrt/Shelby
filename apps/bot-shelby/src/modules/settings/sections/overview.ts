/**
 * Обзор /настройки: что настроено, чего не хватает и что выключено. Статус каждой строки — ✅ готово,
 * ⚠️ не хватает (настроено частично или без этого бот не работает), ⚪ выключено. Под обзором — кнопки
 * сразу в разделы, где чего-то не хватает.
 */
import { LOG_DEFAULT_KEY, logChannelKey, Setting } from "@shelby/core";
import { idsFromValue, toId, type SettingsStore } from "@shelby/db";
import { infoEmbed } from "@shelby/discord";
import { ButtonStyle, type EmbedBuilder, type Guild } from "discord.js";
import { getFilterSettings } from "../../../shared/wordfilter";
import type { SettingsPanel } from "../panel";

export type Status = "ok" | "warn" | "off";
export const STATUS_ICON: Record<Status, string> = { ok: "✅", warn: "⚠️", off: "⚪" };

export interface StatusLine {
  /** Подпись строки (и кнопки быстрого перехода). */
  label: string;
  status: Status;
  /** Уточнение после двоеточия: «нет форума», «выключено». */
  note?: string;
  /** Раздел, где это настраивается. */
  section: string;
}

export interface Overview {
  base: StatusLine[];
  modules: StatusLine[];
}

const MAX_QUICK_BUTTONS = 5;

/** Статусы обзора по настройкам. guild — чтобы заметить удалённые роли и каналы (null — не проверять). */
export async function overviewStatus(
  settings: Pick<SettingsStore, "getSetting">,
  guild: Pick<Guild, "roles" | "channels"> | null,
): Promise<Overview> {
  const get = (key: string) => settings.getSetting(key);
  const roleExists = (id: string | null) => id !== null && (guild === null || guild.roles.cache.has(id));
  const channelExists = (id: string | null) =>
    id !== null && (guild === null || guild.channels.cache.has(id));
  const channel = async (key: string) => toId(await get(key));
  const ids = async (key: string) => [...idsFromValue(await settings.getSetting(key, []))];

  /** Канал задан: ✅, удалён: ⚠️, не задан: обязательный — ⚠️, необязательный — ⚪. */
  const channelLine = async (
    key: string,
    label: string,
    section: string,
    required: boolean,
  ): Promise<StatusLine> => {
    const id = await channel(key);
    if (id === null)
      return { label, section, status: required ? "warn" : "off", note: required ? undefined : "выключено" };
    if (!channelExists(id)) return { label, section, status: "warn", note: "канал удалён" };
    return { label, section, status: "ok" };
  };
  const rolesLine = async (key: string, label: string, section: string): Promise<StatusLine> => {
    const list = await ids(key);
    if (list.length === 0) return { label, section, status: "warn" };
    if (!list.some(roleExists)) return { label, section, status: "warn", note: "роли удалены" };
    return { label, section, status: "ok" };
  };

  /** Повышение: без канала выключено, без роли 1 ранга подать заявку некому. */
  const promotionLine = async (): Promise<StatusLine> => {
    const line = await channelLine(Setting.PROMOTION_CHANNEL, "Повышение", "promotions", false);
    if (line.status !== "ok") return line;
    const roleId = await channel(Setting.PROMOTION_ROLE);
    if (roleId === null) return { ...line, status: "warn", note: "нет роли 1 ранга" };
    if (!roleExists(roleId)) return { ...line, status: "warn", note: "роль 1 ранга удалена" };
    return line;
  };

  const familyId = await channel(Setting.FAMILY_ROLE);
  const base: StatusLine[] = [
    await channelLine(Setting.VERIFY_CHANNEL, "Канал верификации", "main", true),
    familyId === null
      ? { label: "Семейная роль", section: "family", status: "warn" }
      : roleExists(familyId)
        ? { label: "Семейная роль", section: "family", status: "ok" }
        : { label: "Семейная роль", section: "family", status: "warn", note: "роль удалена" },
    await rolesLine(Setting.MANAGEMENT_ROLES, "Руководство", "staff"),
    await rolesLine(Setting.RECRUITER_ROLES, "Рекрутёры", "staff"),
    await channelLine(Setting.MANAGEMENT_ALERT_CHANNEL, "Канал руководства", "main", true),
    await channelLine(logChannelKey(LOG_DEFAULT_KEY), "Логи (общий канал)", "logs", true),
  ];

  const filter = await getFilterSettings(settings);
  const rosterRoles = await get(Setting.ROSTER);
  const hasRosterRoles = Boolean(
    rosterRoles && typeof rosterRoles === "object" && Object.keys(rosterRoles).length > 0,
  );
  const tasksForum = await channel(Setting.TASKS_FORUM);
  const hasAssignees =
    (await ids(Setting.TASK_ASSIGNEE_ROLES)).length > 0 ||
    (await ids(Setting.TASK_ASSIGNEE_USERS)).length > 0;
  const bpForum = await channel(Setting.BP_HELP_FORUM);
  const rosterChannel = await channel(Setting.ROSTER_CHANNEL);

  const modules: StatusLine[] = [
    await channelLine(Setting.BLACKLIST_CHANNEL, "Чёрный список", "blacklist", false),
    await channelLine(Setting.SUGGESTIONS_CHANNEL, "Предложения", "suggestions", false),
    await channelLine(Setting.CHANGE_REQUESTS_CHANNEL, "Смена ника и фракции", "changes", false),
    await promotionLine(),
    rosterChannel === null
      ? { label: "Состав", section: "roster", status: "off", note: "выключено" }
      : hasRosterRoles
        ? { label: "Состав", section: "roster", status: "ok" }
        : { label: "Состав", section: "roster", status: "warn", note: "нет ролей рангов" },
    tasksForum === null
      ? { label: "Задачи", section: "tasks", status: "off", note: "выключено" }
      : hasAssignees
        ? { label: "Задачи", section: "tasks", status: "ok" }
        : { label: "Задачи", section: "tasks", status: "warn", note: "нет исполнителей" },
    bpForum === null
      ? { label: "Помощь с БП", section: "bphelp", status: "off", note: "выключено" }
      : (await get(Setting.BP_HELP_PANEL))
        ? { label: "Помощь с БП", section: "bphelp", status: "ok" }
        : { label: "Помощь с БП", section: "bphelp", status: "warn", note: "панель не опубликована" },
    await channelLine(Setting.TRANSPORT_CHANNEL, "Транспорт", "transport", false),
    await channelLine(Setting.BIRTHDAY_CHANNEL, "Дни рождения", "birthdays", false),
    await channelLine(Setting.TEMP_VOICE_CREATOR, "Временные каналы", "tempvoice", false),
    await channelLine(Setting.NEWS_CHANNEL, "Новости", "news", false),
    !filter.enabled
      ? { label: "Фильтр слов", section: "wordfilter", status: "off", note: "выключено" }
      : filter.words.length > 0
        ? { label: "Фильтр слов", section: "wordfilter", status: "ok" }
        : { label: "Фильтр слов", section: "wordfilter", status: "warn", note: "нет слов" },
  ];
  return { base, modules };
}

const line = (item: StatusLine) =>
  `${STATUS_ICON[item.status]} ${item.label}${item.note ? `: ${item.note}` : ""}`;

/** Эмбед обзора и разделы для кнопок быстрого перехода. */
export function overviewEmbed(overview: Overview): { embed: EmbedBuilder; quick: StatusLine[] } {
  const done = overview.base.filter((item) => item.status === "ok").length;
  const total = overview.base.length;
  const problems = [...overview.base, ...overview.modules].filter((item) => item.status === "warn");
  const description =
    problems.length === 0
      ? `Всё обязательное настроено (${done} из ${total}). Раздел — в списке ниже.`
      : `Настроено ${done} из ${total} обязательных. Начни с отмеченных ⚠️: кнопки ниже ведут сразу в нужный раздел.`;
  const embed = infoEmbed("", description);
  embed.addFields(
    { name: "Основа", value: overview.base.map(line).join("\n"), inline: true },
    { name: "Модули", value: overview.modules.map(line).join("\n"), inline: true },
  );
  return { embed, quick: problems.slice(0, MAX_QUICK_BUTTONS) };
}

export async function buildOverview(panel: SettingsPanel): Promise<EmbedBuilder> {
  const { embed, quick } = overviewEmbed(await overviewStatus(panel.ctx.settings, panel.origin.guild));
  const seen = new Set<string>();
  for (const item of quick) {
    const label = item.note ? `${item.label}: ${item.note}` : item.label;
    if (seen.has(label)) continue;
    seen.add(label);
    panel.items.button(label, (i) => panel.goTo(i, item.section), 1, ButtonStyle.Secondary, { emoji: "⚠️" });
  }
  return embed;
}
