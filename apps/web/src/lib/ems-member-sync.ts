import "server-only";

import {
  addUnknownEmsRoles,
  auditEmsRoleChanges,
  type EmsMemberSnapshot,
  getDiscordAccount,
  getEmsMember,
  markEmsMemberLeft,
  settleRoleChanges,
  upsertEmsMember,
  warnDepartmentConflicts,
} from "@shelby/db/site";
import { getAuth } from "./auth";
import { getDb } from "./db";
import { emsServerId } from "./env";

/**
 * Кто человек на сервере EMS — без бота: при входе через Discord человек разрешает сайту видеть свою карточку
 * на сервере (scope `guilds.members.read`), и сайт спрашивает у Discord его ник и роли
 * (`GET /users/@me/guilds/{сервер}/member`). Так же — раз в SYNC_MS, пока человек ходит по сайту (getViewer).
 * Результат пишется в тот же кэш ems_members, по которому сайт решает права.
 */

/** Разрешение Discord, без которого сайт не видит роли человека на сервере EMS. */
export const MEMBER_SCOPE = "guilds.members.read";

/** Как часто сверять роли того, кто ходит по сайту. */
export const SYNC_MS = 15 * 60_000;

/** Ответ Discord «участник сервера» (нужные поля). */
export interface DiscordGuildMember {
  user?: { id: string; username: string; global_name?: string | null; avatar?: string | null };
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
  joined_at?: string | null;
}

const CDN = "https://cdn.discordapp.com";

/** Аватар как у бота раньше: серверный, если есть, иначе аккаунта, иначе стандартный. 128 px. */
export function memberAvatarUrl(serverId: string, m: DiscordGuildMember): string | null {
  const u = m.user;
  if (!u) return null;
  const ext = (hash: string) => (hash.startsWith("a_") ? "gif" : "png");
  if (m.avatar)
    return `${CDN}/guilds/${serverId}/users/${u.id}/avatars/${m.avatar}.${ext(m.avatar)}?size=128`;
  if (u.avatar) return `${CDN}/avatars/${u.id}/${u.avatar}.${ext(u.avatar)}?size=128`;
  return `${CDN}/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;
}

/** Ответ Discord → снимок участника для базы. Роль @everyone (ID = ID сервера) не храним. */
export function memberFromDiscord(serverId: string, m: DiscordGuildMember): EmsMemberSnapshot | null {
  if (!m.user) return null;
  return {
    discordId: m.user.id,
    username: m.user.username,
    globalName: m.user.global_name ?? null,
    serverNick: m.nick ?? null,
    avatarUrl: memberAvatarUrl(serverId, m),
    joinedAt: m.joined_at ? new Date(m.joined_at) : null,
    roleIds: m.roles.filter((id) => id !== serverId),
  };
}

export type MemberSyncResult = "ok" | "left" | "consent" | "skipped";

/** Последняя попытка по человеку: не спрашивать Discord чаще раза в минуту (лимиты, параллельные запросы). */
const attempts = new Map<string, number>();

/**
 * Сверить человека с сервером EMS. userId — ID пользователя сайта (Better Auth), discordId — его Discord ID.
 * consent — у входа нет нужного разрешения или Discord его отозвал: человеку нужно войти заново.
 * force — при входе: не ждать минуту после прошлой попытки.
 */
export async function syncEmsMember(
  userId: string,
  discordId: string,
  { force = false }: { force?: boolean } = {},
): Promise<MemberSyncResult> {
  const serverId = emsServerId();
  if (!serverId) return "skipped";
  const now = Date.now();
  if (!force && (attempts.get(discordId) ?? 0) > now - 60_000) return "skipped";
  attempts.set(discordId, now);

  const account = await getDiscordAccount(getDb(), userId);
  if (!account?.scopes.includes(MEMBER_SCOPE)) return "consent";
  let token: { accessToken?: string } | null;
  try {
    token = await getAuth().api.getAccessToken({ body: { accountId: account.id, userId } });
  } catch {
    // Токен обновить не вышло (Discord отозвал вход): без входа заново ролей не узнать.
    return "consent";
  }
  if (!token?.accessToken) return "consent";

  const res = await fetch(`https://discord.com/api/v10/users/@me/guilds/${serverId}/member`, {
    headers: { authorization: `Bearer ${token.accessToken}` },
    cache: "no-store",
  });
  const db = getDb();
  if (res.status === 404) {
    // На сервере EMS нет: был — помечаем ушедшим.
    const known = await getEmsMember(db, discordId);
    if (known && known.leftAt === null) {
      const change = await markEmsMemberLeft(db, discordId);
      if (change) await auditEmsRoleChanges(db, [change]);
    }
    return "left";
  }
  if (res.status === 401 || res.status === 403) return "consent";
  if (!res.ok) return "skipped"; // 429 и сбои Discord — в следующий раз.
  const snapshot = memberFromDiscord(serverId, (await res.json()) as DiscordGuildMember);
  if (!snapshot || snapshot.discordId !== discordId) return "skipped";
  await addUnknownEmsRoles(db, snapshot.roleIds);
  const change = await upsertEmsMember(db, snapshot);
  if (change) {
    await auditEmsRoleChanges(db, [change]);
    // Получил роль второго отдела — предупредить CD и DCD (§7.1).
    await warnDepartmentConflicts(db, [change]);
  }
  await settleRoleChanges(db, discordId, snapshot.roleIds);
  return "ok";
}
