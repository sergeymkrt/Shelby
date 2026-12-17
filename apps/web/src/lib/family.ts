import "server-only";

import {
  FAMILY_RANKS,
  type FamilyCheckContext,
  type FamilyChannelInfo,
  type FamilyRoleInfo,
  familyIdOf,
} from "@shelby/core/site";
import {
  getSetting,
  idsFromValue,
  listFamilyChannels,
  listFamilyMembersWithRoles,
  listFamilyRoles,
} from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";

/** Ключи настроек бота семьи, по которым сайт решает, кто в семье (те же, что у бота). */
const FAMILY_ROLE_KEY = "family_role_id";
const MANAGEMENT_ROLES_KEY = "management_role_ids";
const ROSTER_KEY = "roster_roles";
const CHIEF_KEY = "chief_recruiter_id";
const ADMIN_ROLES_KEY = "site_admin_role_ids";
const ADMIN_USERS_KEY = "site_admin_user_ids";

/** Семейная роль, роли руководства и доверенные администраторы панели бота — один раз на запрос. */
export const getFamilyRoleSettings = cache(
  async (): Promise<{
    familyRoleId: string | null;
    managementRoleIds: Set<string>;
    adminRoleIds: Set<string>;
    adminUserIds: Set<string>;
  }> => {
    const db = getDb();
    const [family, management, adminRoles, adminUsers] = await Promise.all([
      getSetting(db, FAMILY_ROLE_KEY),
      getSetting(db, MANAGEMENT_ROLES_KEY, []),
      getSetting(db, ADMIN_ROLES_KEY, []),
      getSetting(db, ADMIN_USERS_KEY, []),
    ]);
    return {
      familyRoleId: familyIdOf(family),
      managementRoleIds: idsFromValue(management),
      adminRoleIds: idsFromValue(adminRoles),
      adminUserIds: idsFromValue(adminUsers),
    };
  },
);

/** Роли, каналы и участники сервера семьи для проверки настроек (кэш бота семьи). */
export async function loadFamilyCheckContext(): Promise<
  FamilyCheckContext & {
    roleList: Awaited<ReturnType<typeof listFamilyRoles>>;
    channelList: Awaited<ReturnType<typeof listFamilyChannels>>;
  }
> {
  const db = getDb();
  const [roleList, channelList, members, { familyRoleId }] = await Promise.all([
    listFamilyRoles(db),
    listFamilyChannels(db),
    listFamilyMembersWithRoles(db),
    getFamilyRoleSettings(),
  ]);
  return {
    roleList,
    channelList,
    roles: new Map<string, FamilyRoleInfo>(
      roleList.map((r) => [r.roleId, { name: r.name, assignable: r.assignable }]),
    ),
    channels: new Map<string, FamilyChannelInfo>(
      channelList.map((c) => [c.channelId, { name: c.name, type: c.type }]),
    ),
    members: new Set(members.map((m) => m.discordId)),
    familyRoleId,
  };
}

export interface RosterPerson {
  discordId: string;
  name: string;
  avatarUrl: string | null;
  chief: boolean;
}

export interface RosterGroup {
  key: string;
  title: string;
  emoji: string;
  people: RosterPerson[];
}

/**
 * Состав по рангам, как в канале состава у бота: человек — в самом высоком своём ранге, ранг без роли
 * не показывается. Chief рекрутёров помечен. Из кэша сервера семьи.
 */
export async function getFamilyRoster(): Promise<{ groups: RosterGroup[]; total: number }> {
  const db = getDb();
  const [members, rawRoster, rawChief] = await Promise.all([
    listFamilyMembersWithRoles(db),
    getSetting(db, ROSTER_KEY),
    getSetting(db, CHIEF_KEY),
  ]);
  const mapping = new Map<string, string>();
  if (rawRoster && typeof rawRoster === "object" && !Array.isArray(rawRoster)) {
    for (const [key, value] of Object.entries(rawRoster as Record<string, unknown>)) {
      const id = familyIdOf(value);
      if (id) mapping.set(key, id);
    }
  }
  const chief = familyIdOf(rawChief);
  const groups: RosterGroup[] = FAMILY_RANKS.filter(([key]) => mapping.has(key)).map(
    ([key, title, emoji]) => ({
      key,
      title,
      emoji,
      people: [],
    }),
  );
  let total = 0;
  for (const m of members) {
    const roles = new Set(m.roleIds);
    const group = groups.find((g) => roles.has(mapping.get(g.key)!));
    if (!group) continue;
    group.people.push({
      discordId: m.discordId,
      name: m.name,
      avatarUrl: m.avatarUrl,
      chief: m.discordId === chief,
    });
    total++;
  }
  const collator = new Intl.Collator("ru");
  for (const g of groups) g.people.sort((a, b) => collator.compare(a.name, b.name));
  return { groups, total };
}
