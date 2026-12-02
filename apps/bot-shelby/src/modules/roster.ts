/**
 * Модуль roster: состав семьи по рангам в канале, обновляется сам (cogs/roster.py).
 *
 * Когда у кого-то меняются роли, ник или человек уходит с сервера, обновление откладывается на DEBOUNCE
 * секунд: массовая выдача ролей даёт много событий подряд, а сообщения правятся один раз.
 */
import { Setting } from "@shelby/core";
import { getChiefRecruiterId } from "@shelby/discord";
import { Events, type GuildMember, type PartialGuildMember } from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";
import { getRosterRoles, refreshRoster } from "../shared/roster";

const DEBOUNCE_MS = 10_000;

let pending: Promise<void> | null = null;
let started = false;

/** Для тестов: забыть отложенное обновление. */
export function resetRosterState(): void {
  pending = null;
  started = false;
}

function schedule(ctx: BotContext): void {
  if (pending) return;
  pending = (async () => {
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
    try {
      const problem = await refreshRoster(ctx);
      if (problem) await ctx.logger.log("errors", "roster_refresh", { message: `Состав: ${problem}` });
    } catch (error) {
      await ctx.logger.logException("roster_refresh", error, { message: "Обновление состава" });
    }
  })().finally(() => {
    pending = null;
  });
}

async function trackedRoles(ctx: BotContext): Promise<Set<string>> {
  if (!(await ctx.settings.getSetting(Setting.ROSTER_CHANNEL))) return new Set();
  return new Set((await getRosterRoles(ctx.settings)).values());
}

const roleIds = (member: GuildMember | PartialGuildMember) => new Set(member.roles.cache.keys());

export const rosterModule: Module = {
  name: "roster",
  events: [
    // За время, пока бот был выключен, роли могли поменяться.
    on(Events.ClientReady, "on_ready", async (ctx) => {
      if (started) return;
      started = true;
      if ((await trackedRoles(ctx)).size > 0) schedule(ctx);
    }),
    on(
      Events.GuildMemberUpdate,
      "on_member_update",
      async (ctx, before: GuildMember | PartialGuildMember, after: GuildMember) => {
        // disnake вызывает on_member_update только для участника из кэша.
        if (after.guild.id !== ctx.config.serverId || after.user.bot || before.partial) return;
        const roles = await trackedRoles(ctx);
        if (roles.size === 0) return;
        const beforeRoles = roleIds(before);
        const afterRoles = roleIds(after);
        const changed = [...beforeRoles, ...afterRoles].filter(
          (r) => beforeRoles.has(r) !== afterRoles.has(r),
        );
        const listed =
          [...roles].some((r) => afterRoles.has(r)) || after.id === (await getChiefRecruiterId(ctx.settings));
        const renamed = before.displayName !== after.displayName && listed;
        if (changed.some((r) => roles.has(r)) || renamed) schedule(ctx);
      },
    ),
    on(
      Events.GuildMemberRemove,
      "on_member_remove",
      async (ctx, member: GuildMember | PartialGuildMember) => {
        if (member.guild.id !== ctx.config.serverId || member.user.bot) return;
        const roles = await trackedRoles(ctx);
        if (roles.size === 0) return;
        const memberRoles = roleIds(member);
        if (
          [...roles].some((r) => memberRoles.has(r)) ||
          member.id === (await getChiefRecruiterId(ctx.settings))
        ) {
          schedule(ctx);
        }
      },
    ),
  ],
};
