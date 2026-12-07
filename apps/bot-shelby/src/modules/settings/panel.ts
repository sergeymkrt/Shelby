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
  DiscordAPIError,
  MessageFlags,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  type AutocompleteInteraction,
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
import { searchSections } from "./search";
import { SECTION_BUILDERS } from "./sections";

export const PANEL_TIMEOUT = 600;

/** Группы разделов в списке и их порядок. */
export const SECTION_GROUPS: [string, string[]][] = [
  ["Основа", ["main", "family", "staff", "autoroles", "factions", "logs"]],
  [
    "Модули",
    [
      "news",
      "tempvoice",
      "blacklist",
      "suggestions",
      "changes",
      "promotions",
      "roster",
      "casepanel",
      "birthdays",
      "tasks",
      "bphelp",
      "transport",
    ],
  ],
  ["Служебное", ["punish", "wordfilter", "access", "rules"]],
];

export const SECTIONS: Record<string, [string, string]> = {
  overview: ["Обзор", "Сводка всех настроек"],
  main: ["Каналы", "Верификация и КД на неё, приветствие, руководство"],
  family: ["Семейные роли", "Обязательная роль и доп. роли при принятии"],
  staff: ["Руководство и рекрутёры", "Роли руководства, старшего состава и рекрутёров"],
  autoroles: ["Автороли", "Роли для всех, кто заходит на сервер"],
  factions: ["Фракции", "Роль для каждой фракции из анкеты"],
  news: ["Новости и ЛС", "Канал новостей, приветствие в личку"],
  tempvoice: ["Временные каналы", "Голосовые каналы по заходу"],
  blacklist: ["Чёрный список", "Канал списка, уведомления, кто ведёт ЧС"],
  suggestions: ["Предложения", "Канал предложений и панель подачи"],
  changes: ["Смена ника и фракции", "Канал заявок и панель подачи"],
  promotions: ["Повышение", "Роль 1 ранга, канал запросов на повышение и панель"],
  roster: ["Состав", "Роли рангов и канал актуального состава семьи"],
  casepanel: ["Панель дел", "Панель личных дел для руководства"],
  birthdays: ["Дни рождения", "Канал и текст поздравлений"],
  tasks: ["Задачи", "Форум задач, панель, исполнители"],
  bphelp: ["Помощь с БП", "Форум заявок на помощь с боевым пропуском"],
  transport: ["Транспорт", "Машины семьи, канал списка, лимит броней"],
  punish: ["Наказания и баллы", "Баллы за контракты и выговоры, мало баллов, список выговоров"],
  wordfilter: ["Фильтр слов", "Запрещённые слова и что делать при их обнаружении"],
  access: ["Доступ к командам", "Какие роли какими командами пользуются"],
  logs: ["Логи", "Лог-каналы по категориям"],
  rules: ["Правила", "Правила в JSON-формате"],
};

/** Поиск раздела: ключи подходящих, пустой запрос — все в порядке списка. */
export function findSections(query: string): string[] {
  return searchSections(
    query,
    SECTION_GROUPS.flatMap(([, keys]) =>
      keys.map((key): [string, string, string] => [key, ...SECTIONS[key]!]),
    ),
  );
}

/** Раздел из параметра команды: ключ из подсказки или введённый текст (тогда — самый подходящий). */
export function resolveSection(value: string): string | null {
  if (Object.hasOwn(SECTIONS, value)) return value;
  return findSections(value)[0] ?? null;
}

/** Подсказки параметра «раздел». */
export async function autocompleteSection(
  _ctx: BotContext,
  interaction: AutocompleteInteraction,
): Promise<void> {
  await interaction.respond(
    findSections(interaction.options.getFocused())
      .slice(0, 25)
      .map((key) => ({ name: sliceChars(SECTIONS[key]!.join(" — "), 100), value: key })),
  );
}

/** Списки ролей в настройках: ключ → подпись в логах и сообщениях. */
export const ROLE_LISTS: Record<string, string> = {
  [Setting.MANAGEMENT_ROLES]: "Роли руководства",
  [Setting.RECRUITER_ROLES]: "Роли рекрутёров",
  [Setting.HIGH_STAFF_ROLES]: "Роли старшего состава",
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
    const payload = { content: note ?? "", embeds: [embed], components: this.items.build() };
    if (!(interaction.replied || interaction.deferred)) return editPanel(interaction, payload);
    try {
      await editPanel(interaction, payload);
    } catch (error) {
      if (!(error instanceof DiscordAPIError) || error.status !== 404) throw error;
      // Сообщения панели уже нет: его закрыли, или удалили канал/ветку, где открыли /настройки
      // (например, старую панель помощи с БП при публикации новой). Действие уже выполнено.
      try {
        await interaction.followUp({ content: note || "Готово.", flags: MessageFlags.Ephemeral });
      } catch (err) {
        if (!(err instanceof DiscordAPIError)) throw err;
      }
    }
  }

  async build(): Promise<EmbedBuilder> {
    this.items = new PanelItems("settings");
    // Ряд 0 — список разделов (в разделе первым пунктом идёт «Обзор»), разделы используют ряды 1–4.
    this.items.select(
      this.sectionSelect(),
      (i) => this.onSection(i, selectValues(i)[0]!),
      0,
      "settings:section",
    );
    const embed = await SECTION_BUILDERS[this.section]!(this);
    const title = this.section === "overview" ? "Настройки" : `Настройки · ${SECTIONS[this.section]![0]}`;
    embed.setTitle(sliceChars(title, 256));
    return embed;
  }

  /** Список разделов по группам: группа — в описании под названием. */
  private sectionSelect(): StringSelectMenuBuilder {
    const options = [];
    if (this.section !== "overview") {
      options.push({ label: "◀ Обзор", value: "overview", description: "Что настроено, а чего не хватает" });
    }
    for (const [group, keys] of SECTION_GROUPS) {
      for (const key of keys) {
        const [label, description] = SECTIONS[key]!;
        options.push({
          label,
          value: key,
          description: sliceChars(`${group} · ${description}`, 100),
          default: key === this.section,
        });
      }
    }
    return new StringSelectMenuBuilder()
      .setPlaceholder(this.section === "overview" ? "Выбери раздел…" : "Другой раздел…")
      .addOptions(options);
  }

  /** Перейти в раздел (кнопки обзора и список разделов). */
  async goTo(interaction: MessageComponentInteraction, section: string) {
    await this.onSection(interaction, section);
  }

  private async onSection(interaction: MessageComponentInteraction, section: string) {
    this.section = section;
    this.confirm = null;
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

/** Открывает /настройки, с параметром «раздел» — сразу на нём. */
export async function openSettings(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const panel = new SettingsPanel(ctx, interaction);
  const query = interaction.options.getString("раздел");
  const section = query === null ? "overview" : resolveSection(query);
  panel.section = section ?? "overview";
  const embed = await panel.build();
  await interaction.reply({
    content: section === null ? "Такого раздела не нашлось, вот обзор." : "",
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
