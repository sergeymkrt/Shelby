/** Снимок состояния бота для сайта (`bot_status`, вкладка «Обслуживание»): раз в минуту из модуля site. */
import { Setting } from "@shelby/core";
import type { BotStatus } from "@shelby/core/site";
import { schemaRevision } from "@shelby/db";
import { countCommands } from "../framework/commands";
import type { BotContext } from "../framework/types";
import { schedulerLabel } from "../modules/core";

export async function botStatusSnapshot(ctx: BotContext, now = new Date()): Promise<BotStatus> {
  const ping = ctx.client.ws.ping;
  const guild = ctx.client.guilds.cache.get(ctx.config.serverId) ?? null;
  const schema = await schemaRevision(ctx.db).catch(() => null);
  return {
    at: now.toISOString(),
    startedAt: ctx.startedAt ? new Date(ctx.startedAt.wall).toISOString() : null,
    ping: ping >= 0 && Number.isFinite(ping) ? Math.round(ping) : null,
    version: (process.env.RAILWAY_GIT_COMMIT_SHA ?? "").slice(0, 7) || null,
    node: process.version,
    schema,
    modules: { loaded: ctx.modules.length, failed: [...ctx.failedModules] },
    commands: countCommands(ctx.commands())[1],
    loops: [...ctx.loops].map((l) => ({
      label: schedulerLabel(l),
      running: l.isRunning(),
      next: l.nextIteration()?.toISOString() ?? null,
    })),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    storage: ctx.storage !== null,
    guild: guild ? { name: guild.name, members: guild.memberCount } : null,
  };
}

export async function writeBotStatus(ctx: BotContext, now = new Date()): Promise<void> {
  await ctx.settings.setSetting(Setting.BOT_STATUS, await botStatusSnapshot(ctx, now));
}
