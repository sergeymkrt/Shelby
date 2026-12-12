"use server";

import {
  checkMemberEdit,
  decisionTone,
  EMS_POSITION_TITLE,
  type EmsDepartment,
  type EmsPosition,
  emsCan,
  holds,
  isLeadershipStanding,
  MEMBER_STANDING_TITLE,
  memberNickPrefix,
  type MemberRolePlan,
  type MemberStanding,
  type OutboxMessage,
  planMemberRoles,
  primaryDepartment,
  standingOf,
  standingPosition,
} from "@shelby/core/site";
import {
  auditEmsRoleChanges,
  completeRoleChange,
  enqueueRoleChange,
  getEmsMember,
  getEmsRank,
  lastRoleChange,
  notify,
  recordStaffEvent,
  setEmsRank,
  upsertEmsMember,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { actorOf } from "./forms";
import { memberEditDenied } from "./members";
import { canAssignRank } from "./ranks";
import { getGrants } from "./rights";
import { getRoleMap, getViewer } from "./viewer";

export type MemberResult = { ok: boolean; message: string };
const fail = (message: string): MemberResult => ({ ok: false, message });

const placeTitle = (p: { department: string | null; standing: MemberStanding }) =>
  `${p.department ?? "без отдела"}, ${MEMBER_STANDING_TITLE[p.standing]}`;

/**
 * Руководство меняет отдел, должность и ранг прямо в карточке, без отчётов (№91). Роли Discord выдают руками
 * по подсказке на карточке (`completeRoleTask`).
 * base — что было в форме при открытии: если это уже поменял другой — отказ.
 */
export async function saveMember(
  userId: string,
  raw: unknown,
  base: { department: string | null; standing: string; rank: number | null },
): Promise<MemberResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a || typeof userId !== "string" || !/^\d{1,20}$/.test(userId) || !base)
    return fail("Обновите страницу.");
  const edit = checkMemberEdit(raw);
  if (typeof edit === "string") return fail(edit);
  const db = getDb();
  const [member, subject] = await Promise.all([getEmsMember(db, userId), actorOf(userId)]);
  if (!member || member.leftAt || !subject) return fail("Этого человека нет на сервере EMS.");
  const denied = await memberEditDenied(viewer, subject);
  if (denied) return fail(denied);

  const from = primaryDepartment(subject);
  const before = {
    department: from,
    standing: standingOf(subject, from),
    rank: await getEmsRank(db, userId),
  };
  if (before.department !== base.department || before.standing !== base.standing || before.rank !== base.rank)
    return fail("Данные уже изменились: обновите страницу.");
  if (edit.standing === "high_staff" && before.standing !== "high_staff")
    return fail("HighStaff — не должность: выберите другую.");
  if (edit.rank === null && before.rank !== null) return fail("Выберите ранг.");
  const moved = edit.department !== from || edit.standing !== before.standing || subject.departments.size > 1;
  const ranked = edit.rank !== null && edit.rank !== before.rank;
  if (!moved && !ranked) return fail("Ничего не изменилось.");

  // Должности: каждую снятую и новую проверяем правами §7.3 (Head HAD — только куратор HAD и CD/DCD).
  const position = standingPosition(edit.standing);
  const removed: [EmsDepartment, EmsPosition][] = [];
  const added = !!position && !!edit.department && !holds(subject, position, edit.department);
  let plan: MemberRolePlan | null = null;
  if (moved) {
    const grants = await getGrants();
    const check = (permission: "assign" | "revoke", department: EmsDepartment, p: EmsPosition) =>
      emsCan(a, { permission, object: "staff", department, position: p, subjectId: userId }, grants);
    for (const [d, set] of subject.positions)
      for (const p of set) if (d !== edit.department || p !== position) removed.push([d, p]);
    for (const [d, p] of removed) {
      const r = check("revoke", d, p);
      if (!r.allowed) return fail(`Снять с должности ${EMS_POSITION_TITLE[p]} ${d} нельзя. ${r.reason}`);
    }
    // Руководство (ACD, DCD, CD) — тоже ступень: снять прежнюю и поставить новую.
    if (edit.standing !== before.standing) {
      const leader = (permission: "assign" | "revoke", leadership: "acd" | "dcd" | "cd") =>
        emsCan(a, { permission, object: "staff", leadership, subjectId: userId }, grants);
      if (isLeadershipStanding(before.standing)) {
        const r = leader("revoke", before.standing);
        if (!r.allowed) return fail(`Снять ${MEMBER_STANDING_TITLE[before.standing]} нельзя. ${r.reason}`);
      }
      if (isLeadershipStanding(edit.standing)) {
        const r = leader("assign", edit.standing);
        if (!r.allowed) return fail(`Назначить ${MEMBER_STANDING_TITLE[edit.standing]} нельзя. ${r.reason}`);
      }
    }
    if (added) {
      const r = check("assign", edit.department!, position);
      if (!r.allowed)
        return fail(`Назначить на ${EMS_POSITION_TITLE[position]} ${edit.department} нельзя. ${r.reason}`);
    }
    const p = planMemberRoles({
      roleIds: subject.roleIds,
      mappings: await getRoleMap(),
      department: edit.department,
      standing: edit.standing,
    });
    if (typeof p === "string") return fail(p);
    plan = p;
  }

  const name =
    [member.firstName, member.lastName].filter(Boolean).join(" ") ||
    member.serverNick ||
    member.globalName ||
    member.username;
  if (ranked) {
    if (!(await canAssignRank(viewer, subject))) return fail("Ранг этому сотруднику вы не меняете.");
    const r = await setEmsRank(
      db,
      {
        discordId: userId,
        rank: edit.rank!,
        expectedFrom: before.rank,
        auditUrl: null,
        subjectName: name,
        department: edit.department ?? "",
        anyTime: true,
      },
      me,
    );
    if (!r.ok) return fail("Ранг только что поменял кто-то другой: обновите страницу.");
    await notify(db, {
      recipients: [userId],
      category: "promotions",
      group: "mine_staff",
      tone: before.rank === null ? null : decisionTone(edit.rank! > before.rank),
      title: before.rank === null ? `Вам выдан ранг ${edit.rank}` : `Ваш ранг: ${before.rank} → ${edit.rank}`,
      body: edit.note || "Ранг изменило руководство.",
      link: "/ems/me/rank",
    });
  }
  if (moved && plan) {
    await enqueueRoleChange(db, userId, {
      ...plan,
      reason: `Сайт EMS: ${viewer.profile?.nick ?? me}`,
      nickPrefix: memberNickPrefix(subject, edit.department, edit.standing),
    });
    const event = {
      userId,
      userName: name,
      departmentFrom: "",
      submissionId: null,
      auditLink: "",
      note: edit.note,
      actorId: me,
    };
    for (const [d, p] of removed)
      await recordStaffEvent(db, { ...event, kind: "remove", departmentTo: d, position: p });
    if (edit.department !== from)
      await recordStaffEvent(db, {
        ...event,
        kind: "transfer",
        departmentFrom: from ?? "",
        departmentTo: edit.department ?? "",
        position: null,
      });
    if (added)
      await recordStaffEvent(db, { ...event, kind: "appoint", departmentTo: edit.department!, position });
    await writeEmsAudit(db, {
      actorId: me,
      action: "staff.member",
      objectType: "staff_member",
      objectId: userId,
      oldValue: before,
      newValue: { ...edit, roles: plan },
      summary: `${name}: ${placeTitle(before)} → ${placeTitle(edit)}`,
    });
  }
  for (const path of [
    `/ems/work/members/${userId}`,
    "/ems/work/members",
    "/ems/work/personnel",
    "/ems/work/actions",
  ])
    revalidatePath(path);
  return {
    ok: true,
    message: moved ? "Сохранено. Роли и ник в Discord бот поменяет за несколько секунд." : "Сохранено.",
  };
}

/**
 * «Роли выданы»: бота на сервере EMS нет, руководство выдаёт и снимает роли в Discord руками по карточке и
 * отмечает здесь. Сайт сразу считает роли такими (кэш ems_member_roles), а при следующей сверке человека с
 * Discord (его вход на сайт) берёт настоящие — если роли не выдали, всё вернётся.
 */
export async function completeRoleTask(userId: string, id: number): Promise<MemberResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || typeof userId !== "string" || !/^\d{1,20}$/.test(userId) || !Number.isSafeInteger(id))
    return fail("Обновите страницу.");
  const db = getDb();
  const [member, subject, change] = await Promise.all([
    getEmsMember(db, userId),
    actorOf(userId),
    lastRoleChange(db, userId),
  ]);
  if (!member || member.leftAt || !subject) return fail("Этого человека нет на сервере EMS.");
  if (!viewer.access.admin && (await memberEditDenied(viewer, subject)))
    return fail("Роли этому сотруднику вы не меняете.");
  if (!change || change.id !== id || change.status !== "pending")
    return fail("Уже отмечено: обновите страницу.");
  let roles: OutboxMessage["roles"];
  try {
    roles = (JSON.parse(change.payload) as OutboxMessage).roles;
  } catch {
    roles = undefined;
  }
  if (!roles || !(await completeRoleChange(db, id))) return fail("Уже отмечено: обновите страницу.");
  const next = new Set(member.roleIds.filter((r) => !roles.remove.includes(r)));
  for (const r of roles.add) next.add(r);
  const roleChange = await upsertEmsMember(db, {
    discordId: userId,
    username: member.username,
    globalName: member.globalName,
    serverNick: member.serverNick,
    avatarUrl: member.avatarUrl,
    joinedAt: member.joinedAt,
    roleIds: [...next],
  });
  if (roleChange) await auditEmsRoleChanges(db, [roleChange]);
  await writeEmsAudit(db, {
    actorId: me,
    action: "staff.roles",
    objectType: "staff_member",
    objectId: userId,
    newValue: roles,
    summary: `Роли в Discord выданы руками: ${userId}`,
  });
  revalidatePath(`/ems/work/members/${userId}`);
  revalidatePath("/ems/work/members");
  return { ok: true, message: "Отмечено." };
}
