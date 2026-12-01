/**
 * Модуль profiles: /дело, /дело-изменить, /заметка-добавить, /заметки, /история-дела (cogs/profiles.py).
 */
import {
  ageOn,
  FACTION_CHOICES,
  formatBirthday,
  generateNickname,
  mskToday,
  normalizeFaction,
  parseBirthday,
  pyStrip,
  sanitizeSingleLine,
  toIso,
  type SimpleDate,
} from "@shelby/core";
import {
  addCaseHistory,
  addCaseNote,
  getCaseHistory,
  getCaseNotes,
  getUser,
  saveUserProfile,
} from "@shelby/db";
import { canModerate, infoEmbed, requires } from "@shelby/discord";
import {
  DiscordAPIError,
  MessageFlags,
  type ChatInputCommandInteraction,
  type GuildMember,
  type User,
} from "discord.js";
import { opt, params } from "../framework/commands";
import { showModal } from "../framework/modals";
import { send } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { setMemberNick } from "../shared/nickname";
import {
  applyFactionRole,
  caseHistoryLine,
  ensureProfile,
  NOT_IN_FAMILY,
  profileEmbed,
} from "../shared/profile";

const first = (text: string, n: number) => Array.from(text).slice(0, n).join("");

/** Участник из параметра «участник»: как disnake — участник сервера, если он есть, иначе пользователь. */
function optionUser(interaction: ChatInputCommandInteraction): User | GuildMember {
  const member = interaction.options.getMember("участник");
  return member && "guild" in member
    ? (member as GuildMember)
    : interaction.options.getUser("участник", true);
}

async function onProfileEdit(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const user = optionUser(interaction);
  const row = await ensureProfile(ctx, interaction.guild!, user);
  if (!row) {
    await send(interaction, { content: NOT_IN_FAMILY, ephemeral: true });
    return;
  }
  const birthday = formatBirthday(row.birthday);
  const value = (v: unknown) => (v ? String(v) : undefined);
  await showModal(ctx, interaction, {
    owner: "ProfileEditModal",
    customId: `med_profile_edit:${user.id}`,
    title: "Изменение личного дела",
    errorReply: "Ошибка при обновлении дела.",
    fields: [
      {
        customId: "faction",
        label: "Фракция",
        maxLength: 32,
        value: value(row.faction),
        placeholder: FACTION_CHOICES.join(", "),
      },
      { customId: "in_game_nick", label: "Ник в игре", maxLength: 64, value: value(row.inGameNick) },
      { customId: "static", label: "Статик", maxLength: 32, value: value(row.static) },
      {
        customId: "real_name",
        label: "Настоящее имя",
        maxLength: 100,
        value: value(row.realName),
        paragraph: true,
      },
      // Дата необязательна: у старых дел есть только возраст, пустое поле его не трогает.
      {
        customId: "birthday",
        label: "Дата рождения (ДД.ММ или ДД.ММ.ГГГГ)",
        maxLength: 10,
        value: birthday !== "—" ? birthday : undefined,
        required: false,
        placeholder: `Не указана, возраст в деле: ${row.age || "—"}`,
      },
    ],
    onSubmit: async (submitted) => {
      await submitted.deferReply({ flags: MessageFlags.Ephemeral });
      const targetId = user.id;
      const field = (id: string) => submitted.fields.getTextInputValue(id) ?? "";

      const current = await getUser(ctx.db, targetId);
      if (!current) {
        await submitted.editReply({ content: "Личное дело не найдено." });
        return;
      }
      const faction = normalizeFaction(field("faction"));
      if (faction === null) {
        await submitted.editReply({
          content: `Фракция должна быть одной из: ${FACTION_CHOICES.join(", ")}.`,
        });
        return;
      }
      let parsed: SimpleDate | null = null;
      let age: number | null = null;
      if (pyStrip(field("birthday"))) {
        const today = mskToday();
        const [date, error] = parseBirthday(field("birthday"), today);
        if (error !== null) {
          await submitted.editReply({ content: error });
          return;
        }
        parsed = date;
        age = ageOn(date, today);
      }

      const inGameNick = sanitizeSingleLine(field("in_game_nick"), 64);
      const staticId = sanitizeSingleLine(field("static"), 32);
      const realName = sanitizeSingleLine(field("real_name"), 100);
      const birthdayIso = parsed ? toIso(parsed) : null;

      await saveUserProfile(ctx.db, targetId, {
        faction,
        inGameNick,
        static: staticId,
        realName,
        age,
        birthday: birthdayIso,
      });
      await addCaseHistory(ctx.db, {
        userId: targetId,
        action: "profile_updated",
        oldValue: current.inGameNick,
        newValue: inGameNick,
        authorId: submitted.user.id,
        reason: "Ручное изменение дела",
      });
      if (birthdayIso && birthdayIso !== current.birthday) {
        await addCaseHistory(ctx.db, {
          userId: targetId,
          action: "birthday_changed",
          oldValue: formatBirthday(current.birthday),
          newValue: formatBirthday(birthdayIso),
          authorId: submitted.user.id,
          reason: "Ручное изменение дела",
        });
      }

      let nickResult = "не обновлён";
      if (current.status === "active") {
        try {
          const member = await submitted.guild!.members.fetch(targetId);
          await applyFactionRole(ctx, member, faction);
          const nick = generateNickname(inGameNick, realName);
          if (nick) {
            await setMemberNick(ctx.db, member, nick, { reason: "Обновление личного дела" });
            nickResult = nick;
          }
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error;
          nickResult = "не удалось обновить ник";
        }
      }

      await ctx.logger.log("cases", "profile_updated", {
        user: targetId,
        actor: submitted.user,
        target: targetId,
        message: "Личное дело обновлено",
        metadata: { ник: nickResult },
      });
      await submitted.editReply({ content: `Личное дело обновлено. Ник: \`${nickResult}\`` });
    },
  });
}

export const profilesModule: Module = {
  name: "profiles",
  commands: [
    {
      name: "дело",
      description: "Показать личное дело участника",
      guildOnly: true,
      options: [params.user()],
      checks: [requires(canModerate, "Только руководство может смотреть личные дела.")],
      run: async (ctx, interaction) => {
        // Дело собирается из нескольких запросов; с удалённой базой это бывает дольше 3 секунд Discord.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const user = optionUser(interaction);
        const row = await ensureProfile(ctx, interaction.guild!, user);
        if (!row) {
          await send(interaction, { content: NOT_IN_FAMILY, ephemeral: true });
          return;
        }
        await send(interaction, { embeds: [await profileEmbed(ctx, row, user)], ephemeral: true });
      },
    },
    {
      name: "дело-изменить",
      description: "Изменить данные личного дела",
      guildOnly: true,
      options: [params.user()],
      checks: [requires(canModerate)],
      run: onProfileEdit,
    },
    {
      name: "заметка-добавить",
      description: "Добавить заметку в личное дело",
      options: [params.user(), opt.string("текст", "Текст заметки", { required: true, max_length: 1000 })],
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        const user = interaction.options.getUser("участник", true);
        const note = sanitizeSingleLine(interaction.options.getString("текст", true), 1000);
        if (!note) {
          await send(interaction, { content: "Заметка не может быть пустой.", ephemeral: true });
          return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await addCaseNote(ctx.db, user.id, interaction.user.id, note);
        await ctx.logger.log("cases", "note_added", {
          user: user.id,
          actor: interaction.user,
          target: user.id,
          message: "Добавлена заметка",
          metadata: { заметка: note },
        });
        await send(interaction, { content: "Заметка добавлена.", ephemeral: true });
      },
    },
    {
      name: "заметки",
      description: "Показать заметки личного дела",
      options: [params.user()],
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const user = interaction.options.getUser("участник", true);
        const notes = await getCaseNotes(ctx.db, user.id, 5);
        if (notes.length === 0) {
          await send(interaction, { content: "Заметок нет.", ephemeral: true });
          return;
        }
        const lines = notes.map((n) => `\`#${n.id}\` <@${n.authorId}>: ${first(n.note, 200)}`);
        await send(interaction, {
          embeds: [infoEmbed(`Заметки: ${user.username}`, first(lines.join("\n"), 4000))],
          ephemeral: true,
        });
      },
    },
    {
      name: "история-дела",
      description: "Показать историю изменений личного дела",
      options: [params.user()],
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const user = interaction.options.getUser("участник", true);
        const history = await getCaseHistory(ctx.db, user.id, 10);
        if (history.length === 0) {
          await send(interaction, { content: "История пуста.", ephemeral: true });
          return;
        }
        const text = history.map(caseHistoryLine).join("\n\n");
        await send(interaction, {
          embeds: [infoEmbed(`История дела: ${user.username}`, first(text, 4000))],
          ephemeral: true,
        });
      },
    },
  ],
};
