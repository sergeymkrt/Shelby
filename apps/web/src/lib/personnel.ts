import "server-only";

import {
  EMS_DEPARTMENTS,
  EMS_POSITIONS,
  VACANCY_DEPARTMENTS,
  VACANCY_TITLES,
  positionOf,
  positionOption,
  type FormAnswers,
  type FormSchema,
  type EmsActor,
  type EmsDepartment,
  type EmsRightsRequest,
  emsCan,
  isEmsDepartment,
  isEmsStaff,
  isIntern,
  isLeadership,
  isStaffFormKind,
  POSITION_QUESTION,
  primaryDepartment,
  type SubmissionStatus,
  type StaffEventKind,
  type StaffFormKind,
  staffRoleMismatch,
  transferCommand,
} from "@shelby/core/site";
import {
  type EmsStaffEventRow,
  listInternTransfers,
  listEmsForms,
  listEmsVacancies,
  listStaffEvents,
  listStaffSubmissions,
  listUnexecutedStaff,
  type StaffSubmissionRow,
} from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { readEnv } from "./env";
import { answersOf, submissionLink, submissionSchema } from "./forms";
import { employeeOptions, staffActors } from "./punishments";
import { canAssignRank } from "./ranks";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

/** Старший состав для «Отчёта о помощи»: HighStaff и руководство. */
export const seniorStaffOptions = cache(async () => {
  const [staff, people] = await Promise.all([staffActors(), employeeOptions()]);
  const senior = new Set(
    staff.filter(({ actor }) => actor.highStaff || isLeadership(actor)).map(({ m }) => m.discordId),
  );
  return people
    .filter((p) => senior.has(p.discordId))
    .map((p) => ({ discordId: p.discordId, name: p.name, staticId: p.staticId }));
});

const actorsById = cache(
  async () => new Map((await staffActors()).map(({ m, actor }) => [m.discordId, actor])),
);

/** Роль отдела в Discord по таблице Ж2: для команды `/перевод`. */
async function departmentRoleIds(): Promise<Map<EmsDepartment, string>> {
  const map = new Map<EmsDepartment, string>();
  for (const r of await getRoleMap())
    if (r.siteRole === "department" && r.department && !map.has(r.department))
      map.set(r.department, r.discordRoleId);
  return map;
}

function staffRequest(
  row: StaffSubmissionRow,
  permission: EmsRightsRequest["permission"],
  author: EmsActor | null,
): EmsRightsRequest {
  return {
    permission,
    object: "staff",
    staffForm: row.form.staffKind as StaffFormKind,
    department: isEmsDepartment(row.s.department) ? row.s.department : null,
    authorId: row.s.authorId,
    author,
    subjectId: permission === "assign" ? row.s.authorId : (row.s.subjectId ?? undefined),
    createdAt: row.s.createdAt,
    vacancy: row.form.staffKind === "position" ? positionOf(answersOf(row.s.answers))?.title : undefined,
  };
}

export interface StaffQueueItem {
  id: number;
  kind: StaffFormKind;
  title: string;
  status: string;
  authorName: string;
  department: string | null;
  subjectName: string | null;
  rank: number | null;
  createdAt: Date;
  link: string;
  /** Может ли смотрящий решать (иначе — только видит). */
  decide: boolean;
}

export interface StaffExecutionItem {
  /** null — перевод интерна в PM на 3 ранге: заявления нет (№71). */
  submissionId: number | null;
  kind: "transfer" | "transfer_out";
  userId: string;
  userName: string;
  from: string;
  to: string;
  /** Одобрено заявление или выдан 3 ранг интерну. */
  decidedAt: Date | null;
  /** Заявление; у интерна — кадровый аудит повышения, если он есть. */
  link: string | null;
  /** Команда `/перевод` для копирования (у перевода из EMS команды нет). */
  command: string | null;
}

export interface StaffHistoryItem extends EmsStaffEventRow {
  mismatch: string[];
}

export interface PersonnelView {
  queue: StaffQueueItem[];
  executions: StaffExecutionItem[];
  history: StaffHistoryItem[];
  /** Может назначать или снимать хоть кого-то (§7.3): показать форму. */
  appoint: boolean;
}

const INTERN_MOVED_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Среди кого искать переводы интернов: с ролью IN и недавние интерны, кому роль PM уже дали. У кого есть
 * одобренное и не исполненное заявление, тот переводится по нему.
 */
export async function internTransferScope() {
  const [staff, approved] = await Promise.all([staffActors(), listUnexecutedStaff(getDb())]);
  const byForm = new Set(approved.map((r) => r.s.authorId));
  const rest = staff.map((x) => x.actor).filter((x) => !byForm.has(x.discordId));
  return {
    interns: rest.filter(isIntern).map((x) => x.discordId),
    moved: rest.filter((x) => x.departments.has("PM") && !isEmsStaff(x)).map((x) => x.discordId),
    since: new Date(Date.now() - INTERN_MOVED_MS),
  };
}

/** Перевод интерна исполняют те, кто принимает в PM, и те, кто выдаёт ему ранг. */
export async function canTransferIntern(viewer: Viewer, subject: EmsActor): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  const byPm = emsCan(
    viewer.actor,
    {
      permission: "assign",
      object: "staff",
      staffForm: "transfer",
      department: "PM",
      subjectId: subject.discordId,
    },
    await getGrants(),
  ).allowed;
  // Роль могли уже сменить на PM: ранг выдавал тот, кто вправе менять его интерну.
  return byPm || canAssignRank(viewer, { ...subject, departments: new Set(["IN"]) });
}

/**
 * Что из кадровых действий видит человек: заявления, которые он рассматривает или видит, одобренные
 * переводы, которые он исполняет, форма назначения и журнал. Каждое действие сервер проверяет ещё раз.
 */
export async function personnelView(viewer: Viewer): Promise<PersonnelView> {
  const a = viewer.actor;
  if (!a || !viewer.discordId || !viewer.access.signedIn)
    return { queue: [], executions: [], history: [], appoint: false };
  const db = getDb();
  const [grants, actors, open, approved, events, roles, interns, people] = await Promise.all([
    getGrants(),
    actorsById(),
    listStaffSubmissions(db, ["pending", "taken"]),
    listUnexecutedStaff(db),
    listStaffEvents(db, { limit: 100 }),
    departmentRoleIds(),
    internTransferScope().then((scope) => listInternTransfers(db, scope)),
    employeeOptions(),
  ]);
  const can = (r: EmsRightsRequest) => emsCan(a, r, grants).allowed;
  const authorOf = (row: StaffSubmissionRow) => actors.get(row.s.authorId) ?? null;

  const queue: StaffQueueItem[] = [];
  for (const row of open) {
    // Отчёты о помощи старшего состава — на панели руководства (№68), на должность — своей вкладкой (№89).
    const kind = row.form.staffKind;
    if (!isStaffFormKind(kind) || kind === "hs_help" || kind === "position") continue;
    const author = authorOf(row);
    const decide = can(staffRequest(row, "review", author));
    if (!decide && !can(staffRequest(row, "view", author))) continue;
    queue.push({
      id: row.s.id,
      kind,
      title: row.form.title,
      status: row.s.status,
      authorName: row.s.authorName ?? row.s.authorId,
      department: row.s.department,
      subjectName: row.s.subjectName,
      rank: row.s.rankFrom,
      createdAt: row.s.createdAt,
      link: submissionLink(row.s.token),
      decide,
    });
  }

  const executions: StaffExecutionItem[] = [];
  for (const row of approved) {
    const kind = row.form.staffKind;
    if (kind !== "transfer" && kind !== "transfer_out") continue;
    if (!can(staffRequest(row, "assign", authorOf(row)))) continue;
    const author = authorOf(row);
    const from = author ? (primaryDepartment(author) ?? "") : "";
    const to = kind === "transfer" ? (row.s.department ?? "") : "";
    const link = submissionLink(row.s.token);
    executions.push({
      submissionId: row.s.id,
      kind,
      userId: row.s.authorId,
      userName: row.s.authorName ?? row.s.authorId,
      from,
      to,
      decidedAt: row.s.decidedAt,
      link,
      command:
        kind === "transfer"
          ? transferCommand({
              userId: row.s.authorId,
              fromRoleId: isEmsDepartment(from) ? (roles.get(from) ?? null) : null,
              toRoleId: isEmsDepartment(to) ? (roles.get(to) ?? null) : null,
              link: `${readEnv().authUrl.replace(/\/$/, "")}${link}`,
            })
          : null,
    });
  }

  for (const x of interns) {
    const actor = actors.get(x.userId);
    if (!actor || !(await canTransferIntern(viewer, actor))) continue;
    executions.push({
      submissionId: null,
      kind: "transfer",
      userId: x.userId,
      userName: people.find((p) => p.discordId === x.userId)?.name ?? x.userId,
      from: "IN",
      to: "PM",
      decidedAt: x.at,
      link: x.auditUrl,
      command: transferCommand({
        userId: x.userId,
        fromRoleId: roles.get("IN") ?? null,
        toRoleId: roles.get("PM") ?? null,
        link: x.auditUrl ?? `${readEnv().authUrl.replace(/\/$/, "")}/ems/work/personnel`,
      }),
    });
  }

  // Назначать могут CD/DCD, ACD, кураторы, Head и Dep Head (§7.3) — форма видна им; права — при записи.
  const appoint = EMS_DEPARTMENTS.some((department) =>
    EMS_POSITIONS.some((position) =>
      can({ permission: "assign", object: "staff", department, position, subjectId: "0" }),
    ),
  );
  const seesHistory = appoint || executions.length > 0 || isLeadership(a) || a.highStaff || a.admin;
  const history = seesHistory
    ? events.map((e) => ({
        ...e,
        mismatch: staffRoleMismatch(actors.get(e.userId) ?? null, {
          kind: e.kind as StaffEventKind,
          departmentFrom: e.departmentFrom,
          departmentTo: e.departmentTo,
          position: e.position,
        }),
      }))
    : [];
  return { queue, executions, history, appoint };
}

export interface PositionApplication {
  id: number;
  status: SubmissionStatus;
  authorName: string;
  rank: number | null;
  createdAt: Date;
  link: string;
  schema: FormSchema;
  answers: FormAnswers;
}

export interface PositionGroup {
  /** «PM · Instructor». */
  vacancy: string;
  open: boolean;
  /** Сколько ждут решения. */
  waiting: number;
  list: PositionApplication[];
}

/**
 * Заявления на должности, которые рассматривает человек, по вакансиям (№89): нерешённые и, пока вакансия
 * открыта, решённые по ней.
 */
export async function positionApplications(viewer: Viewer): Promise<PositionGroup[]> {
  const a = viewer.actor;
  if (!a || !viewer.discordId || !viewer.access.signedIn) return [];
  const db = getDb();
  const [grants, actors, rows, vacancies] = await Promise.all([
    getGrants(),
    actorsById(),
    listStaffSubmissions(db, ["pending", "taken", "revision", "approved", "rejected"], 1000, "position"),
    openVacancies(),
  ]);
  // Открытых на одну должность может быть несколько: считаем с самой ранней.
  const openedAt = new Map<string, Date>();
  for (const v of vacancies) {
    const key = positionOption(v);
    const was = openedAt.get(key);
    if (!was || v.createdAt < was) openedAt.set(key, v.createdAt);
  }
  const schemas = new Map<string, FormSchema>();
  const groups = new Map<string, PositionGroup>();
  for (const row of rows) {
    const { s } = row;
    const answers = answersOf(s.answers);
    const position = positionOf(answers);
    if (!position) continue;
    const vacancy = positionOption(position);
    const decided = s.status === "approved" || s.status === "rejected";
    const since = openedAt.get(vacancy);
    if (decided && (!since || s.createdAt < since)) continue;
    if (!emsCan(a, staffRequest(row, "review", actors.get(s.authorId) ?? null), grants).allowed) continue;
    const version = `${s.formId}:${s.formVersion}`;
    const schema = schemas.get(version) ?? (await submissionSchema(s)).schema;
    schemas.set(version, schema);
    const group = groups.get(vacancy) ?? { vacancy, open: !!since, waiting: 0, list: [] };
    groups.set(vacancy, group);
    if (s.status === "pending" || s.status === "taken") group.waiting++;
    group.list.push({
      id: s.id,
      status: s.status as SubmissionStatus,
      authorName: s.authorName ?? s.authorId,
      rank: s.rankFrom,
      createdAt: s.createdAt,
      link: submissionLink(s.token),
      // Вакансия — заголовок списка, в ответах её не повторяем.
      schema: { questions: schema.questions.filter((q) => q.id !== POSITION_QUESTION) },
      answers,
    });
  }
  const order: SubmissionStatus[] = ["taken", "pending", "revision", "approved", "rejected"];
  for (const g of groups.values())
    g.list.sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status) || x.id - y.id);
  return [...groups.values()].sort((x, y) => x.vacancy.localeCompare(y.vacancy));
}

/** Какие вакансии смотрящий открывает и закрывает: отдел и его должности. */
export async function vacancyOptions(
  viewer: Viewer,
): Promise<{ department: EmsDepartment; titles: string[] }[]> {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn) return [];
  const grants = await getGrants();
  return VACANCY_DEPARTMENTS.map((department) => ({
    department,
    titles: VACANCY_TITLES.filter(
      (vacancy) => emsCan(a, { permission: "publish", object: "staff", department, vacancy }, grants).allowed,
    ),
  })).filter((x) => x.titles.length);
}

/** Анкета на вакансии: та, что принимает заявления, иначе последняя заготовка; архивная не в счёт. */
export async function getPositionForm() {
  const forms = (await listEmsForms(getDb())).filter((f) => f.staffKind === "position" && !f.archivedAt);
  return forms.find((f) => f.publishedVersion) ?? forms[0] ?? null;
}

export const openVacancies = () => listEmsVacancies(getDb(), { open: true });
