/**
 * Модуль blacklist: /чс занести, изменить, вынести, проверить и уведомление о входе человека из ЧС (cogs/blacklist.py).
 * Человека из ЧС бот не кикает: руководству и рекрутёрам приходит уведомление, а принять его заявку нельзя.
 */
import {
  baseEmbed,
  canBlacklist,
  canHandleApplications,
  getGuildMember,
  isOwner,
  OWNER_PROTECTED,
  requires,
} from "@shelby/discord";
import { cleanText, entryLine, listPages, parseUserId, pyStrip, sanitizeSingleLine } from "@shelby/core";
import {
  addBlacklist,
  findBlacklist,
  getBlacklist,
  listBlacklist,
  removeBlacklist,
  updateBlacklist,
} from "@shelby/db";
import { Events, MessageFlags, type AutocompleteInteraction, type GuildMember, type User } from "discord.js";
import { opt } from "../framework/commands";
import { showModal } from "../framework/modals";
import { send } from "../framework/reply";
import { on, type BotContext, type Module } from "../framework/types";
import type { PermissionCheck } from "@shelby/discord";
import { entryEmbed, notifyStaff, refreshBlacklist } from "../shared/blacklist";

const NO_RIGHTS = "Вносить, менять и выносить из ЧС может только руководство.";

/** Смотреть ЧС могут те, кто его ведёт, и те, кто разбирает заявки. */
const canView: PermissionCheck = async (member, env) =>
  (await canBlacklist(member, env)) || (await canHandleApplications(member, env));

const cleanStatic = (raw: string | null | undefined) => sanitizeSingleLine(raw ?? "", 64) || null;

async function refreshNote(ctx: BotContext): Promise<string> {
  const problem = await refreshBlacklist(ctx);
  return problem ? `\n⚠️ Список в канале не обновлён: ${problem}.` : "";
}

/** Подсказки номера записи: номер — как в списке ЧС (подряд с 1), значение — ID записи. */
export async function autocompleteEntry(
  ctx: BotContext,
  interaction: AutocompleteInteraction,
): Promise<void> {
  const text = pyStrip(String(interaction.options.getFocused()).toLowerCase());
  const entries = await listBlacklist(ctx.db);
  const result = new Map<string, number>();
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    const label = `${i + 1}. статик ${entry.static || "—"} · DS ${entry.discordId || "—"} · ${entry.reason}`;
    if (label.toLowerCase().includes(text)) result.set(Array.from(label).slice(0, 100).join(""), entry.id);
    if (result.size >= 25) break;
  }
  await interaction.respond([...result.entries()].map(([name, value]) => ({ name, value })));
}

async function saveEdit(
  ctx: BotContext,
  actor: User,
  entryId: number,
  values: { static: string | null; discordId: string | null; reason: string | null; evidence: string | null },
): Promise<string> {
  const entry = await getBlacklist(ctx.db, entryId);
  if (!entry || !entry.active) return "Активная запись не найдена.";
  if (!values.static && !values.discordId) return "Нужен статик и/или Discord ID.";
  if (isOwner(values.discordId, ctx.env)) return OWNER_PROTECTED;
  if (!values.reason) return "Причина обязательна.";
  await updateBlacklist(ctx.db, entryId, {
    static: values.static,
    discordId: values.discordId,
    reason: values.reason,
    evidence: values.evidence,
    by: actor.id,
  });
  const fields: [keyof typeof entry, string, string | null][] = [
    ["static", "статик", values.static],
    ["discordId", "Discord ID", values.discordId],
    ["reason", "причина", values.reason],
    ["evidence", "доказательства", values.evidence],
  ];
  const changes = fields
    .filter(([key, , value]) => ((entry[key] as string | null) || null) !== (value || null))
    .map(
      ([key, label, value]) => `${label}: \`${(entry[key] as string | null) || "—"}\` → \`${value || "—"}\``,
    );
  await ctx.logger.log("blacklist", "blacklist_edited", {
    user: values.discordId,
    actor,
    message: `Запись #${entryId}: ` + (changes.join("; ") || "без изменений"),
  });
  return `✅ Запись #${entryId} изменена.` + (await refreshNote(ctx));
}

const blacklistChecks = [requires(canBlacklist, NO_RIGHTS)];
const entryOption = opt.integer("запись", "Номер записи ЧС", { required: true, autocomplete: true });

export const blacklistModule: Module = {
  name: "blacklist",
  events: [
    on(Events.GuildMemberAdd, "on_member_join", async (ctx, member: GuildMember) => {
      // Человека из ЧС не кикаем: только уведомляем руководство и рекрутёров.
      if (member.guild.id !== ctx.config.serverId || member.user.bot) return;
      const entries = await findBlacklist(ctx.db, { discordId: member.id });
      if (entries.length > 0) await notifyStaff(ctx, member, entries, "зашёл на сервер");
    }),
  ],
  commands: [
    {
      name: "чс",
      description: "Чёрный список семьи",
      subcommands: [
        {
          name: "занести",
          description: "Внести человека в чёрный список",
          options: [
            opt.string("причина", "За что (обязательно)", { required: true, max_length: 1000 }),
            opt.string("статик", "Статик в игре", { max_length: 64 }),
            opt.string("discord-id", "Discord ID или упоминание (можно и без сервера)", { max_length: 32 }),
            opt.string("доказательства", "Ссылки на скриншоты, видео", { max_length: 1000 }),
          ],
          checks: blacklistChecks,
          run: async (ctx, interaction) => {
            const staticId = cleanStatic(interaction.options.getString("статик"));
            const rawId = interaction.options.getString("discord-id");
            const userId = rawId ? parseUserId(rawId) : null;
            if (rawId && userId === null) {
              await send(interaction, {
                content: "Discord ID — это число из 17–20 цифр или упоминание.",
                ephemeral: true,
              });
              return;
            }
            if (!staticId && !userId) {
              await send(interaction, { content: "Укажи статик и/или Discord ID.", ephemeral: true });
              return;
            }
            if (isOwner(userId, ctx.env)) {
              await send(interaction, { content: OWNER_PROTECTED, ephemeral: true });
              return;
            }
            const reason = cleanText(interaction.options.getString("причина", true), 1000);
            if (!reason) {
              await send(interaction, { content: "Причина обязательна.", ephemeral: true });
              return;
            }
            const existing = await findBlacklist(ctx.db, { discordId: userId, static: staticId });
            if (existing.length > 0) {
              const numbers = existing.map((e) => `#${e.id}`).join(", ");
              await send(interaction, {
                content: `Человек уже в ЧС: запись ${numbers}. Измени её: \`/чс изменить\`.`,
                ephemeral: true,
              });
              return;
            }
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const entryId = await addBlacklist(ctx.db, {
              static: staticId,
              discordId: userId,
              reason,
              evidence: cleanText(interaction.options.getString("доказательства"), 1000),
              addedBy: interaction.user.id,
            });
            const entry = (await getBlacklist(ctx.db, entryId))!;
            await ctx.logger.log("blacklist", "blacklist_added", {
              user: userId,
              actor: interaction.user,
              target: userId,
              message: entryLine(entry, true),
              metadata: { доказательства: entry.evidence },
            });
            const note = await refreshNote(ctx);
            await interaction.editReply({ content: `✅ Внесён в ЧС.${note}`, embeds: [entryEmbed(entry)] });
          },
        },
        {
          name: "изменить",
          description: "Изменить запись чёрного списка",
          options: [entryOption],
          checks: blacklistChecks,
          autocomplete: { запись: autocompleteEntry },
          run: async (ctx, interaction) => {
            const entry = await getBlacklist(ctx.db, interaction.options.getInteger("запись", true));
            if (!entry || !entry.active) {
              await send(interaction, { content: "Активная запись не найдена.", ephemeral: true });
              return;
            }
            await showModal(ctx, interaction, {
              owner: "EditEntryModal",
              title: `Запись ЧС #${entry.id}`,
              errorReply: "Ошибка при изменении записи ЧС.",
              fields: [
                {
                  customId: "static",
                  label: "Статик",
                  maxLength: 64,
                  required: false,
                  value: entry.static || undefined,
                },
                {
                  customId: "discord_id",
                  label: "Discord ID",
                  maxLength: 32,
                  required: false,
                  value: entry.discordId || undefined,
                },
                {
                  customId: "reason",
                  label: "Причина",
                  paragraph: true,
                  maxLength: 1000,
                  value: entry.reason,
                },
                {
                  customId: "evidence",
                  label: "Доказательства (ссылки)",
                  paragraph: true,
                  maxLength: 1000,
                  required: false,
                  value: entry.evidence || undefined,
                },
              ],
              onSubmit: async (submitted) => {
                if (!(await canBlacklist(await getGuildMember(submitted, ctx.config.serverId), ctx.env))) {
                  await submitted.reply({ content: NO_RIGHTS, flags: MessageFlags.Ephemeral });
                  return;
                }
                const field = (id: string) => submitted.fields.getTextInputValue(id) ?? "";
                const rawId = pyStrip(field("discord_id"));
                const discordId = rawId ? parseUserId(rawId) : null;
                if (rawId && discordId === null) {
                  await submitted.reply({
                    content: "Discord ID — это число из 17–20 цифр.",
                    flags: MessageFlags.Ephemeral,
                  });
                  return;
                }
                await submitted.deferReply({ flags: MessageFlags.Ephemeral });
                const text = await saveEdit(ctx, submitted.user, entry.id, {
                  static: cleanStatic(field("static")),
                  discordId,
                  reason: cleanText(field("reason"), 1000),
                  evidence: cleanText(field("evidence"), 1000),
                });
                await submitted.editReply({ content: text });
              },
            });
          },
        },
        {
          name: "вынести",
          description: "Вынести человека из чёрного списка",
          options: [entryOption, opt.string("причина", "Почему выносим", { max_length: 500 })],
          checks: blacklistChecks,
          autocomplete: { запись: autocompleteEntry },
          run: async (ctx, interaction) => {
            const entryId = interaction.options.getInteger("запись", true);
            const entry = await getBlacklist(ctx.db, entryId);
            const reason = sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || null;
            if (!entry || !(await removeBlacklist(ctx.db, entryId, interaction.user.id, reason))) {
              await send(interaction, { content: "Активная запись не найдена.", ephemeral: true });
              return;
            }
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await ctx.logger.log("blacklist", "blacklist_removed", {
              user: entry.discordId,
              actor: interaction.user,
              target: entry.discordId,
              message: entryLine(entry, true),
              metadata: { "причина выноса": reason },
            });
            const note = await refreshNote(ctx);
            await interaction.editReply({ content: `✅ Запись #${entryId} вынесена из ЧС.${note}` });
          },
        },
        {
          name: "проверить",
          description: "Найти человека в ЧС (без параметров — весь список)",
          options: [
            // Описания у параметра в старом боте не было: disnake подставляет «-».
            opt.string("статик", "-", { max_length: 64 }),
            opt.string("discord-id", "Discord ID или упоминание"),
          ],
          checks: [requires(canView)],
          run: async (ctx, interaction) => {
            const rawId = interaction.options.getString("discord-id");
            const userId = rawId ? parseUserId(rawId) : null;
            const staticId = cleanStatic(interaction.options.getString("статик"));
            if (!staticId && !userId) {
              const pages = listPages(await listBlacklist(ctx.db), true);
              const embed = baseEmbed("⛔ Чёрный список", pages[0]!);
              if (pages.length > 1) {
                embed.setFooter({
                  text: `Показана 1 страница из ${pages.length}: полный список — в канале ЧС`,
                });
              }
              await send(interaction, { embeds: [embed], ephemeral: true });
              return;
            }
            const found = await findBlacklist(ctx.db, { discordId: userId, static: staticId });
            if (found.length === 0) {
              await send(interaction, { content: "✅ В чёрном списке не найден.", ephemeral: true });
              return;
            }
            await send(interaction, {
              content: "⛔ Найден в ЧС:",
              embeds: found.slice(0, 10).map((e) => entryEmbed(e)),
              ephemeral: true,
            });
          },
        },
      ],
    },
  ],
};
