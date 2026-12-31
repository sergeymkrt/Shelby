/**
 * Разделы /настройки для модулей: чёрный список, предложения, смена ника и фракции, состав, панель дел,
 * задачи, помощь с БП, дни рождения.
 */
import {
  ageOn,
  compareIds,
  fromIso,
  isBirthday,
  mskToday,
  parseTime,
  pickGreeting,
  pyStrip,
  Setting,
  sliceChars,
} from "@shelby/core";
import { getIdsSetting, getUser, listBirthdays, listBlacklist, toId } from "@shelby/db";
import {
  discordErrorText,
  ensureForumTags,
  ForumTagLimitError,
  getChiefRecruiterId,
  infoEmbed,
  isForbidden,
  POSTABLE_TYPES,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ButtonStyle,
  ChannelFlags,
  ChannelSelectMenuBuilder,
  ChannelType,
  DiscordAPIError,
  ForumChannel,
  MessageFlags,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  type EmbedBuilder,
  type GuildMember,
  type MessageComponentInteraction,
} from "discord.js";
import { showModal } from "../../../framework/modals";
import { selectValues } from "../../../framework/panel";
import { birthdayText, birthdayTime, buildGreeting, rescheduleBirthdays } from "../../birthdays";
import { panelPayload as suggestionsPanel } from "../../suggestions";
import { refreshBlacklist } from "../../../shared/blacklist";
import { publishPanel as publishBpPanel, TAGS as BP_TAGS } from "../../../shared/bphelp";
import { type ButtonPanelKind, rememberPanel } from "../../../shared/panelLocations";
import { panelPayload as caseFilesPanel } from "../../../shared/casefiles";
import { panelPayload as changeRequestsPanel } from "../../../shared/changerequests";
import { panelPayload as promotionsPanel } from "../../../shared/promotions";
import { getRosterRoles, refreshRoster, ROLE_LABELS } from "../../../shared/roster";
import { panelPayload as tasksPanel, TAGS as TASK_TAGS } from "../../../shared/tasks";
import { channelText, checkRole, roleText, rolesText } from "../format";
import type { SettingsPanel } from "../panel";

const CHIEF_LABEL = "Chief Recruits";
const get = (panel: SettingsPanel, key: string, fallback?: unknown) =>
  panel.ctx.settings.getSetting(key, fallback);
const same = (a: unknown, b: unknown) => a !== null && a !== undefined && String(a) === String(b);

function channelPicker(
  panel: SettingsPanel,
  placeholder: string,
  types: readonly ChannelType[],
  run: (i: MessageComponentInteraction, channelId: string) => Promise<void>,
  row: number,
) {
  panel.items.select(
    new ChannelSelectMenuBuilder().setPlaceholder(placeholder).setChannelTypes(...types),
    (i) => run(i, selectValues(i)[0]!),
    row,
  );
}

/** Публикует панель модуля в выбранный канал (send_to с названием публикации для форума). */
async function publishPanel(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  kind: ButtonPanelKind,
  channelId: string,
  threadName: string,
  payload: Parameters<typeof sendTo>[2],
  logText: string,
): Promise<void> {
  await interaction.deferUpdate();
  const channel = await resolveChannel(panel.ctx.client, channelId);
  if (!channel) {
    await panel.rerender(interaction, "❌ Канал не найден.");
    return;
  }
  let url: string;
  try {
    const message = await sendTo(channel as Parameters<typeof sendTo>[0], threadName, payload);
    url = message.url;
    await rememberPanel(panel.ctx, kind, message);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await panel.rerender(interaction, `❌ Не удалось опубликовать: ${discordErrorText(error)}`);
    return;
  }
  await panel.logChange(interaction.user, `${logText}: ${url}`);
  await panel.rerender(interaction, `✅ Панель опубликована: ${url}`);
}

// ---------- Чёрный список ----------

export async function buildBlacklist(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ping = Boolean(await get(panel, Setting.BLACKLIST_PING, true));
  const showReason = Boolean(await get(panel, Setting.BLACKLIST_SHOW_REASON, true));
  const notify = await get(panel, Setting.BLACKLIST_NOTIFY_CHANNEL);
  const embed = infoEmbed(
    "",
    "Команды: `/чс занести`, `/чс изменить`, `/чс вынести`, `/чс проверить`. Вносить, менять и выносить " +
      "могут руководство и роли из списка ниже. Человека из ЧС бот не кикает: при входе на сервер и при " +
      "подаче заявки приходит уведомление, а принять такую заявку нельзя (в ветке заявки причина не пишется).",
  );
  embed.addFields(
    { name: "Канал списка", value: channelText(await get(panel, Setting.BLACKLIST_CHANNEL)), inline: true },
    { name: "Уведомления", value: notify ? channelText(notify) : "канал руководства", inline: true },
    { name: "Записей в ЧС", value: String((await listBlacklist(panel.ctx.db)).length), inline: true },
    {
      name: "Опции",
      value:
        `Тег руководства и рекрутёров: ${ping ? "да" : "нет"}\n` +
        `Причина в списке в канале: ${showReason ? "да" : "нет"}`,
      inline: false,
    },
  );
  const types = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
  channelPicker(
    panel,
    "Канал с актуальным списком ЧС",
    types,
    (i, id) => onBlChannel(panel, i, Setting.BLACKLIST_CHANNEL, id),
    1,
  );
  channelPicker(
    panel,
    "Канал уведомлений о людях из ЧС",
    types,
    (i, id) => onBlChannel(panel, i, Setting.BLACKLIST_NOTIFY_CHANNEL, id),
    2,
  );
  const roles = await panel.roleListSelect(
    Setting.BLACKLIST_ROLES,
    "Кто ещё ведёт ЧС (кроме руководства)",
    3,
  );
  embed.addFields({
    name: "Ведут ЧС, кроме руководства",
    value: sliceChars(rolesText(roles), 1024),
    inline: false,
  });

  const toggle = async (i: MessageComponentInteraction, key: string, current: boolean) => {
    await i.deferUpdate();
    await panel.ctx.settings.setSetting(key, !current, i.user.id);
    const label = key === Setting.BLACKLIST_PING ? "Тег в уведомлениях о ЧС" : "Причина в списке ЧС";
    await panel.logChange(i.user, `${label}: ${!current ? "да" : "нет"}`);
    if (key === Setting.BLACKLIST_SHOW_REASON) await refreshBlacklist(panel.ctx);
    await panel.rerender(i);
  };
  panel.items.button(
    `Тег: ${ping ? "вкл" : "выкл"}`,
    (i) => toggle(i, Setting.BLACKLIST_PING, ping),
    4,
    ButtonStyle.Primary,
  );
  panel.items.button(
    `Причина в списке: ${showReason ? "да" : "нет"}`,
    (i) => toggle(i, Setting.BLACKLIST_SHOW_REASON, showReason),
    4,
    ButtonStyle.Primary,
  );
  panel.items.button(
    "Обновить список",
    async (i) => {
      await i.deferUpdate();
      const problem = await refreshBlacklist(panel.ctx);
      await panel.rerender(i, problem ? `⚠️ ${problem}` : "✅ Список в канале обновлён.");
    },
    4,
    ButtonStyle.Primary,
  );
  if (notify) {
    panel.items.button(
      "Уведомления в канал руководства",
      async (i) => {
        await panel.ctx.settings.deleteSetting(Setting.BLACKLIST_NOTIFY_CHANNEL);
        await panel.logChange(i.user, "Уведомления о ЧС: в канал руководства");
        await panel.rerender(i, "✅ Уведомления о ЧС идут в канал руководства.");
      },
      4,
      ButtonStyle.Primary,
    );
  }
  return embed;
}

async function onBlChannel(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  key: string,
  channelId: string,
) {
  await interaction.deferUpdate();
  const settings = panel.ctx.settings;
  if (key === Setting.BLACKLIST_CHANNEL && !same(await settings.getSetting(key), channelId)) {
    await settings.deleteSetting(Setting.BLACKLIST_MESSAGES); // в новом канале список публикуется заново
  }
  await settings.setSetting(key, BigInt(channelId), interaction.user.id);
  const label = key === Setting.BLACKLIST_CHANNEL ? "Канал списка ЧС" : "Канал уведомлений о ЧС";
  await panel.logChange(interaction.user, `${label}: <#${channelId}>`);
  let note = `✅ ${label}: <#${channelId}>`;
  if (key === Setting.BLACKLIST_CHANNEL) {
    const problem = await refreshBlacklist(panel.ctx);
    note += problem ? `\n⚠️ ${problem}` : ". Список опубликован.";
  }
  await panel.rerender(interaction, note);
}

// ---------- Предложения, смена ника и фракции, панель дел ----------

export async function buildSuggestions(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Участник жмёт «Предложить» в панели и заполняет форму. Предложение уходит в канал предложений " +
      "с анонимным голосованием 👍 / 👎 (видно только количество голосов), руководство принимает или " +
      "отклоняет его кнопками, автору приходит решение в ЛС.\n\n" +
      "Канал предложений может быть форумом: каждое предложение станет отдельной публикацией.",
  );
  embed.addFields({
    name: "Канал предложений",
    value: channelText(await get(panel, Setting.SUGGESTIONS_CHANNEL)),
    inline: false,
  });
  channelPicker(
    panel,
    "Канал, куда приходят предложения",
    [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum],
    async (i, id) => {
      await panel.ctx.settings.setSetting(Setting.SUGGESTIONS_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал предложений: <#${id}>`);
      await panel.rerender(i, `✅ Предложения приходят в <#${id}>.`);
    },
    1,
  );
  channelPicker(
    panel,
    "Опубликовать панель «Предложить» в…",
    POSTABLE_TYPES,
    (i, id) =>
      publishPanel(
        panel,
        i,
        "suggestions",
        id,
        "Предложения",
        suggestionsPanel(),
        "Панель предложений опубликована",
      ),
    2,
  );
  return embed;
}

export async function buildChanges(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Участник жмёт «Сменить ник» или «Сменить фракцию» в панели и заполняет форму. Заявка приходит " +
      "руководству в канал заявок с кнопками «Одобрить» / «Отказать». После одобрения бот обновляет " +
      "личное дело и ник на сервере или роль фракции, заявителю в ЛС приходит результат.\n\n" +
      "Подать заявку может только участник семьи, одну заявку каждого вида за раз. " +
      "Канал заявок может быть форумом: каждая заявка станет отдельной публикацией.",
  );
  embed.addFields({
    name: "Канал заявок",
    value: channelText(await get(panel, Setting.CHANGE_REQUESTS_CHANNEL)),
    inline: false,
  });
  channelPicker(
    panel,
    "Канал руководства, куда приходят заявки",
    [ChannelType.GuildText, ChannelType.GuildForum],
    async (i, id) => {
      await panel.ctx.settings.setSetting(Setting.CHANGE_REQUESTS_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал заявок на смену ника/фракции: <#${id}>`);
      await panel.rerender(i, `✅ Заявки приходят в <#${id}>.`);
    },
    1,
  );
  channelPicker(
    panel,
    "Опубликовать панель заявок в…",
    POSTABLE_TYPES,
    (i, id) =>
      publishPanel(
        panel,
        i,
        "changerequests",
        id,
        "Смена ника и фракции",
        changeRequestsPanel(),
        "Панель заявок на смену опубликована",
      ),
    2,
  );
  return embed;
}

export async function buildPromotions(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Для тех, кого приняли на 1 ранг до смены фамилии. Человек с ролью 1 ранга жмёт «Подать на повышение», " +
      "указывает новый ник в игре и прикладывает скриншот УДО или паспорта. Заявка приходит в канал " +
      "запросов с тегом Chief рекрутёров и ролей руководства.\n\n" +
      "Решают руководство, Chief рекрутёров и рекрутёры. При одобрении выбирают роли из «Доп. ролей при " +
      "принятии» («Семейные роли»): бот выдаёт их, снимает остальные доп. роли и роль 1 ранга, обновляет " +
      "ник в деле и на сервере. При отказе нужна причина, она придёт заявителю в ЛС.",
  );
  embed.addFields(
    { name: "Роль 1 ранга", value: roleText(await get(panel, Setting.PROMOTION_ROLE)), inline: true },
    {
      name: "Канал запросов",
      value: channelText(await get(panel, Setting.PROMOTION_CHANNEL)),
      inline: true,
    },
    {
      name: "Роли на выбор",
      value: rolesText(await getIdsSetting(panel.ctx.settings, Setting.FAMILY_EXTRA_ROLES)),
      inline: false,
    },
  );
  panel.items.select(
    new RoleSelectMenuBuilder().setPlaceholder("Роль 1 ранга (до смены фамилии)"),
    async (i) => {
      const role = i.guild?.roles.cache.get(selectValues(i)[0]!);
      const me = i.guild?.members.me;
      if (!role || !me) return panel.rerender(i, "❌ Роль не найдена.");
      const problem = checkRole(role, me);
      if (problem) return panel.rerender(i, `❌ ${problem}: снять её при повышении бот не сможет.`);
      await panel.ctx.settings.setSetting(Setting.PROMOTION_ROLE, BigInt(role.id), i.user.id);
      await panel.logChange(i.user, `Роль 1 ранга для повышения: ${role.toString()}`);
      await panel.rerender(i, `✅ Подать на повышение может роль ${role.toString()}.`);
    },
    1,
  );
  channelPicker(
    panel,
    "Канал запросов на повышение",
    [ChannelType.GuildText, ChannelType.GuildForum],
    async (i, id) => {
      await panel.ctx.settings.setSetting(Setting.PROMOTION_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал запросов на повышение: <#${id}>`);
      await panel.rerender(i, `✅ Заявки на повышение приходят в <#${id}>.`);
    },
    2,
  );
  channelPicker(
    panel,
    "Опубликовать панель повышения в…",
    POSTABLE_TYPES,
    (i, id) =>
      publishPanel(
        panel,
        i,
        "promotions",
        id,
        "Повышение",
        promotionsPanel(),
        "Панель повышения опубликована",
      ),
    3,
  );
  return embed;
}

export async function buildCasepanel(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Публичное сообщение с кнопкой «📁 Открыть панель дел». Нажав её, руководство видит (только само) " +
      "список личных дел по 25 на страницу и поиск по нику в игре, имени, статику, Discord ID и username. " +
      "Остальным кнопка отвечает, что доступ только у руководства.\n\n" +
      "Опубликуй панель в канале руководства.",
  );
  channelPicker(
    panel,
    "Опубликовать панель дел в…",
    POSTABLE_TYPES,
    (i, id) =>
      publishPanel(panel, i, "casefiles", id, "Личные дела", caseFilesPanel(), "Панель дел опубликована"),
    1,
  );
  return embed;
}

// ---------- Состав ----------

export async function buildRoster(panel: SettingsPanel): Promise<EmbedBuilder> {
  const rosterKey = (panel.state.rosterKey as string | undefined) ?? Object.keys(ROLE_LABELS)[0]!;
  panel.state.rosterKey = rosterKey;
  const mapping = await getRosterRoles(panel.ctx.settings);
  const channel = await get(panel, Setting.ROSTER_CHANNEL);
  const chief = await getChiefRecruiterId(panel.ctx.settings);
  const lines = Object.entries(ROLE_LABELS).map(
    ([key, label]) => `**${label}**: ${roleText(mapping.get(key))}`,
  );
  const embed = infoEmbed(
    "",
    "Бот держит в канале актуальный состав семьи по рангам сверху вниз и сам обновляет его, " +
      "когда у кого-то меняются роли. Человек стоит в самом высоком своём ранге.\n\n" +
      "**Chief Recruits** — человек из раздела «Руководство и рекрутёры» (своей роли у него нет): он " +
      "подписан «(Chief Recruits)» в своём ранге и ещё раз выводится в начале раздела Recruits. " +
      "Если состав не влезает в одно сообщение, бот продолжает его в следующих.\n\n" +
      "Выбери ранг, затем роль. Ранг без роли в составе не показывается.\n\n" +
      lines.join("\n") +
      `\n\n**${CHIEF_LABEL}**: ${chief ? `<@${chief}>` : "не задан"}`,
  );
  embed.addFields({ name: "Канал состава", value: channelText(channel), inline: false });
  panel.items.select(
    new StringSelectMenuBuilder().setPlaceholder("Ранг").addOptions(
      Object.entries(ROLE_LABELS).map(([key, label]) => ({
        label,
        value: key,
        default: key === rosterKey,
      })),
    ),
    async (i) => {
      panel.state.rosterKey = selectValues(i)[0]!;
      await panel.rerender(i);
    },
    1,
  );
  const label = ROLE_LABELS[rosterKey]!;
  panel.items.select(
    new RoleSelectMenuBuilder().setPlaceholder(`Роль ранга ${label}`),
    (i) => onRosterRole(panel, i),
    2,
  );
  channelPicker(
    panel,
    "Канал состава",
    [ChannelType.GuildText, ChannelType.GuildAnnouncement],
    async (i, id) => {
      await i.deferUpdate();
      if (!same(await get(panel, Setting.ROSTER_CHANNEL), id)) {
        await panel.ctx.settings.deleteSetting(Setting.ROSTER_MESSAGES); // в новом канале состав публикуется заново
      }
      await panel.ctx.settings.setSetting(Setting.ROSTER_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал состава: <#${id}>`);
      const problem = await refreshRoster(panel.ctx);
      await panel.rerender(i, problem ? `⚠️ ${problem}` : `✅ Состав опубликован в <#${id}>.`);
    },
    3,
  );
  panel.items.button(
    "Обновить состав",
    async (i) => {
      await i.deferUpdate();
      const problem = await refreshRoster(panel.ctx);
      await panel.rerender(i, problem ? `⚠️ ${problem}` : "✅ Состав обновлён.");
    },
    4,
    ButtonStyle.Success,
    { disabled: !channel },
  );
  panel.items.button(
    sliceChars(`Убрать роль ${label}`, 80),
    async (i) => {
      await i.deferUpdate();
      const current = await getRosterRoles(panel.ctx.settings);
      current.delete(rosterKey);
      await rosterSaved(panel, i, current, `Состав, ${label}: роль убрана`);
    },
    4,
    ButtonStyle.Danger,
    { disabled: !mapping.has(rosterKey) },
  );
  return embed;
}

async function rosterSaved(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  mapping: Map<string, string>,
  text: string,
) {
  if (mapping.size > 0) {
    await panel.ctx.settings.setSetting(
      Setting.ROSTER,
      Object.fromEntries([...mapping].map(([k, v]) => [k, BigInt(v)])),
      interaction.user.id,
    );
  } else {
    await panel.ctx.settings.deleteSetting(Setting.ROSTER);
  }
  await panel.logChange(interaction.user, text);
  const problem = await refreshRoster(panel.ctx);
  await panel.rerender(interaction, `✅ ${text}` + (problem ? `\n⚠️ ${problem}` : ""));
}

async function onRosterRole(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  await interaction.deferUpdate();
  const guild = interaction.guild!;
  const role = guild.roles.cache.get(selectValues(interaction)[0]!);
  if (!role || role.id === guild.id) {
    await panel.rerender(interaction, "❌ Эту роль выбрать нельзя.");
    return;
  }
  const rosterKey = panel.state.rosterKey as string;
  const mapping = await getRosterRoles(panel.ctx.settings);
  const label = ROLE_LABELS[rosterKey]!;
  const taken = [...mapping]
    .filter(([k, v]) => v === role.id && k !== rosterKey)
    .map(([k]) => ROLE_LABELS[k]!);
  mapping.set(rosterKey, role.id);
  let text = `Состав, ${label}: ${role.toString()}`;
  if (taken.length > 0) text += ` (эта роль уже у ранга ${taken.join(", ")})`;
  await rosterSaved(panel, interaction, mapping, text);
}

// ---------- Задачи и помощь с БП ----------

/** Создаёт теги форума и дописывает итог к заметке (ensure_tags в разделах «Задачи» и «Помощь с БП»). */
async function tagsNote(forum: ForumChannel, tags: Record<string, string>): Promise<string> {
  try {
    const created = await ensureForumTags(forum, tags);
    return created.length > 0 ? ` Созданы теги: ${created.join(", ")}.` : "";
  } catch (error) {
    if (isForbidden(error))
      return "\n⚠️ Не удалось создать теги: дай боту право «Управлять каналами» в этом форуме.";
    if (error instanceof DiscordAPIError || error instanceof ForumTagLimitError) {
      return `\n⚠️ Не удалось создать теги: ${discordErrorText(error)}`;
    }
    throw error;
  }
}

export async function buildTasks(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Руководство и старший состав жмут «Отправить задачу» в панели, заполняет название, описание и приоритет (1/2/3) " +
      "и выбирает исполнителя: роль или человека из списков ниже. Задача становится публикацией в форуме " +
      "задач с тегом P1/P2/P3 и упоминанием исполнителя. Взять её может один исполнитель, завершить — " +
      "только взявший. Статистика за 30 дней — `/stats`.\n\n" +
      "Теги P1, P2, P3, «В работе», «Выполнено» бот создаёт в форуме сам (нужно право «Управлять каналами»).",
  );
  embed.addFields({
    name: "Форум задач",
    value: channelText(await get(panel, Setting.TASKS_FORUM)),
    inline: false,
  });
  channelPicker(
    panel,
    "Форум задач",
    [ChannelType.GuildForum],
    async (i, id) => {
      await i.deferUpdate();
      const forum = await resolveChannel(panel.ctx.client, id);
      if (!(forum instanceof ForumChannel)) {
        await panel.rerender(i, "❌ Нужен канал-форум.");
        return;
      }
      await panel.ctx.settings.setSetting(Setting.TASKS_FORUM, BigInt(forum.id), i.user.id);
      await panel.logChange(i.user, `Форум задач: ${forum.toString()}`);
      await panel.rerender(
        i,
        `✅ Задачи публикуются в ${forum.toString()}.` + (await tagsNote(forum, TASK_TAGS)),
      );
    },
    1,
  );
  channelPicker(
    panel,
    "Опубликовать панель «Отправить задачу» в…",
    POSTABLE_TYPES,
    (i, id) => publishPanel(panel, i, "tasks", id, "Задачи", tasksPanel(), "Панель задач опубликована"),
    2,
  );
  const roles = await panel.roleListSelect(
    Setting.TASK_ASSIGNEE_ROLES,
    "Роли-исполнители (можно несколько)",
    3,
  );
  const users = [...(await getIdsSetting(panel.ctx.settings, Setting.TASK_ASSIGNEE_USERS))].sort(compareIds);
  const userSelect = new UserSelectMenuBuilder()
    .setPlaceholder("Люди-исполнители (можно несколько)")
    .setMinValues(0)
    .setMaxValues(25);
  if (users.length > 0) userSelect.setDefaultUsers(users);
  panel.items.select(
    userSelect,
    async (i) => {
      const ids = selectValues(i);
      if (ids.length > 0) {
        await panel.ctx.settings.setSetting(
          Setting.TASK_ASSIGNEE_USERS,
          ids.map((v) => BigInt(v)),
          i.user.id,
        );
      } else {
        await panel.ctx.settings.deleteSetting(Setting.TASK_ASSIGNEE_USERS);
      }
      const mentions = ids.map((v) => `<@${v}>`).join(", ") || "список очищен";
      await panel.logChange(i.user, `Люди-исполнители задач: ${mentions}`);
      await panel.rerender(
        i,
        ids.length > 0 ? `✅ Люди-исполнители: ${ids.length}.` : "✅ Люди-исполнители: список очищен.",
      );
    },
    4,
  );
  embed.addFields(
    { name: "Роли-исполнители", value: sliceChars(rolesText(roles), 1024), inline: false },
    {
      name: "Люди-исполнители",
      value: sliceChars(users.map((v) => `<@${v}>`).join(", ") || "не заданы", 1024),
      inline: false,
    },
  );
  return embed;
}

export async function buildBphelp(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Участник жмёт «🆘 Нужна помощь с БП» в закреплённой публикации форума и коротко пишет, с чем помочь " +
      "(«Нужна помощь на арене»). Заявка становится публикацией с тегом «Открыто» и отмечает семейную роль. " +
      "Кто свободен — жмёт «🙋 Иду помогать»: бот пишет в ветке, кто идёт, и отмечает автора. " +
      "Кнопку «✅ Закрыто» может нажать автор или руководство: заявка получает тег «Закрыто».\n\n" +
      "**Каждый день в 07:00 по МСК бот удаляет все заявки**, кроме панели. Выбери для этого отдельный форум.\n\n" +
      "Права в форуме: участникам запретить «Создавать публикации» и разрешить «Отправлять сообщения в ветках»; " +
      "боту — «Создавать публикации», «Управлять ветками» и «Управлять каналами» (бот сам создаст теги).",
  );
  const forumId = await get(panel, Setting.BP_HELP_FORUM);
  const panelId = await get(panel, Setting.BP_HELP_PANEL);
  embed.addFields(
    { name: "Форум помощи", value: channelText(forumId), inline: false },
    { name: "Панель", value: panelId ? channelText(panelId) : "не опубликована", inline: false },
  );
  channelPicker(
    panel,
    "Форум помощи с БП",
    [ChannelType.GuildForum],
    async (i, id) => {
      await i.deferUpdate();
      const forum = await resolveChannel(panel.ctx.client, id);
      if (!(forum instanceof ForumChannel)) {
        await panel.rerender(i, "❌ Нужен канал-форум.");
        return;
      }
      if (same(await get(panel, Setting.TASKS_FORUM), forum.id)) {
        await panel.rerender(i, "❌ Это форум задач. Для помощи с БП нужен отдельный форум.");
        return;
      }
      await panel.ctx.settings.setSetting(Setting.BP_HELP_FORUM, BigInt(forum.id), i.user.id);
      await panel.logChange(i.user, `Форум помощи с БП: ${forum.toString()}`);
      const note = `✅ Заявки на помощь с БП публикуются в ${forum.toString()}. Теперь нажми «Опубликовать панель».`;
      await panel.rerender(i, note + (await tagsNote(forum, BP_TAGS)));
    },
    1,
  );
  panel.items.button(
    "Опубликовать панель",
    async (i) => {
      await i.deferUpdate();
      const forum = await resolveChannel(panel.ctx.client, toId(await get(panel, Setting.BP_HELP_FORUM)));
      if (!(forum instanceof ForumChannel)) {
        await panel.rerender(i, "❌ Сначала выбери форум помощи с БП.");
        return;
      }
      const oldPanel = toId(await get(panel, Setting.BP_HELP_PANEL));
      let thread;
      try {
        thread = await publishBpPanel(forum, oldPanel);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        await panel.rerender(i, `❌ Не удалось опубликовать: ${discordErrorText(error)}`);
        return;
      }
      await panel.ctx.settings.setSetting(Setting.BP_HELP_PANEL, BigInt(thread.id), i.user.id);
      await panel.logChange(i.user, `Панель помощи с БП опубликована: ${thread.toString()}`);
      let note = `✅ Панель опубликована: ${thread.toString()}`;
      if (!thread.flags.has(ChannelFlags.Pinned)) {
        note += "\n⚠️ Не удалось закрепить: дай боту право «Управлять ветками» в форуме.";
      }
      await panel.rerender(i, note);
    },
    2,
    ButtonStyle.Success,
    { disabled: !forumId, emoji: "🆘" },
  );
  return embed;
}

// ---------- Дни рождения ----------

export async function buildBirthdays(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const channel = await get(panel, Setting.BIRTHDAY_CHANNEL);
  const today = mskToday();
  const rows = await listBirthdays(ctx.db);
  const todayCount = rows.filter((row) => {
    const birthday = fromIso(row.birthday);
    return birthday !== null && isBirthday(birthday, today);
  }).length;
  const embed = infoEmbed(
    "",
    "Дата рождения указывается в анкете при верификации, руководство может поправить её в " +
      "`/дело-изменить`. Каждый день в заданное время (по Москве) бот поздравляет в выбранном канале " +
      "всех участников семьи, у кого день рождения. Родившихся 29 февраля в невисокосный год " +
      "поздравляет 28-го. Без канала поздравления выключены.\n\n" +
      "К тексту бот сам добавляет случайное пожелание и гифку и не повторяет их, пока не пройдёт весь " +
      "список. «Показать пример» каждый раз показывает новые.\n\n" +
      "Подстановки в тексте: `{user}` — упоминание, `{name}` — ник на сервере, " +
      "`{age}` — сколько исполняется («21 год»; если год рождения не указан — «ещё один год»), " +
      "`{server}` — название сервера.",
  );
  const template = await birthdayText(ctx);
  embed.addFields(
    { name: "Канал", value: channel ? channelText(channel) : "не задан (выключено)", inline: true },
    { name: "Время", value: `${await birthdayTime(ctx)} МСК`, inline: true },
    { name: "Дат в делах", value: `${rows.length}, сегодня именинников: ${todayCount}`, inline: true },
    { name: "Текст поздравления", value: sliceChars(template, 1024), inline: false },
  );
  channelPicker(
    panel,
    "Канал поздравлений",
    [ChannelType.GuildText, ChannelType.GuildAnnouncement],
    async (i, id) => {
      const target = i.guild!.channels.cache.get(id)!;
      await ctx.settings.setSetting(Setting.BIRTHDAY_CHANNEL, BigInt(target.id), i.user.id);
      await panel.logChange(i.user, `Канал поздравлений с днём рождения: ${target.toString()}`);
      let note = `✅ Поздравления приходят в ${target.toString()}.`;
      const perms = target.permissionsFor(i.guild!.members.me!);
      if (
        !perms?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
        ])
      ) {
        note += "\n⚠️ Боту нужны права «Видеть канал», «Отправлять сообщения» и «Встраивать ссылки».";
      }
      await panel.rerender(i, note);
      await rescheduleBirthdays(ctx);
    },
    1,
  );
  panel.items.button("Текст и время", (i) => onBirthdayEdit(panel, i), 2, ButtonStyle.Primary);
  panel.items.button(
    "Показать пример",
    async (i) => {
      const row = await getUser(ctx.db, i.user.id);
      const birthday = row ? fromIso(row.birthday) : null;
      const base = birthday ? ageOn(birthday, mskToday()) : 20;
      const age = base ? base + 1 : null;
      const [content, greeting] = buildGreeting(
        await birthdayText(ctx),
        i.member as GuildMember,
        age,
        i.guild!,
        pickGreeting({ wishes: [], gifs: [] }),
      );
      await i.reply({
        content: `Так выглядит поздравление:\n${content}`,
        embeds: [greeting],
        flags: MessageFlags.Ephemeral,
      });
    },
    2,
  );
  panel.items.button(
    "Выключить",
    async (i) => {
      await ctx.settings.deleteSetting(Setting.BIRTHDAY_CHANNEL);
      await panel.logChange(i.user, "Поздравления с днём рождения выключены");
      await panel.rerender(i, "✅ Поздравления выключены.");
    },
    2,
    ButtonStyle.Danger,
    { disabled: !channel },
  );
  return embed;
}

/** BirthdayModal: текст и время поздравления. */
async function onBirthdayEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const ctx = panel.ctx;
  await showModal(ctx, interaction, {
    owner: "BirthdayModal",
    title: "Поздравление с днём рождения",
    fields: [
      {
        customId: "text",
        label: "Текст ({user}, {name}, {age}, {server})",
        paragraph: true,
        maxLength: 2000,
        value: sliceChars(await birthdayText(ctx), 2000),
      },
      {
        customId: "time",
        label: "Время поздравления по Москве (ЧЧ:ММ)",
        maxLength: 5,
        value: await birthdayTime(ctx),
      },
    ],
    onSubmit: async (submitted) => {
      const text = pyStrip(submitted.fields.getTextInputValue("text"));
      const time = parseTime(submitted.fields.getTextInputValue("time"));
      if (!text) {
        await submitted.reply({ content: "Текст не может быть пустым.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (time === null) {
        await submitted.reply({
          content: "Время в формате ЧЧ:ММ, например 10:00.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await ctx.settings.setSetting(Setting.BIRTHDAY_TEXT, text, submitted.user.id);
      await ctx.settings.setSetting(Setting.BIRTHDAY_TIME, time, submitted.user.id);
      await panel.logChange(submitted.user, `Поздравления с днём рождения: текст изменён, время ${time}`);
      await panel.rerender(submitted, `✅ Сохранено. Поздравления в ${time} МСК.`);
      await rescheduleBirthdays(ctx);
    },
  });
}
