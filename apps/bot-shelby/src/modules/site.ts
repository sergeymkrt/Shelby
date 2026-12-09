/**
 * Модуль site: связь бота семьи с сайтом (этап 13, новый — у старого бота его не было).
 *
 * 1. Кэш сервера семьи в базе (family_members, family_member_roles, family_roles, family_channels): по нему
 *    сайт решает, кто в семье и в руководстве, и показывает роли и каналы в настройках бота. События Discord
 *    пишем сразу; при старте и каждые SYNC_MS — полная сверка, она чинит пропущенное. Ботов в кэш не пишем.
 * 2. Задания сайта (family_bot_jobs): настройку поменяли на сайте — пишем изменение в лог (и лог-канал),
 *    как /настройки, и делаем то же, что после правки там: обновить состав, список ЧС, поздравления,
 *    добавить Chief рекрутёров в открытые заявки.
 */
import { createConsoleLog } from "@shelby/core";
import { CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM, CHANNEL_TEXT, type FamilyEffect } from "@shelby/core/site";
import {
  finishFamilyBotJob,
  type FamilyChannelSnapshot,
  type FamilyMemberSnapshot,
  type FamilyRoleSnapshot,
  markFamilyChannelDeleted,
  markFamilyMemberLeft,
  pendingFamilyBotJobs,
  syncFamilyChannels,
  syncFamilyMembers,
  syncFamilyRoles,
  upsertFamilyChannel,
  upsertFamilyMember,
} from "@shelby/db";
import { Events, type Guild, type GuildBasedChannel, type GuildMember, type Role } from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";
import { addChiefToOpenApplications } from "../shared/applications";
import { refreshBlacklist } from "../shared/blacklist";
import { refreshRoster } from "../shared/roster";
import { rescheduleBirthdays } from "./birthdays";

const log = createConsoleLog("shelby");
const SYNC_MS = 30 * 60_000;
const JOBS_MS = 5_000;

/** Каналы, которые сайт предлагает в настройках: текстовые, объявлений, форумы. */
const CACHED_CHANNEL_TYPES = new Set<number>([CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM]);

export function memberSnapshot(m: GuildMember): FamilyMemberSnapshot {
  return {
    discordId: m.id,
    username: m.user.username,
    globalName: m.user.globalName,
    serverNick: m.nickname,
    avatarUrl: m.displayAvatarURL({ size: 128 }),
    joinedAt: m.joinedAt,
    roleIds: [...m.roles.cache.keys()].filter((id) => id !== m.guild.id),
  };
}

/** Роль для базы; `assignable` — бот может её выдать (как checkRole в /настройки). */
export function roleSnapshot(r: Role, botTop: Role | null): FamilyRoleSnapshot {
  return {
    roleId: r.id,
    name: r.name,
    color: r.color,
    position: r.position,
    managed: r.managed,
    assignable: !r.managed && botTop !== null && r.comparePositionTo(botTop) < 0,
  };
}

function channelSnapshot(c: GuildBasedChannel): FamilyChannelSnapshot {
  return {
    channelId: c.id,
    name: c.name,
    type: c.type,
    position: "rawPosition" in c ? c.rawPosition : 0,
    parentName: c.parent?.name ?? null,
  };
}

const ours = (ctx: BotContext, guildId: string) => guildId === ctx.config.serverId;
const guild = (ctx: BotContext) => ctx.client.guilds.cache.get(ctx.config.serverId) ?? null;

/** Ошибка кэша не должна ронять бота: следующая сверка всё починит. */
const guarded =
  <A extends unknown[]>(what: string, fn: (ctx: BotContext, ...args: A) => Promise<void>) =>
  async (ctx: BotContext, ...args: A) => {
    try {
      await fn(ctx, ...args);
    } catch (error) {
      log.error(`Кэш сервера для сайта, ${what}: ошибка (исправит следующая сверка)`, error);
    }
  };

/** Роли целиком: позиции и «бот может выдать» меняются у многих ролей сразу. */
async function syncRoles(ctx: BotContext, g: Guild): Promise<number> {
  const roles = [...g.roles.cache.values()].filter((r) => r.id !== g.id);
  const botTop = g.members.me?.roles.highest ?? null;
  await syncFamilyRoles(
    ctx.db,
    roles.map((r) => roleSnapshot(r, botTop)),
  );
  return roles.length;
}

let syncing = false;
let lastSync = 0;

async function fullSync(ctx: BotContext, reason: string): Promise<void> {
  const g = guild(ctx);
  if (!g || syncing) return;
  syncing = true;
  const started = performance.now();
  try {
    const roles = await syncRoles(ctx, g);
    const channels = [...g.channels.cache.values()].filter((c) => CACHED_CHANNEL_TYPES.has(c.type));
    await syncFamilyChannels(ctx.db, channels.map(channelSnapshot));
    // Участники уже загружены при подключении (как chunking в disnake): кэш discord.js полный.
    const people = [...g.members.cache.values()].filter((m) => !m.user.bot);
    const { written, left } = await syncFamilyMembers(ctx.db, people.map(memberSnapshot));
    lastSync = Date.now();
    const sec = ((performance.now() - started) / 1000).toFixed(1);
    log.info(
      `Кэш сервера для сайта (${reason}): участников ${written}, ушли ${left}, ролей ${roles}, каналов ${channels.length}, ${sec} с`,
    );
  } finally {
    syncing = false;
  }
}

const writeMember = guarded("участник", async (ctx, m: GuildMember) => {
  if (!ours(ctx, m.guild.id) || m.user.bot) return;
  await upsertFamilyMember(ctx.db, memberSnapshot(m));
});

const writeRoles = guarded("роли", async (ctx, r: Role) => {
  if (ours(ctx, r.guild.id)) await syncRoles(ctx, r.guild);
});

const writeChannel = guarded("канал", async (ctx, c: GuildBasedChannel) => {
  if (!ours(ctx, c.guildId)) return;
  if (CACHED_CHANNEL_TYPES.has(c.type)) await upsertFamilyChannel(ctx.db, channelSnapshot(c));
  else await markFamilyChannelDeleted(ctx.db, c.id);
});

// ---------------- Задания сайта ----------------

/** Действия после правки — как в разделах /настройки. Возвращает предупреждения (не ошибки). */
async function runEffect(ctx: BotContext, effect: FamilyEffect): Promise<string | null> {
  switch (effect) {
    case "roster":
      return refreshRoster(ctx);
    case "blacklist":
      return refreshBlacklist(ctx);
    case "birthdays":
      await rescheduleBirthdays(ctx);
      return null;
    case "chief": {
      const g = guild(ctx);
      if (g) await addChiefToOpenApplications(ctx, g);
      return null;
    }
  }
}

let busy = false;

/** Выполнить задания сайта. Ошибка одного задания — повтор через JOBS_MS, после FAMILY_JOB_ATTEMPTS — failed. */
export async function processSiteJobs(ctx: BotContext): Promise<number> {
  if (busy) return 0;
  busy = true;
  let done = 0;
  try {
    for (const row of await pendingFamilyBotJobs(ctx.db)) {
      try {
        if (row.kind === "settings") {
          const actor = row.actorId ?? undefined;
          for (const text of row.job.changes) {
            await ctx.logger.log("settings", "setting_changed", { actor, message: `${text} (на сайте)` });
          }
          const notes: string[] = [];
          for (const effect of row.job.effects) {
            const note = await runEffect(ctx, effect);
            if (note) notes.push(note);
          }
          if (notes.length) {
            await ctx.logger.log("settings", "setting_changed", {
              actor,
              message: `⚠️ После правки на сайте: ${notes.join("; ")}`,
            });
          }
        }
        await finishFamilyBotJob(ctx.db, row);
        done++;
      } catch (error) {
        await finishFamilyBotJob(ctx.db, row, error instanceof Error ? error.message : String(error));
        await ctx.logger.logException("site_job_error", error, { message: `Задание сайта #${row.id}` });
      }
    }
  } finally {
    busy = false;
  }
  return done;
}

/** Каждые JOBS_MS: задания сайта; раз в SYNC_MS — полная сверка кэша. Ошибки не останавливают цикл. */
async function tick(ctx: BotContext): Promise<void> {
  try {
    if (Date.now() - lastSync >= SYNC_MS) await fullSync(ctx, lastSync ? "по расписанию" : "старт");
  } catch (error) {
    log.error("Кэш сервера для сайта: сверка не удалась", error);
  }
  try {
    await processSiteJobs(ctx);
  } catch (error) {
    log.error("Задания сайта: база недоступна", error);
  }
}

/** Для тестов: забыть состояние модуля. */
export function resetSiteState(): void {
  syncing = false;
  busy = false;
  lastSync = 0;
}

export const siteModule: Module = {
  name: "site",
  events: [
    on(Events.GuildMemberAdd, "on_member_join", writeMember),
    on(Events.GuildMemberUpdate, "on_member_update", (ctx, _before, after: GuildMember) =>
      writeMember(ctx, after),
    ),
    on(
      Events.GuildMemberRemove,
      "on_member_remove",
      guarded("участник ушёл", async (ctx, m) => {
        if (ours(ctx, m.guild.id) && !m.user.bot) await markFamilyMemberLeft(ctx.db, m.id);
      }),
    ),
    on(
      Events.UserUpdate,
      "on_user_update",
      guarded("пользователь", async (ctx, _old, user) => {
        const member = guild(ctx)?.members.cache.get(user.id);
        if (member) await writeMember(ctx, member);
      }),
    ),
    on(Events.GuildRoleCreate, "on_guild_role_create", writeRoles),
    on(Events.GuildRoleUpdate, "on_guild_role_update", (ctx, _old, role: Role) => writeRoles(ctx, role)),
    on(Events.GuildRoleDelete, "on_guild_role_delete", writeRoles),
    on(Events.ChannelCreate, "on_guild_channel_create", writeChannel),
    on(Events.ChannelUpdate, "on_guild_channel_update", async (ctx, _old, channel) => {
      if (!channel.isDMBased()) await writeChannel(ctx, channel);
    }),
    on(
      Events.ChannelDelete,
      "on_guild_channel_delete",
      guarded("канал удалён", async (ctx, channel) => {
        if (!channel.isDMBased() && ours(ctx, channel.guildId))
          await markFamilyChannelDeleted(ctx.db, channel.id);
      }),
    ),
  ],
  loops: [{ cog: "Site", name: "site_sync", intervalMs: JOBS_MS, run: tick }],
};
