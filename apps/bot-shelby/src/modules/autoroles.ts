/** Модуль autoroles: роли, которые бот выдаёт каждому, кто заходит на сервер (cogs/autoroles.py). */
import { BOT_NAME, Setting } from "@shelby/core";
import { getIdsSetting } from "@shelby/db";
import { discordErrorText } from "@shelby/discord";
import { DiscordAPIError, Events, type GuildMember, type Role } from "discord.js";
import { on, type Module } from "../framework/types";

export const autorolesModule: Module = {
  name: "autoroles",
  events: [
    on(Events.GuildMemberAdd, "on_member_join", async (ctx, member: GuildMember) => {
      if (member.guild.id !== ctx.config.serverId || member.user.bot) return;

      // sorted() по числовому ID, как в старом боте.
      const roleIds = [...(await getIdsSetting(ctx.settings, Setting.AUTOROLES))].sort((a, b) =>
        BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0,
      );
      if (roleIds.length === 0) return;

      const guild = member.guild;
      const found = roleIds.map((id) => guild.roles.cache.get(id) ?? null);
      const missing = roleIds.filter((_, i) => found[i] === null);
      const top = guild.members.me?.roles.highest;
      const roles = found.filter(
        (role): role is Role =>
          role !== null && !role.managed && top !== undefined && role.comparePositionTo(top) < 0,
      );

      if (roles.length > 0) {
        try {
          await member.roles.add(roles, `Автороли ${BOT_NAME}`);
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error;
          await ctx.logger.log("errors", "autoroles_error", {
            user: member,
            message: `Не удалось выдать автороли: ${discordErrorText(error)}. Проверь иерархию ролей бота.`,
          });
          return;
        }
      }

      const skipped = roleIds.length - roles.length - missing.length;
      await ctx.logger.log("roles", "autoroles_given", {
        user: member,
        target: member,
        message: roles.map((role) => role.toString()).join(", ") || "Ни одна роль не выдана",
        metadata: {
          "удалённые роли": missing.join(", ") || null,
          "выше роли бота": skipped || null,
        },
      });
    }),
  ],
};
