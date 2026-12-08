import "server-only";

import {
  EXAM_DEPARTMENTS,
  type EmsActor,
  type ExamDepartment,
  type ExamKind,
  type ExamRules,
  emsCan,
  examRulesScope,
  isExamOpen,
  parseExamRules,
} from "@shelby/core/site";
import { type EmsExamRow, getEmsNorms, listEmsChannels, listMyEmsSubmissions } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { emsServerId } from "./env";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Настройки экзаменов или лекций отдела (Ж4); не задавали — пустой список, версия 0. */
export const currentExamRules = cache(
  async (d: ExamDepartment, kind: ExamKind = "exam"): Promise<{ version: number; rules: ExamRules }> => {
    const row = await getEmsNorms(getDb(), examRulesScope(d, kind));
    // Лекции раньше брались из списка экзаменов: пока свой список не сохранили — он же (№79).
    if (!row && kind === "lecture") {
      const { rules } = await currentExamRules(d, "exam");
      return { version: 0, rules: { ...rules, attempts: null } };
    }
    return { version: row?.version ?? 0, rules: parseExamRules(row?.data) };
  },
);

/** Настройки всех отделов с экзаменами; у отдела без лекций список лекций не используется. */
export async function allExamRules(kind: ExamKind = "exam"): Promise<Record<ExamDepartment, ExamRules>> {
  const list = await Promise.all(EXAM_DEPARTMENTS.map((d) => currentExamRules(d, kind)));
  return Object.fromEntries(EXAM_DEPARTMENTS.map((d, i) => [d, list[i]!.rules])) as Record<
    ExamDepartment,
    ExamRules
  >;
}

async function can(actor: EmsActor, request: Parameters<typeof emsCan>[1]) {
  return emsCan(actor, request, await getGrants()).allowed;
}

/**
 * Куда человек записывается (№67): только экзамены своего отдела. Устный экзамен «Терапевта» принимает
 * PSID, поэтому подавшему заявление на квалификацию открыт и PSID.
 */
export async function examSignupDepartments(viewer: Viewer): Promise<ExamDepartment[]> {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return [];
  const own = EXAM_DEPARTMENTS.filter((d) => a.departments.has(d));
  if (own.includes("PSID")) return own;
  const mine = await listMyEmsSubmissions(getDb(), viewer.discordId, {
    statuses: ["pending", "taken", "revision", "approved"],
    limit: 500,
  });
  return mine.some((x) => x.form.slug === "therapist-application") ? [...own, "PSID"] : own;
}

/**
 * Сервис экзаменов: в каких отделах человек принимает экзамены (conduct), снимает чужого экзаменатора
 * (force) и правит список экзаменов (configure).
 */
export async function examRights(viewer: Viewer) {
  const a = viewer.actor;
  const none = {
    conduct: [] as ExamDepartment[],
    force: [] as ExamDepartment[],
    configure: [] as ExamDepartment[],
  };
  if (!a || !viewer.discordId || !viewer.access.signedIn) return none;
  const out = none;
  for (const d of EXAM_DEPARTMENTS) {
    const [conduct, force, configure] = await Promise.all([
      can(a, { permission: "review", object: "exams", department: d }),
      can(a, { permission: "revoke", object: "exams", department: d }),
      can(a, { permission: "configure", object: "exams", department: d }),
    ]);
    if (conduct) out.conduct.push(d);
    if (force) out.force.push(d);
    if (configure) out.configure.push(d);
  }
  return out;
}

/**
 * Что можно с записью: открыть карточку (любой сотрудник), вести её (экзаменатор отдела, не своя),
 * снять чужого экзаменатора (старший), отменить (сам сотрудник или закреплённый экзаменатор).
 */
export async function examAccess(viewer: Viewer, e: EmsExamRow) {
  const a = viewer.actor;
  const me = viewer.discordId;
  const no = { view: false, own: false, conduct: false, force: false, cancel: false };
  if (!a || !me) return no;
  const base = {
    object: "exams" as const,
    department: e.department as ExamDepartment,
    subjectId: e.subjectId,
  };
  const own = e.subjectId === me;
  const [view, conduct, force] = await Promise.all([
    can(a, { ...base, permission: "view" }),
    can(a, { ...base, permission: "review" }),
    can(a, { ...base, permission: "revoke" }),
  ]);
  const open = isExamOpen(e.status);
  const mineToRun = conduct && (!e.examinerId || e.examinerId === me);
  return {
    view: view || own,
    own,
    conduct: open && mineToRun,
    force: open && force && !!e.examinerId && e.examinerId !== me,
    cancel: open && (own || (conduct && e.examinerId === me)),
  };
}

export interface VoiceChannel {
  channelId: string;
  name: string;
  parentName: string | null;
}

/** Голосовые каналы сервера EMS из кэша бота. */
export const voiceChannels = cache(async (): Promise<VoiceChannel[]> =>
  (await listEmsChannels(getDb(), "voice")).map((c) => ({
    channelId: c.channelId,
    name: c.name,
    parentName: c.parentName,
  })),
);

/** Ссылка на голосовой канал в Discord; без ID сервера (EMS_SERVER_ID) — null. */
export function voiceUrl(channelId: string | null): string | null {
  const server = emsServerId();
  return server && channelId ? `https://discord.com/channels/${server}/${channelId}` : null;
}
