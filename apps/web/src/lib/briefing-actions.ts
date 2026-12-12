"use server";

import {
  BRIEFING_LIMITS,
  BRIEFING_RULES_SCOPE,
  briefingAnnouncement,
  briefingCancelNotice,
  briefingReportDue,
  checkBriefingDraft,
  checkBriefingFinish,
  checkBriefingRules,
  isBriefingOverrun,
  parseDepartments,
  PUNISHMENT_KIND_TITLE,
} from "@shelby/core/site";
import {
  type BriefingPost,
  cancelEmsBriefing,
  createEmsBriefing,
  decideEmsBriefing,
  type EmsBriefingRow,
  finishEmsBriefing,
  foreignEmsMedia,
  getEmsBriefing,
  saveEmsBriefingMedia,
  saveEmsNorms,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import {
  briefingApprovers,
  briefingRights,
  canManageBriefing,
  currentBriefingRules,
  departmentRoles,
  factionRole,
  parseBriefingMedia,
} from "./briefings";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { employeeOptions } from "./punishments";
import { getViewer } from "./viewer";
import { workAuthor, workPeriod } from "./work";

export type BriefingResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

function refresh(id?: number) {
  revalidatePath("/ems/briefings", "layout");
  revalidatePath("/ems/work/actions");
  if (id) revalidatePath(`/ems/briefings/${id}`);
}

const comment = (c: unknown): string | null => {
  const s = typeof c === "string" ? c.trim() : "";
  return s ? s.slice(0, BRIEFING_LIMITS.comment) : null;
};

/** Объявление в канал брифингов; канал не задан — null (брифинг всё равно идёт). */
async function announce(b: {
  startsAt: Date;
  departments: string;
  location: string;
  organizerId: string;
}): Promise<BriefingPost | null> {
  const { rules } = await currentBriefingRules();
  if (!rules.channelId) return null;
  return {
    channelId: rules.channelId,
    message: briefingAnnouncement({
      startsAt: b.startsAt,
      departments: parseDepartments(b.departments),
      roles: await departmentRoles(),
      factionRole: await factionRole(),
      location: b.location,
      organizerId: b.organizerId,
    }),
  };
}

/** Создать брифинг: объявить сразу или (средний состав HAD, несколько отделов) — на согласование. */
export async function createBriefing(raw: unknown): Promise<BriefingResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const rights = briefingRights(viewer);
  if (!rights.scope.departments.length) return fail("Брифинги вам проводить нельзя.");
  const { rules } = await currentBriefingRules();
  const draft = checkBriefingDraft(raw, rights.scope, rules);
  if (typeof draft === "string") return fail(draft);
  const author = await workAuthor(viewer);
  const organizerName = author?.authorName ?? viewer.profile?.nick ?? me;
  const departments = draft.departments.join(",");
  const row = await createEmsBriefing(getDb(), {
    organizerId: me,
    organizerName,
    departments: draft.departments,
    startsAt: draft.startsAt,
    location: draft.location,
    note: draft.note,
    withReport: draft.withReport,
    needsApproval: draft.needsApproval,
    approvers: draft.needsApproval ? await briefingApprovers() : [],
    announce: draft.needsApproval
      ? null
      : await announce({ startsAt: draft.startsAt, departments, location: draft.location, organizerId: me }),
    startsText: `${formatMsk(draft.startsAt)} МСК`,
  });
  refresh(row.id);
  return {
    ok: true,
    message: draft.needsApproval
      ? `Брифинг №${row.id} отправлен на согласование старшему составу HAD и руководству.`
      : rules.channelId
        ? `Брифинг №${row.id} объявлен в Discord.`
        : `Брифинг №${row.id} создан. Канал брифингов не задан — объявите его сами.`,
    id: row.id,
  };
}

/** Согласовать брифинг на несколько отделов: старший состав HAD и руководство. */
export async function decideBriefing(id: number, approve: boolean, raw: unknown): Promise<BriefingResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  if (!briefingRights(viewer).supervisor) return fail("Согласует старший состав HAD и руководство.");
  const db = getDb();
  const b = await getEmsBriefing(db, id);
  if (!b) return fail("Брифинг не найден.");
  if (b.organizerId === me && !viewer.access.admin) return fail("Свой брифинг не согласовывают.");
  const res = await decideEmsBriefing(db, {
    id,
    actorId: me,
    approve,
    comment: comment(raw),
    announce: approve ? await announce(b) : null,
  });
  if (res === "status") return fail("Брифинг уже рассмотрен или время начала прошло.");
  refresh(id);
  return { ok: true, message: approve ? "Брифинг согласован и объявлен." : "Брифинг не согласован." };
}

async function managed(id: number) {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return "Войдите через Discord.";
  const b = await getEmsBriefing(getDb(), id);
  if (!b) return "Брифинг не найден.";
  if (!canManageBriefing(viewer, b)) return "Это может проводящий, старший состав HAD и руководство.";
  return { viewer, me, b };
}

export async function cancelBriefing(id: number): Promise<BriefingResult> {
  const m = await managed(id);
  if (typeof m === "string") return fail(m);
  const { rules } = await currentBriefingRules();
  const notice: BriefingPost | null = rules.channelId
    ? {
        channelId: rules.channelId,
        message: briefingCancelNotice({
          startsAt: m.b.startsAt,
          departments: parseDepartments(m.b.departments),
        }),
      }
    : null;
  if ((await cancelEmsBriefing(getDb(), { id, actorId: m.me, notice })) === "status")
    return fail("Брифинг уже завершён или отменён.");
  refresh(id);
  return { ok: true, message: "Брифинг отменён." };
}

const mediaList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((k): k is string => typeof k === "string").slice(0, BRIEFING_LIMITS.photos)
    : [];

/** Проверить скриншоты: свои файлы (загруженные этим человеком) и прежние файлы брифинга. */
async function checkMedia(me: string, b: EmsBriefingRow, raw: unknown) {
  const v = (raw && typeof raw === "object" ? raw : {}) as { tablet?: unknown; formation?: unknown };
  const media = { tablet: mediaList(v.tablet), formation: mediaList(v.formation) };
  const old = parseBriefingMedia(b.media);
  const known = new Set([...old.tablet, ...old.formation]);
  const fresh = [...media.tablet, ...media.formation].filter((k) => !known.has(k));
  if ((await foreignEmsMedia(getDb(), me, fresh)).length)
    return "Часть файлов не найдена: загрузите их заново.";
  return media;
}

/** Скриншоты во время брифинга: планшет (кто в онлайне) и строй. */
export async function saveBriefingMedia(id: number, raw: unknown): Promise<BriefingResult> {
  const m = await managed(id);
  if (typeof m === "string") return fail(m);
  const media = await checkMedia(m.me, m.b, raw);
  if (typeof media === "string") return fail(media);
  if ((await saveEmsBriefingMedia(getDb(), { id, media })) === "status")
    return fail("Брифинг уже завершён или отменён.");
  refresh(id);
  return { ok: true, message: "Скриншоты сохранены." };
}

/**
 * Завершить брифинг: кто был (Static ID) и кто в онлайне. С отчётом — запросы тем, кто был (срок 30 минут).
 * Был в онлайне, из отделов брифинга, но не пришёл — проект выговора от проводящего.
 */
export async function finishBriefing(id: number, raw: unknown): Promise<BriefingResult> {
  const m = await managed(id);
  if (typeof m === "string") return fail(m);
  const { b, me } = m;
  const now = new Date();
  const finish = checkBriefingFinish(raw, b, now);
  if (typeof finish === "string") return fail(finish);
  const media = await checkMedia(me, b, (raw as { media?: unknown } | null)?.media);
  if (typeof media === "string") return fail(media);
  if (!media.tablet.length) return fail("Приложите скриншот планшета: кто в онлайне.");
  if (!media.formation.length) return fail("Приложите скриншот строя.");

  const staff = await employeeOptions();
  const byStatic = new Map(staff.filter((e) => e.staticId).map((e) => [e.staticId!, e]));
  const unknown = [...new Set([...finish.present, ...finish.online])].filter((s) => !byStatic.has(s));
  if (unknown.length)
    return fail(`Не нашли среди сотрудников EMS: ${unknown.join(", ")}. Проверьте Static ID.`);

  const departments = parseDepartments(b.departments);
  const ofBriefing = (e: (typeof staff)[number]) => e.departments.some((d) => departments.includes(d));
  // Руководство отчёт не сдаёт и взысканий не получает (№111); проводящий — тоже.
  const reporters = finish.present
    .map((s) => byStatic.get(s)!)
    .filter((e) => !e.leader && e.discordId !== b.organizerId);
  const absent = finish.absent
    .map((s) => byStatic.get(s)!)
    .filter((e) => ofBriefing(e) && !e.leader && e.discordId !== b.organizerId);

  const { rules } = await currentBriefingRules();
  const report = finish.period && {
    reporters: reporters.map((e) => ({
      id: e.discordId,
      name: e.name,
      staticId: e.staticId,
      department: e.departments[0] ?? "",
    })),
    periodFrom: finish.period.from,
    periodTo: finish.period.to,
    dueAt: briefingReportDue(finish.period.to),
    text: `${workPeriod({ periodFrom: finish.period.from, periodTo: finish.period.to })} МСК`,
  };
  const when = formatMsk(b.startsAt);
  const res = await finishEmsBriefing(
    getDb(),
    {
      id,
      actorId: me,
      present: finish.present,
      online: finish.online,
      absent: absent.map((e) => e.staticId!),
      media,
      report,
      punishments: absent.map((e) => ({
        subjectId: e.discordId,
        subjectName: e.name,
        staticId: e.staticId,
        department: e.departments.find((d) => departments.includes(d)) ?? e.departments[0] ?? "",
        track: e.track,
        kind: "strict" as const,
        articleId: null,
        articleNumber: rules.article,
        reason: `Неявка на брифинг №${id} (${when} МСК): был(а) в онлайне, но не пришёл(ла).`,
        evidence: JSON.stringify({ files: [...media.tablet, ...media.formation], links: [] }),
        authorId: b.organizerId,
        issue: null,
        batchKey: `brief-${id}`,
        kindTitle: PUNISHMENT_KIND_TITLE.strict,
      })),
      approvers: await briefingApprovers(),
    },
    now,
  );
  if (res === "status") return fail("Брифинг ещё не начался, уже завершён или отменён.");
  await writeEmsAudit(getDb(), {
    actorId: me,
    action: "briefing.finish",
    objectType: "briefing",
    objectId: String(id),
    newValue: { present: finish.present.length, absent: absent.length, overrun: isBriefingOverrun(b, now) },
    summary: `Брифинг №${id} завершён`,
  });
  refresh(id);
  revalidatePath("/ems/work/discipline", "layout");
  revalidatePath("/ems/me/work");
  const parts = [
    report ? `Запросов отчёта: ${report.reporters.length}.` : "",
    res.punishments.length ? `Проектов выговора за неявку: ${res.punishments.length}.` : "",
  ].filter(Boolean);
  return { ok: true, message: `Брифинг завершён. ${parts.join(" ")}`.trim(), id };
}

/** Статья устава за неявку и место по умолчанию (CD/DCD, техадминистратор). Канал — в /admin/discord. */
export async function saveBriefingRules(raw: unknown): Promise<BriefingResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !briefingRights(viewer).configure) return fail("Настройки брифингов меняют CD и DCD.");
  const { version, rules } = await currentBriefingRules();
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const next = checkBriefingRules({ ...v, channelId: rules.channelId });
  if (typeof next === "string") return fail(next);
  const saved = await saveEmsNorms(getDb(), {
    scope: BRIEFING_RULES_SCOPE,
    base: version,
    data: JSON.stringify(next),
    authorId: me,
  });
  if (saved === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(getDb(), {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: "briefings",
    oldValue: rules,
    newValue: next,
    summary: `Брифинги: статья ${next.article}, место «${next.location}»`.slice(0, 200),
  });
  refresh();
  return { ok: true, message: "Сохранено." };
}
