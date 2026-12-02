/**
 * /настройки: единая панель управления ботом (cogs/settings.py).
 *
 * Одна команда открывает эфемерное сообщение с выбором раздела. В каждом разделе свои выпадающие списки
 * ролей и каналов, кнопки и модалки. Панель обычная (не persistent): после таймаута её нужно открыть заново.
 */
import { compareIds, Setting, sliceChars } from "@shelby/core";
import { getIdsSetting } from "@shelby/db";
import { getGuildMember, isManagement } from "@shelby/discord";
import {
  ButtonStyle,
  MessageFlags,
  RoleSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type MessageComponentInteraction,
  type Role,
  type User,
} from "discord.js";
import {
  attachPanel,
  editPanel,
  PanelItems,
  selectValues,
  type PanelInteraction,
} from "../../framework/panel";
import type { BotContext } from "../../framework/types";
import { checkRole, rolesText } from "./format";
import { SECTION_BUILDERS } from "./sections";

export const PANEL_TIMEOUT = 600;

export const SECTIONS: Record<string, [string, string]> = {
  overview: ["Обзор", "Сводка всех настроек"],
  main: ["Каналы", "Верификация и КД на неё, приветствие, руководство"],
  family: ["Семейные роли", "Обязательная роль и доп. роли при принятии"],
  staff: ["Руководство и рекрутёры", "Роли с доступом к модерации и заявкам"],
  autoroles: ["Автороли", "Роли для всех, кто заходит на сервер"],
  factions: ["Фракции", "Роль для каждой фракции из анкеты"],
  news: ["Новости и ЛС", "Канал новостей, приветствие в личку"],
  tempvoice: ["Временные каналы", "Голосовые каналы по заходу"],
  blacklist: ["Чёрный список", "Канал списка, уведомления, кто ведёт ЧС"],
  suggestions: ["Предложения", "Канал предложений и панель подачи"],
  changes: ["Смена ника и фракции", "Канал заявок и панель подачи"],
  roster: ["Состав", "Роли рангов и канал актуального состава семьи"],
  casepanel: ["Панель дел", "Панель личных дел для руководства"],
  birthdays: ["Дни рождения", "Канал и текст поздравлений"],
  tasks: ["Задачи", "Форум задач, панель, исполнители"],
  bphelp: ["Помощь с БП", "Форум заявок на помощь с боевым пропуском"],
  punish: ["Наказания и баллы", "Баллы за контракты и выговоры, мало баллов, список выговоров"],
  wordfilter: ["Фильтр слов", "Запрещённые слова и что делать при их обнаружении"],
  access: ["Доступ к командам", "Какие роли какими командами пользуются"],
  logs: ["Логи", "Лог-каналы по категориям"],
  rules: ["Правила", "Правила в JSON-формате"],
};

/** Списки ролей в настройках: ключ → подпись в логах и сообщениях. */
export const ROLE_LISTS: Record<string, string> = {
  [Setting.MANAGEMENT_ROLES]: "Роли руководства",
  [Setting.RECRUITER_ROLES]: "Роли рекрутёров",
  [Setting.AUTOROLES]: "Автороли",
  [Setting.BLACKLIST_ROLES]: "Роли, которые ведут ЧС",
  [Setting.TASK_ASSIGNEE_ROLES]: "Роли-исполнители задач",
  [Setting.LOW_POINTS_ROLES]: "Кого тегать, когда мало баллов",
  [Setting.FAMILY_EXTRA_ROLES]: "Доп. роли при принятии",
  [Setting.WORD_FILTER_EXEMPT_ROLES]: "Роли, которых не трогает фильтр слов",
};

/** Эти роли выдаёт бот, поэтому они должны быть ниже его роли. */
const GIVEN_BY_BOT = new Set<string>([Setting.AUTOROLES, Setting.FAMILY_EXTRA_ROLES]);

export class SettingsPanel {
  section = "overview";
  /** Ключ действия, ждущего повторного нажатия. */
  confirm: string | null = null;
  /** Свободное состояние разделов (выбранная категория логов, фракция, команда и т. п.). */
  state: Record<string, unknown> = {};
  items = new PanelItems("settings");

  constructor(
    readonly ctx: BotContext,
    readonly origin: ChatInputCommandInteraction,
  ) {}

  async logChange(actor: User, text: string, action = "setting_changed"): Promise<void> {
    await this.ctx.logger.log("settings", action, { actor, message: text });
  }

  async rerender(interaction: PanelInteraction, note: string | null = null): Promise<void> {
    const embed = await this.build();
    await editPanel(interaction, { content: note ?? "", embeds: [embed], components: this.items.build() });
  }

  async build(): Promise<EmbedBuilder> {
    this.items = new PanelItems("settings");
    if (this.section === "overview") {
      // Главное меню: кнопка на каждый раздел (по 5 кнопок в ряду).
      const sections = Object.keys(SECTIONS).filter((key) => key !== "overview");
      sections.forEach((key, index) => {
        this.items.button(
          SECTIONS[key]![0],
          (i) => this.onSection(i, key),
          Math.floor(index / 5),
          ButtonStyle.Primary,
        );
      });
    } else {
      // Навигация в разделе: ряд 0 всегда отдан под неё, разделы используют ряды 1–4.
      this.items.button("◀ Назад", (i) => this.onBack(i), 0);
    }
    const embed = await SECTION_BUILDERS[this.section]!(this);
    const title = this.section === "overview" ? "Настройки" : `Настройки › ${SECTIONS[this.section]![0]}`;
    embed.setTitle(sliceChars(title, 256));
    return embed;
  }

  private async onSection(interaction: MessageComponentInteraction, section: string) {
    this.section = section;
    this.confirm = null;
    await this.rerender(interaction);
  }

  private async onBack(interaction: MessageComponentInteraction) {
    this.confirm = null;
    this.section = "overview";
    await this.rerender(interaction);
  }

  // ---------- общие действия разделов ----------

  /** Мультивыбор ролей с текущими предвыбранными. Снять все отметки — очистить список. */
  async roleListSelect(key: string, placeholder: string, row: number): Promise<Set<string>> {
    const ids = await getIdsSetting(this.ctx.settings, key);
    const select = new RoleSelectMenuBuilder().setPlaceholder(placeholder).setMinValues(0).setMaxValues(25);
    if (ids.size > 0) select.setDefaultRoles([...ids].sort(compareIds));
    this.items.select(select, (i) => this.onRoleList(i, key), row);
    return ids;
  }

  async onRoleList(interaction: MessageComponentInteraction, key: string): Promise<void> {
    const guild = interaction.guild!;
    const me = guild.members.me!;
    const familyRole = await this.ctx.settings.getSetting(Setting.FAMILY_ROLE);
    const roles: Role[] = [];
    const problems: string[] = [];
    for (const value of selectValues(interaction)) {
      const role = guild.roles.cache.get(value);
      if (!role) continue;
      // Роли персонала бот не выдаёт, поэтому иерархия важна только для авторолей.
      let problem = GIVEN_BY_BOT.has(key)
        ? checkRole(role, me)
        : role.id === guild.id
          ? "@everyone выбрать нельзя"
          : null;
      if (problem === null && key === Setting.FAMILY_EXTRA_ROLES && String(familyRole) === role.id) {
        problem = `${role.toString()} уже обязательная семейная роль`;
      }
      if (problem) problems.push(problem);
      else roles.push(role);
    }
    const label = ROLE_LISTS[key]!;
    if (roles.length > 0) {
      await this.ctx.settings.setSetting(
        key,
        roles.map((role) => BigInt(role.id)),
        interaction.user.id,
      );
    } else {
      await this.ctx.settings.deleteSetting(key);
    }
    await this.logChange(interaction.user, `${label}: ${rolesText(roles.map((r) => r.id))}`);
    let note = roles.length > 0 ? `✅ ${label}: ${roles.length}.` : `✅ ${label}: список очищен.`;
    if (problems.length > 0) note += "\n⚠️ Пропущены: " + problems.join("; ");
    await this.rerender(interaction, sliceChars(note, 2000));
  }
}

/** Открывает /настройки. */
export async function openSettings(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const panel = new SettingsPanel(ctx, interaction);
  const embed = await panel.build();
  await interaction.reply({
    embeds: [embed],
    components: panel.items.build(),
    flags: MessageFlags.Ephemeral,
  });
  attachPanel(ctx, interaction, await interaction.fetchReply(), {
    owner: "SettingsPanel",
    timeoutSeconds: PANEL_TIMEOUT,
    errorReply: "Ошибка в панели настроек. Подробности в логе ошибок.",
    handlers: () => panel.items.handlers,
    timeoutText: "Панель закрыта по таймауту. Открой заново: `/настройки`.",
    check: async (i) => {
      if (await isManagement(await getGuildMember(i, ctx.config.serverId), ctx.env)) return true;
      await i.reply({ content: "Менять настройки может только руководство.", flags: MessageFlags.Ephemeral });
      return false;
    },
  });
}
