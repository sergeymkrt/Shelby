/** Роли участника по порядку, как member.roles в disnake: снизу вверх по позиции. */
import type { Role } from "discord.js";

export function sortedRoles(roles: Iterable<Role>): Role[] {
  return [...roles].sort((a, b) => a.comparePositionTo(b));
}
