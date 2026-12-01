/** Смена ника участника с записью в историю (set_member_nick из utils/nickname.py). */
import { addNicknameHistory, type Db } from "@shelby/db";
import type { GuildMember } from "discord.js";

/** Меняет ник и пишет историю. Ошибки Discord (нет прав и т. п.) пробрасываются вызывающему. */
export async function setMemberNick(
  db: Db,
  member: GuildMember,
  nick: string,
  options: { reason: string; autoRestored?: boolean },
): Promise<void> {
  const oldNick = member.nickname; // до правки: старое значение нужно для истории
  await member.setNickname(nick, options.reason);
  await addNicknameHistory(db, {
    userId: member.id,
    oldNick,
    newNick: nick,
    autoRestored: options.autoRestored ?? false,
    reason: options.reason,
  });
}

/** Участник сервера по ID: из кэша или запросом, null — если его нет. */
export async function fetchMember(guild: GuildMember["guild"], userId: string): Promise<GuildMember | null> {
  try {
    return guild.members.cache.get(userId) ?? (await guild.members.fetch(userId));
  } catch {
    return null;
  }
}
