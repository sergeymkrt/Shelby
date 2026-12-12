/**
 * Сотрудники EMS (№91, №95): список и карточка человека, смена отдела и должности с ролями Discord.
 *
 * - Место в отделе — отдел и одна ступень: без должности, инструктор, Dep Head, Head, куратор. HighStaff —
 *   не должность (№101): роль идёт вместе с Dep Head и выше; ступень есть только у тех, у кого роль без должности.
 * - Ник на сервере меняется вместе с местом (№101): префикс — `memberNickPrefix`, имя и Static остаются.
 * - Роли Discord под место считает `planMemberRoles` по таблице Ж2; выдают их руками по подсказке.
 *   Руководство (ACD, DCD, CD) — тоже ступень. Роли сотрудника и «Терапевт» не трогаются; роли не из таблицы — тоже.
 */
import {
  EMS_POSITIONS,
  EMS_SITE_ROLE_INFO,
  type EmsActor,
  type EmsDepartment,
  type EmsPosition,
  type EmsRoleMapping,
  isEmsDepartment,
  resolveEmsActor,
} from "./ems-roles";

export const MEMBER_STANDINGS = [
  "none",
  "instructor",
  "high_staff",
  "dep_head",
  "head",
  "curator",
  "acd",
  "dcd",
  "cd",
] as const;
export type MemberStanding = (typeof MEMBER_STANDINGS)[number];

export const MEMBER_STANDING_TITLE: Record<MemberStanding, string> = {
  none: "Без должности",
  instructor: "Инструктор",
  high_staff: "HighStaff",
  dep_head: "Dep Head",
  head: "Head",
  curator: "Куратор",
  acd: "Assistant Chief Doctor",
  dcd: "Deputy Chief Doctor",
  cd: "Chief Doctor",
};

/** Руководство (ACD, DCD, CD): в карточке их ставит техадминистратор и CD/DCD; отдел — по желанию. */
export const LEADERSHIP_STANDINGS = ["acd", "dcd", "cd"] as const;
export type LeadershipStanding = (typeof LEADERSHIP_STANDINGS)[number];
export const isLeadershipStanding = (s: unknown): s is LeadershipStanding =>
  typeof s === "string" && (LEADERSHIP_STANDINGS as readonly string[]).includes(s);

const NICK_LEADERSHIP: Record<LeadershipStanding, string> = { acd: "ACD", dcd: "DCD", cd: "CD" };

export const isMemberStanding = (v: unknown): v is MemberStanding =>
  typeof v === "string" && (MEMBER_STANDINGS as readonly string[]).includes(v);

/** Ступени, на которые назначают: HighStaff — не должность (№101). */
export const ASSIGNABLE_STANDINGS: readonly MemberStanding[] = MEMBER_STANDINGS.filter(
  (s) => s !== "high_staff",
);

/** Должность в нике: «Inst. DI | Имя Фамилия | Static». Без должности — только отдел. */
const NICK_POSITION: Record<EmsPosition, string> = {
  instructor: "Inst.",
  dep_head: "Dep.Head",
  head: "Head",
  curator: "Cur.",
};

/** Префикс ника под место: «CD», «Head PM», «PM»; null — ник не трогать (нет отдела). */
export function memberNickPrefix(
  _actor: EmsActor,
  department: EmsDepartment | null,
  standing: MemberStanding,
): string | null {
  if (isLeadershipStanding(standing)) return NICK_LEADERSHIP[standing];
  if (!department) return null;
  const position = standingPosition(standing);
  return position ? `${NICK_POSITION[position]} ${department}` : department;
}

/** Ступень как должность отдела; HighStaff и «без должности» — null. */
export const standingPosition = (s: MemberStanding): EmsPosition | null =>
  (EMS_POSITIONS as readonly string[]).includes(s) ? (s as EmsPosition) : null;

/** Нынешняя ступень человека в отделе: старшая из его должностей. */
export function standingOf(actor: EmsActor, department: EmsDepartment | null): MemberStanding {
  if (actor.cd) return "cd";
  if (actor.dcd) return "dcd";
  if (actor.acd) return "acd";
  const held = department ? actor.positions.get(department) : undefined;
  // EMS_POSITIONS — от старшей к младшей; HighStaff старше инструктора.
  for (const p of EMS_POSITIONS) {
    if (p === "instructor" && actor.highStaff) return "high_staff";
    if (held?.has(p)) return p;
  }
  return actor.highStaff ? "high_staff" : "none";
}

/** Должности человека словами: «Chief Doctor», «Head PM»; HighStaff — только без должности. */
export function positionTitlesOf(a: EmsActor): string[] {
  const out: string[] = [];
  for (const role of ["cd", "dcd", "acd"] as const) if (a[role]) out.push(EMS_SITE_ROLE_INFO[role].title);
  for (const [d, set] of a.positions) for (const p of set) out.push(`${EMS_SITE_ROLE_INFO[p].title} ${d}`);
  if (a.highStaff && !out.length) out.push("HighStaff");
  return out;
}

/** Что выставить в карточке: место в отделе и ранг. */
export interface MemberEdit {
  department: EmsDepartment | null;
  standing: MemberStanding;
  rank: number | null;
  note: string;
}

export const MEMBER_NOTE_MAX = 500;

export function checkMemberEdit(raw: unknown): MemberEdit | string {
  if (typeof raw !== "object" || raw === null) return "Форма не прочитана.";
  const r = raw as Record<string, unknown>;
  const department = isEmsDepartment(r.department) ? r.department : null;
  if (r.department && !department) return "Нет такого отдела.";
  if (!isMemberStanding(r.standing)) return "Выберите должность.";
  if (!department && r.standing !== "none" && !isLeadershipStanding(r.standing))
    return "Для должности нужен отдел.";
  const rank = r.rank === null || r.rank === "" || r.rank === undefined ? null : Number(r.rank);
  if (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 16)) return "Ранг — от 1 до 16.";
  const note = typeof r.note === "string" ? r.note.trim() : "";
  if (note.length > MEMBER_NOTE_MAX) return `Заметка не длиннее ${MEMBER_NOTE_MAX} знаков.`;
  return { department, standing: r.standing, rank, note };
}

export interface MemberRolePlan {
  /** Роли, которые должны быть, и которых быть не должно: бот сам сверит с тем, что есть. */
  add: string[];
  remove: string[];
}

const PLACEMENT: ReadonlySet<string> = new Set([
  "department",
  "high_staff",
  ...EMS_POSITIONS,
  ...LEADERSHIP_STANDINGS,
]);

/**
 * Роли Discord под место в отделе. Строка — почему так сделать нельзя: роль не сопоставлена в Ж2 или одна
 * роль Discord даёт сразу нужное и лишнее.
 */
export function planMemberRoles(input: {
  roleIds: Iterable<string>;
  mappings: readonly EmsRoleMapping[];
  department: EmsDepartment | null;
  standing: MemberStanding;
}): MemberRolePlan | string {
  const { department, standing, mappings } = input;
  const position = standingPosition(standing);
  const highStaff = standing === "high_staff" || (position !== null && position !== "instructor");
  const leader = isLeadershipStanding(standing) ? standing : null;
  const wanted = (m: EmsRoleMapping) =>
    m.siteRole === "department"
      ? m.department === department
      : m.siteRole === "high_staff"
        ? highStaff
        : isLeadershipStanding(m.siteRole)
          ? m.siteRole === leader
          : m.siteRole === position && (m.department === null || m.department === department);

  const byRole = new Map<string, EmsRoleMapping[]>();
  for (const m of mappings) byRole.set(m.discordRoleId, [...(byRole.get(m.discordRoleId) ?? []), m]);
  // Роль, которая даёт ещё и сотрудника, руководство или «Терапевта», не выдаём и не снимаем.
  const movable = [...byRole].filter(([, ms]) => ms.every((m) => PLACEMENT.has(m.siteRole)));
  const remove = movable.filter(([, ms]) => !ms.every(wanted)).map(([id]) => id);
  const free = movable.filter(([, ms]) => ms.every(wanted));

  const held = new Set(input.roleIds);
  const kept = new Set([...held].filter((id) => !remove.includes(id)));
  const add = new Set(free.filter(([id]) => held.has(id)).map(([id]) => id));
  const need = (siteRole: string, title: string): string | null => {
    const gives = (ms: EmsRoleMapping[]) => ms.some((m) => m.siteRole === siteRole && wanted(m));
    if ([...kept].some((id) => gives(byRole.get(id) ?? []))) return null;
    const options = free.filter(([, ms]) => gives(ms));
    // Своя роль отдела («Head PM») точнее общей («Head»).
    const best =
      options.find(([, ms]) => ms.some((m) => m.siteRole === siteRole && m.department)) ?? options[0];
    if (!best)
      return `Роли «${title}» не сопоставлена роль Discord: это настраивается в админке, «Роли и права».`;
    add.add(best[0]);
    kept.add(best[0]);
    return null;
  };
  const problem =
    (department ? need("department", `Отдел ${department}`) : null) ??
    (position ? need(position, `${EMS_SITE_ROLE_INFO[position].title} ${department ?? ""}`.trim()) : null) ??
    (highStaff ? need("high_staff", "HighStaff") : null) ??
    (leader ? need(leader, EMS_SITE_ROLE_INFO[leader].title) : null);
  if (problem) return problem;

  // Проверка итога той же функцией, что решает права.
  const after = resolveEmsActor({ discordId: "0", roleIds: [...kept], mappings });
  const positions = [...after.positions].flatMap(([d, set]) => [...set].map((p) => `${d}:${p}`));
  const ok =
    after.employee &&
    [...after.departments].join() === (department ?? "") &&
    positions.join() === (position ? `${department}:${position}` : "") &&
    after.highStaff === highStaff &&
    after.cd === (leader === "cd") &&
    after.dcd === (leader === "dcd") &&
    after.acd === (leader === "acd");
  if (!ok)
    return "Роли Discord так не поменять: одна из них даёт сразу нужное и лишнее. Поправьте вручную в Discord.";
  return { add: [...add], remove };
}
