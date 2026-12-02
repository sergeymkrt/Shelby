/** Разделы /настройки: обзор, каналы, семейные роли, руководство и рекрутёры, автороли. */
import {
  cooldownMinutes,
  formatMinutes,
  MAX_COOLDOWN_MINUTES,
  parseDigits,
  pyStrip,
  Setting,
  sliceChars,
} from "@shelby/core";
import { getIdsSetting, listOpenApplicationsWithThreads } from "@shelby/db";
import { getChiefRecruiterId, infoEmbed, resolveChannel } from "@shelby/discord";
import {
  ButtonStyle,
  MessageFlags,
  ChannelSelectMenuBuilder,
  ChannelType,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  ThreadChannel,
  UserSelectMenuBuilder,
  type EmbedBuilder,
  type MessageComponentInteraction,
} from "discord.js";
import { selectValues } from "../../../framework/panel";
import { showModal } from "../../../framework/modals";
import { claimedByManagement, ensureChiefInThread } from "../../../shared/applications";
import { refreshRoster } from "../../../shared/roster";
import { channelText, checkRole, roleText, rolesText } from "../format";
import type { SettingsPanel } from "../panel";

const get = (panel: SettingsPanel, key: string) => panel.ctx.settings.getSetting(key);

// ---------- Обзор ----------

export async function buildOverview(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed("", "Выбери раздел кнопкой ниже. В каждом разделе есть «◀ Назад».");
  const ids = (key: string) => getIdsSetting(panel.ctx.settings, key);
  embed.addFields(
    {
      name: "Каналы",
      value:
        `Верификация: ${channelText(await get(panel, Setting.VERIFY_CHANNEL))}\n` +
        `Приветствие: ${channelText(await get(panel, Setting.WELCOME_CHANNEL))}\n` +
        `Руководство: ${channelText(await get(panel, Setting.MANAGEMENT_ALERT_CHANNEL))}\n` +
        `Список ЧС: ${channelText(await get(panel, Setting.BLACKLIST_CHANNEL))}\n` +
        `Предложения: ${channelText(await get(panel, Setting.SUGGESTIONS_CHANNEL))}\n` +
        `Заявки на смену ника/фракции: ${channelText(await get(panel, Setting.CHANGE_REQUESTS_CHANNEL))}\n` +
        `Поздравления: ${channelText(await get(panel, Setting.BIRTHDAY_CHANNEL))}\n` +
        `Форум задач: ${channelText(await get(panel, Setting.TASKS_FORUM))}\n` +
        `Помощь с БП: ${channelText(await get(panel, Setting.BP_HELP_FORUM))}`,
      inline: false,
    },
    {
      name: "Роли",
      value: sliceChars(
        `Семейная: ${roleText(await get(panel, Setting.FAMILY_ROLE))}\n` +
          `Доп. при принятии: ${rolesText(await ids(Setting.FAMILY_EXTRA_ROLES))}\n` +
          `Руководство: ${rolesText(await ids(Setting.MANAGEMENT_ROLES))}\n` +
          `Рекрутёры: ${rolesText(await ids(Setting.RECRUITER_ROLES))}\n` +
          `Автороли: ${rolesText(await ids(Setting.AUTOROLES))}`,
        1024,
      ),
      inline: false,
    },
    {
      name: "Правила",
      value: (await get(panel, Setting.RULES_MESSAGES)) ? "заданы в JSON" : "стандартный текст",
      inline: false,
    },
  );
  return embed;
}

// ---------- Каналы ----------

/** Выбор канала: сохраняет ID и показывает итог (для канала верификации — проверка прав бота). */
export async function onChannel(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  key: string,
  label: string,
): Promise<void> {
  const value = selectValues(interaction)[0]!;
  const guild = interaction.guild!;
  const channel = guild.channels.cache.get(value);
  let note: string | null = null;
  if (key === Setting.VERIFY_CHANNEL && channel) {
    const perms = channel.permissionsFor(guild.members.me!);
    const missing = (
      [
        [PermissionFlagsBits.CreatePrivateThreads, "создавать приватные ветки"],
        [PermissionFlagsBits.ManageThreads, "управлять ветками"],
        [PermissionFlagsBits.ManageRoles, "управлять правами"],
        [PermissionFlagsBits.SendMessagesInThreads, "писать в ветках"],
      ] as const
    )
      .filter(([flag]) => !perms?.has(flag))
      .map(([, name]) => name);
    if (missing.length > 0) note = `⚠️ В ${channel.toString()} боту не хватает прав: ${missing.join(", ")}.`;
  }
  await panel.ctx.settings.setSetting(key, BigInt(value), interaction.user.id);
  await panel.logChange(interaction.user, `${label}: <#${value}>`);
  await panel.rerender(interaction, note ?? `✅ ${label}: <#${value}>`);
}

/** Список выбора канала с нужными типами. */
export function channelSelect(
  panel: SettingsPanel,
  key: string,
  placeholder: string,
  row: number,
  types: ChannelType[] = [ChannelType.GuildText],
  label = placeholder,
): void {
  panel.items.select(
    new ChannelSelectMenuBuilder().setPlaceholder(placeholder).setChannelTypes(...types),
    (i) => onChannel(panel, i, key, label),
    row,
  );
}

export async function buildMain(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed("", "Выбери канал или роль в списке, изменение сохранится сразу.");
  embed.addFields(
    { name: "Канал верификации", value: channelText(await get(panel, Setting.VERIFY_CHANNEL)), inline: true },
    {
      name: "Канал приветствия",
      value: channelText(await get(panel, Setting.WELCOME_CHANNEL)),
      inline: true,
    },
    {
      name: "Канал руководства",
      value: channelText(await get(panel, Setting.MANAGEMENT_ALERT_CHANNEL)),
      inline: true,
    },
  );
  const selects: [string, string][] = [
    [Setting.VERIFY_CHANNEL, "Канал верификации (панель заявок, ветки)"],
    [Setting.WELCOME_CHANNEL, "Канал приветствия новых участников"],
    [Setting.MANAGEMENT_ALERT_CHANNEL, "Канал уведомлений руководству"],
  ];
  selects.forEach(([key, placeholder], index) => channelSelect(panel, key, placeholder, index + 1));

  const cooldown = cooldownMinutes(await panel.ctx.settings.getSetting(Setting.VERIFY_COOLDOWN, 0));
  embed.addFields({
    name: "КД на верификацию после отказа",
    value: cooldown ? `${formatMinutes(cooldown)} (${cooldown} мин)` : "без КД",
    inline: false,
  });
  panel.items.button(
    "КД на верификацию",
    (i) => onVerifyCooldown(panel, i, cooldown),
    4,
    ButtonStyle.Primary,
  );
  return embed;
}

/** VerifyCooldownModal. */
async function onVerifyCooldown(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  minutes: number,
) {
  await showModal(panel.ctx, interaction, {
    owner: "VerifyCooldownModal",
    title: "КД на верификацию",
    fields: [
      {
        customId: "minutes",
        label: "КД после отказа, минут (0 — без КД)",
        maxLength: 6,
        value: String(minutes),
      },
    ],
    onSubmit: async (submitted) => {
      const raw = pyStrip(submitted.fields.getTextInputValue("minutes"));
      const value = parseDigits(raw);
      if (value === null || value > MAX_COOLDOWN_MINUTES) {
        await submitted.reply({
          content: `Нужно целое число минут от 0 до ${MAX_COOLDOWN_MINUTES}.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await panel.ctx.settings.setSetting(Setting.VERIFY_COOLDOWN, value, submitted.user.id);
      await panel.logChange(submitted.user, `КД на верификацию после отказа: ${formatMinutes(value)}`);
      await panel.rerender(submitted, `✅ КД на верификацию: ${formatMinutes(value)}.`);
    },
  });
}

// ---------- Семейные роли ----------

export async function buildFamily(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "**Семейная роль** обязательная: бот выдаёт её каждому принятому, по ней определяется, кто в семье " +
      "(личные дела, тег в новостях и предложениях, уход из семьи).\n\n" +
      "**Доп. роли** необязательные (например, «Новичок»). Если список не пустой, после нажатия «Принять» " +
      "рекрутёр отмечает, какие из них выдать (можно ни одной), и подтверждает принятие. " +
      "Роли должны быть ниже роли бота. Сними все отметки, чтобы очистить список.",
  );
  embed.addFields({
    name: "Семейная роль",
    value: roleText(await get(panel, Setting.FAMILY_ROLE)),
    inline: false,
  });
  panel.items.select(
    new RoleSelectMenuBuilder().setPlaceholder("Обязательная семейная роль"),
    (i) => onFamilyRole(panel, i),
    1,
  );
  const extras = await panel.roleListSelect(
    Setting.FAMILY_EXTRA_ROLES,
    "Доп. роли на выбор (можно несколько)",
    2,
  );
  embed.addFields({
    name: "Доп. роли при принятии",
    value: sliceChars(rolesText(extras), 1024),
    inline: false,
  });
  return embed;
}

async function onFamilyRole(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const guild = interaction.guild!;
  const role = guild.roles.cache.get(selectValues(interaction)[0]!);
  const problem = role ? checkRole(role, guild.members.me!) : "роль не найдена";
  if (problem) {
    await panel.rerender(interaction, `❌ ${problem}`);
    return;
  }
  await panel.ctx.settings.setSetting(Setting.FAMILY_ROLE, BigInt(role!.id), interaction.user.id);
  await panel.logChange(interaction.user, `Семейная роль: ${role!.toString()}`);
  await panel.rerender(interaction, `✅ Семейная роль: ${role!.toString()}`);
}

// ---------- Руководство и рекрутёры, автороли ----------

export async function buildStaff(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "**Руководство** модерирует, смотрит и меняет личные дела, работает с баллами, ведёт чёрный " +
      "список, решает по предложениям, настраивает игры и роли за реакцию. Право Discord " +
      "«Администратор» тоже считается руководством.\n\n" +
      "**Рекрутёры** разбирают заявки. Рекрутёров бот добавляет в приватную ветку каждой новой " +
      "заявки, руководство заходит туда само при необходимости; после «Взять в работу» в ветке остаются только взявший и заявитель.\n\n" +
      "**Chief рекрутёров** — один человек: бот добавляет его во все ветки заявок (он остаётся там и " +
      "после «Взять в работу»), а нажав «Взять в работу» в заявке, которую ведёт другой, он её перехватывает. " +
      "Если заявку взял кто-то из руководства, Chief убирается из ветки и перехватить её не может.\n\n" +
      "Ранги, повышения и прочие роли выдаются вручную. Сними все отметки в списке, чтобы очистить его.",
  );
  const management = await panel.roleListSelect(Setting.MANAGEMENT_ROLES, "Роли руководства", 1);
  const recruiters = await panel.roleListSelect(Setting.RECRUITER_ROLES, "Роли рекрутёров", 2);
  const chief = await getChiefRecruiterId(panel.ctx.settings);
  const chiefSelect = new UserSelectMenuBuilder()
    .setPlaceholder("Chief рекрутёров (сними отметку, чтобы убрать)")
    .setMinValues(0)
    .setMaxValues(1);
  if (chief) chiefSelect.setDefaultUsers(chief);
  panel.items.select(chiefSelect, (i) => onChiefRecruiter(panel, i), 3);
  embed.addFields(
    { name: "Руководство", value: sliceChars(rolesText(management), 1024), inline: false },
    { name: "Рекрутёры", value: sliceChars(rolesText(recruiters), 1024), inline: false },
    { name: "Chief рекрутёров", value: chief ? `<@${chief}>` : "не задан", inline: false },
  );
  return embed;
}

async function onChiefRecruiter(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  await interaction.deferUpdate();
  const ctx = panel.ctx;
  const chosen = selectValues(interaction);
  if (chosen.length === 0) {
    await ctx.settings.deleteSetting(Setting.CHIEF_RECRUITER);
    await panel.logChange(interaction.user, "Chief рекрутёров: убран");
    await refreshRoster(ctx); // Chief Recruits есть и в составе
    await panel.rerender(interaction, "✅ Chief рекрутёров убран.");
    return;
  }
  const userId = chosen[0]!;
  const guild = interaction.guild!;
  const member = guild.members.cache.get(userId);
  if (!member || member.user.bot) {
    await panel.rerender(interaction, "❌ Нужен участник сервера, не бот.");
    return;
  }
  await ctx.settings.setSetting(Setting.CHIEF_RECRUITER, BigInt(userId), interaction.user.id);
  await panel.logChange(interaction.user, `Chief рекрутёров: ${member.toString()}`);
  await refreshRoster(ctx); // Chief Recruits есть и в составе
  // В уже открытые заявки тоже добавляем (кроме тех, что ведёт руководство), иначе он увидит только новые.
  let added = 0;
  for (const app of await listOpenApplicationsWithThreads(ctx.db)) {
    const thread = await resolveChannel(ctx.client, app.threadId);
    if (!(thread instanceof ThreadChannel) || (await claimedByManagement(guild, ctx.env, app))) continue;
    if ((await ensureChiefInThread(ctx, thread)) === null) added++;
  }
  let note = `✅ Chief рекрутёров: ${member.toString()}.`;
  if (added) note += ` Добавлен в открытые заявки: ${added}.`;
  await panel.rerender(interaction, note);
}

export async function buildAutoroles(panel: SettingsPanel): Promise<EmbedBuilder> {
  const embed = infoEmbed(
    "",
    "Эти роли бот выдаёт каждому, кто заходит на сервер (ботам не выдаёт), и снимает при принятии " +
      "в семью. В списке можно отметить **несколько ролей** (до 25) — открой список и выбирай по очереди, " +
      "он не закрывается после первой. Роли должны быть ниже роли бота. Сними все отметки, чтобы очистить.",
  );
  const ids = await panel.roleListSelect(Setting.AUTOROLES, "Автороли (можно несколько)", 1);
  embed.addFields({ name: "Сейчас", value: sliceChars(rolesText(ids), 1024), inline: false });
  return embed;
}
