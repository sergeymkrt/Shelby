/**
 * Модуль nicknames: /ник и автовозврат ника (cogs/nicknames.py старого бота).
 * Целевой ник — из исключения, если оно есть, иначе из анкеты («Ник в игре | Имя»). Если ник в Discord поменял
 * кто-то из руководства (по журналу аудита), новый ник становится исключением.
 */
import { profileNickname, sanitizeSingleLine } from "@shelby/core";
import {
  addNickException,
  getNickException,
  getUser,
  listNickExceptions,
  removeNickException,
} from "@shelby/db";
import { canModerate, infoEmbed, isForbidden, requires } from "@shelby/discord";
import { AuditLogEvent, Events, type GuildMember, type PartialGuildMember } from "discord.js";
import { opt, params } from "../framework/commands";
import { send } from "../framework/reply";
import { on, type BotContext, type Module } from "../framework/types";
import { findActor } from "../shared/auditLog";
import { fetchMember, setMemberNick } from "../shared/nickname";

/** Участники, чей ник бот сейчас обрабатывает: on_member_update приходит и на смену ника самим ботом. */
const inProgress = new Set<string>();

/**
 * Руководство поменяло ник вручную в Discord: запоминаем его как исключение и возвращаем true.
 * Если ник сбросили, исключение снимается (false: вернуть ник из анкеты).
 */
async function acceptManagerNick(ctx: BotContext, member: GuildMember, actor: GuildMember): Promise<boolean> {
  if (member.nickname) {
    await addNickException(ctx.db, member.id, member.nickname, `Ник поставил ${actor.user.tag}`, actor.id);
    await ctx.logger.log("nicknames", "exception_added", {
      user: member,
      actor,
      target: member,
      message: "Ник изменён руководством, сохранён как исключение",
      metadata: { "разрешённый ник": member.nickname },
    });
    return true;
  }
  await removeNickException(ctx.db, member.id);
  await ctx.logger.log("nicknames", "exception_removed", {
    user: member,
    actor,
    target: member,
    message: "Руководство сбросило ник: исключение снято, действует ник из анкеты",
  });
  return false;
}

async function onMemberUpdate(ctx: BotContext, before: GuildMember | PartialGuildMember, after: GuildMember) {
  if (
    after.guild.id !== ctx.config.serverId ||
    after.user.bot ||
    before.partial ||
    before.nickname === after.nickname ||
    inProgress.has(after.id)
  ) {
    return;
  }
  const user = await getUser(ctx.db, after.id);
  if (!user || user.status !== "active") return;

  const exception = await getNickException(ctx.db, after.id);
  let expected = exception ? exception.allowedNick : profileNickname(user);
  if (!expected || (after.nickname ?? "") === expected) return;

  inProgress.add(after.id);
  try {
    const actor = await findActor(after.guild, AuditLogEvent.MemberUpdate, after.id);
    const actorId = actor === null ? null : typeof actor === "string" ? actor : actor.id;
    if (actorId === ctx.client.user!.id) return; // свои изменения бот делает сам и логирует отдельно
    if (actorId !== null && actorId !== after.id) {
      const actorMember = after.guild.members.cache.get(actorId) ?? null;
      if (await canModerate(actorMember, ctx.env)) {
        if (await acceptManagerNick(ctx, after, actorMember!)) return;
        expected = profileNickname(user);
        if (!expected) return;
      }
    }

    const was = after.nickname;
    await setMemberNick(ctx.db, after, expected, { reason: "Автовозврат ника", autoRestored: true });
    await ctx.logger.log("nicknames", "auto_restore", {
      user: after,
      target: after,
      message: "Ник восстановлен автоматически",
      metadata: { был: was, стал: expected, источник: exception ? "исключение" : "анкета" },
    });
  } catch (error) {
    if (isForbidden(error)) {
      await ctx.logger.log("errors", "nickname_forbidden", {
        user: after,
        target: after,
        message: "Бот не смог вернуть ник. Проверь иерархию ролей.",
        metadata: { ожидался: expected },
      });
    } else {
      await ctx.logger.logException("nickname_auto_error", error, { user: after });
    }
  } finally {
    inProgress.delete(after.id);
  }
}

export const nicknamesModule: Module = {
  name: "nicknames",
  events: [
    on(Events.GuildMemberUpdate, "on_member_update", (ctx, before, after) =>
      onMemberUpdate(ctx, before, after),
    ),
  ],
  commands: [
    {
      name: "ник",
      description: "Управление никами",
      subcommands: [
        {
          name: "обновить",
          description: "Обновить ник по данным личного дела",
          options: [params.user()],
          checks: [requires(canModerate)],
          run: async (ctx, interaction) => {
            const user = interaction.options.getUser("участник", true);
            const row = await getUser(ctx.db, user.id);
            if (!row) {
              await send(interaction, { content: "Личное дело не найдено.", ephemeral: true });
              return;
            }
            const expected = profileNickname(row);
            if (!expected) {
              await send(interaction, {
                content: "Недостаточно данных для генерации ника.",
                ephemeral: true,
              });
              return;
            }
            const target = await fetchMember(interaction.guild!, user.id);
            if (!target) {
              await send(interaction, { content: "Участник не найден на сервере.", ephemeral: true });
              return;
            }
            try {
              await setMemberNick(ctx.db, target, expected, { reason: "Ручное обновление ника" });
            } catch (error) {
              if (!isForbidden(error)) throw error;
              await send(interaction, {
                content: "Нет прав на смену ника. Проверь иерархию.",
                ephemeral: true,
              });
              return;
            }
            await removeNickException(ctx.db, user.id);
            await ctx.logger.log("nicknames", "manual_update", {
              user: target,
              actor: interaction.user,
              target,
              message: "Ник обновлён",
              metadata: { "новый ник": expected },
            });
            await send(interaction, { content: `Ник обновлён: \`${expected}\``, ephemeral: true });
          },
        },
        {
          name: "установить",
          description: "Вручную установить ник и добавить исключение",
          options: [
            params.user(),
            opt.string("ник", "Новый ник", { required: true, max_length: 32 }),
            params.reason(undefined, { required: false }),
          ],
          checks: [requires(canModerate)],
          run: async (ctx, interaction) => {
            const user = interaction.options.getUser("участник", true);
            const cleanNick = sanitizeSingleLine(interaction.options.getString("ник", true), 32);
            if (!cleanNick) {
              await send(interaction, { content: "Ник не может быть пустым.", ephemeral: true });
              return;
            }
            const target = await fetchMember(interaction.guild!, user.id);
            if (!target) {
              await send(interaction, { content: "Участник не найден.", ephemeral: true });
              return;
            }
            const reason =
              sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || "Ручной ник";
            await addNickException(ctx.db, user.id, cleanNick, reason, interaction.user.id);
            try {
              await setMemberNick(ctx.db, target, cleanNick, { reason });
            } catch (error) {
              if (!isForbidden(error)) throw error;
              await send(interaction, { content: "Нет прав на смену ника.", ephemeral: true });
              return;
            }
            await ctx.logger.log("nicknames", "manual_set", {
              user: target,
              actor: interaction.user,
              target,
              message: "Ник установлен вручную",
              metadata: { ник: cleanNick, причина: reason },
            });
            await send(interaction, { content: `Ник установлен: \`${cleanNick}\``, ephemeral: true });
          },
        },
        {
          name: "исключить",
          description: "Добавить исключение для ника",
          options: [
            params.user(),
            opt.string("ник", "Разрешённый ник (по умолчанию текущий)", { max_length: 32 }),
            params.reason(undefined, { required: false }),
          ],
          checks: [requires(canModerate)],
          run: async (ctx, interaction) => {
            const user = interaction.options.getUser("участник", true);
            const target = await fetchMember(interaction.guild!, user.id);
            if (!target) {
              await send(interaction, { content: "Участник не найден.", ephemeral: true });
              return;
            }
            const allowed =
              sanitizeSingleLine(interaction.options.getString("ник") ?? "", 32) ||
              target.nickname ||
              target.user.username;
            const reason =
              sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || "Исключение ника";
            await addNickException(ctx.db, user.id, allowed, reason, interaction.user.id);
            await ctx.logger.log("nicknames", "exception_added", {
              user: target,
              actor: interaction.user,
              target,
              message: "Добавлено исключение ника",
              metadata: { "разрешённый ник": allowed, причина: reason },
            });
            await send(interaction, { content: `Исключение добавлено: \`${allowed}\``, ephemeral: true });
          },
        },
        {
          name: "снять-исключение",
          description: "Снять исключение ника",
          options: [params.user()],
          checks: [requires(canModerate)],
          run: async (ctx, interaction) => {
            const user = interaction.options.getUser("участник", true);
            await removeNickException(ctx.db, user.id);
            await ctx.logger.log("nicknames", "exception_removed", {
              user: user.id,
              actor: interaction.user,
              target: user.id,
              message: "Исключение ника снято",
            });
            await send(interaction, { content: "Исключение снято.", ephemeral: true });
          },
        },
        {
          name: "исключения",
          description: "Список исключений ника",
          checks: [requires(canModerate)],
          run: async (ctx, interaction) => {
            const exceptions = await listNickExceptions(ctx.db);
            if (exceptions.length === 0) {
              await send(interaction, { content: "Исключений нет.", ephemeral: true });
              return;
            }
            const lines = exceptions.slice(0, 20).map((exc) => `<@${exc.userId}> — \`${exc.allowedNick}\``);
            const text = Array.from(lines.join("\n")).slice(0, 4000).join("");
            await send(interaction, { embeds: [infoEmbed("Исключения ника", text)], ephemeral: true });
          },
        },
      ],
    },
  ],
};
