import type { EmsMemberSnapshot, EmsRoleSnapshot } from "@shelby/db";

/** Нужное от discord.js GuildMember: так снимок можно проверить тестом без Discord. */
export interface MemberLike {
  id: string;
  nickname: string | null;
  joinedAt: Date | null;
  user: { username: string; globalName: string | null; bot: boolean };
  roles: { cache: { keys(): IterableIterator<string> } };
  guild: { id: string };
  displayAvatarURL(options: { size: number }): string;
}

export interface RoleLike {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
  guild: { id: string };
}

/** Участник для базы. Роль @everyone (её ID = ID сервера) не храним: она у всех. */
export function memberSnapshot(m: MemberLike): EmsMemberSnapshot {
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

export function roleSnapshot(r: RoleLike): EmsRoleSnapshot {
  return { roleId: r.id, name: r.name, color: r.color, position: r.position, managed: r.managed };
}

/** @everyone в списке ролей не нужна. */
export const isEveryone = (r: RoleLike) => r.id === r.guild.id;
