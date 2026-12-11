"use server";

import {
  checkTruancyReport,
  checkTruancyRoute,
  checkTruancyRules,
  FORM_MEDIA_KEY,
  formatTruancyTime,
  parseTruancyStart,
  parseVerdicts,
  PUNISHMENT_KIND_TITLE,
  TRUANCY_LIMITS,
  TRUANCY_RULES_SCOPE,
  truancyLink,
  truancyTimeRange,
} from "@shelby/core/site";
import {
  bookTruancyCheck,
  cancelTruancyCheck,
  decideTruancyCheck,
  deleteTruancyRoute,
  foreignEmsMedia,
  getEmsTruancyCheck,
  saveEmsNorms,
  saveTruancyRoute,
  submitTruancyReport,
  type TruancyPunishmentDraft,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { absenceProfile } from "./absences";
import { getDb } from "./db";
import { textChannels } from "./psid-checks";
import { employeeOptions } from "./punishments";
import {
  canDecideTruancy,
  currentTruancyRules,
  truancyApprovers,
  truancyCurators,
  truancyRights,
  verifyTruancy,
} from "./truancy";
import { getViewer } from "./viewer";

export type TruancyResult = { ok: boolean; message: string };

const fail = (message: string): TruancyResult => ({ ok: false, message });

function refresh(id?: number) {
  revalidatePath("/ems/truancy");
  if (id) revalidatePath(truancyLink(id));
}

async function me() {
  const viewer = await getViewer();
  const id = viewer.discordId;
  if (!id || !viewer.actor) return null;
  return { viewer, id, rights: await truancyRights(viewer) };
}

// ---------------- Бронь, отмена, отчёт ----------------

/** Забронировать маршрут: время «ЧЧ:ММ» МСК, ограничения проверяет база под блокировкой. */
export async function bookTruancy(raw: unknown): Promise<TruancyResult> {
  const m = await me();
  if (!m?.rights.book) return fail("Бронируют сотрудники HAD и руководство.");
  const r = (raw ?? {}) as { routeId?: unknown; time?: unknown };
  const routeId = Number(r.routeId);
  if (!Number.isInteger(routeId) || routeId <= 0) return fail("Выберите маршрут.");
  const now = new Date();
  const startsAt = parseTruancyStart(r.time, now);
  if (!startsAt) return fail("Укажите время начала ЧЧ:ММ.");
  const profile = await absenceProfile(m.viewer);
  const res = await bookTruancyCheck(
    getDb(),
    {
      routeId,
      startsAt,
      authorId: m.id,
      authorName: profile?.subjectName ?? m.id,
      authorStatic: profile?.staticId ?? null,
    },
    now,
  );
  if (res === "route") return fail("Такого маршрута нет. Обновите страницу.");
  if ("reason" in res)
    return fail(
      res.nextAt
        ? `${res.reason} Ближайшее доступное время: ${formatTruancyTime(res.nextAt)} МСК.`
        : res.reason,
    );
  refresh();
  return {
    ok: true,
    message: `Маршрут №${res.routeNumber} забронирован на ${truancyTimeRange(res.startsAt, new Date(res.startsAt.getTime() + TRUANCY_LIMITS.duration * 60_000))} МСК.`,
  };
}

/** Отменить свою бронь или проверку до отчёта; чужую — куратор HAD и руководство. */
export async function cancelTruancy(id: number): Promise<TruancyResult> {
  const m = await me();
  if (!m) return fail("Войдите на сайт.");
  const c = await getEmsTruancyCheck(getDb(), id);
  if (!c) return fail("Проверка не найдена.");
  if (c.authorId !== m.id && !m.rights.revoke) return fail("Отменить можно только свою проверку.");
  const res = await cancelTruancyCheck(getDb(), { id, actorId: m.id });
  if (res === "status") return fail("Проверку уже нельзя отменить: отчёт отправлен или она отменена.");
  await writeEmsAudit(getDb(), {
    actorId: m.id,
    action: "truancy.cancel",
    objectType: "truancy",
    objectId: String(id),
    summary: `Проверка на прогулы №${id} отменена`,
  });
  refresh(id);
  return { ok: true, message: "Проверка отменена." };
}

/** Отправить отчёт или исправленный после отклонения: автор проверки. */
export async function submitTruancy(id: number, raw: unknown): Promise<TruancyResult> {
  const m = await me();
  if (!m?.rights.view) return fail("Раздел открыт отделу HAD и руководству.");
  const draft = checkTruancyReport(raw, FORM_MEDIA_KEY);
  if (typeof draft === "string") return fail(draft);
  const db = getDb();
  const c = await getEmsTruancyCheck(db, id);
  if (!c || c.authorId !== m.id) return fail("Отчёт отправляет тот, кто проводит проверку.");
  const known = new Set<string>();
  if (c.evidence)
    try {
      for (const f of (JSON.parse(c.evidence) as { files?: string[] }).files ?? []) known.add(f);
    } catch {
      // старые доказательства не прочитались — проверим все файлы
    }
  const fresh = draft.evidence.files.filter((f) => !known.has(f));
  if ((await foreignEmsMedia(db, m.id, fresh)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const res = await submitTruancyReport(db, {
    id,
    actorId: m.id,
    evidence: draft.evidence,
    statics: draft.statics,
    comment: draft.comment,
    verify: (period) => verifyTruancy(draft.statics, { ...period, authorId: m.id }),
    curators: await truancyCurators(),
  });
  if (res === "early") return fail("Проверка ещё не началась.");
  if (res === "status") return fail("Отчёт уже отправлен. Обновите страницу.");
  const unknown = parseVerdicts(res.verification).filter((v) => v.outcome === "unknown");
  refresh(id);
  return {
    ok: true,
    message:
      "Отчёт отправлен на рассмотрение." +
      (unknown.length
        ? ` Не нашли по Static: ${unknown.map((v) => v.staticId).join(", ")} — куратор HAD проверит.`
        : ""),
  };
}

// ---------------- Решение ----------------

/** Одобрить или отклонить отчёт (override — сменить решение в архиве). */
export async function decideTruancy(
  id: number,
  approve: boolean,
  reason: string,
  override = false,
): Promise<TruancyResult> {
  const m = await me();
  if (!m) return fail("Войдите на сайт.");
  const db = getDb();
  const c = await getEmsTruancyCheck(db, id);
  if (!c) return fail("Проверка не найдена.");
  if (!(await canDecideTruancy(m.viewer, c, override ? "override_decision" : "approve")))
    return fail(
      override
        ? "Менять решение могут куратор HAD и руководство."
        : "Этот отчёт рассматривает другой человек: Dep Head и Head HAD — отчёты обычных сотрудников, куратор HAD — всех, руководство — все.",
    );
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!approve && !why) return fail("Напишите причину отклонения.");
  if (why.length > TRUANCY_LIMITS.reason) return fail(`Причина не длиннее ${TRUANCY_LIMITS.reason} знаков.`);

  let punishments: TruancyPunishmentDraft[] = [];
  if (approve) {
    const { rules } = await currentTruancyRules();
    const staff = new Map((await employeeOptions()).map((e) => [e.discordId, e]));
    const finished = c.finishedAt ?? c.startsAt;
    const when = `${truancyTimeRange(c.startsAt, finished)} МСК`;
    let evidence = '{"files":[],"links":[]}';
    if (c.evidence) evidence = c.evidence;
    punishments = parseVerdicts(c.verification)
      .filter((v) => v.outcome === "ok" && v.discordId && staff.has(v.discordId))
      .map((v) => {
        const e = staff.get(v.discordId!)!;
        return {
          subjectId: e.discordId,
          subjectName: e.name,
          staticId: e.staticId,
          department: e.departments[0] ?? "",
          track: e.track,
          kind: "strict" as const,
          articleId: null,
          articleNumber: rules.article,
          reason: `Прогул: проверка на прогулы №${c.id}, маршрут №${c.routeNumber}, ${when} (Discord <@${e.discordId}>). Отчёт: ${truancyLink(c.id)}`,
          evidence,
          authorId: c.authorId,
          issue: null,
          kindTitle: PUNISHMENT_KIND_TITLE.strict,
        };
      });
  }
  const res = await decideTruancyCheck(db, {
    id,
    actorId: m.id,
    approve,
    reason: why,
    override,
    punishments,
    approvers: await truancyApprovers(),
  });
  if (res === "status") return fail("Решение уже принято. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: m.id,
    action: override ? "truancy.override" : approve ? "truancy.approve" : "truancy.reject",
    objectType: "truancy",
    objectId: String(id),
    newValue: { approve, reason: why, punishments: res.created },
    summary: `Проверка на прогулы №${id}: ${approve ? "одобрено" : "отклонено"}${override ? " (смена решения)" : ""}`,
  });
  refresh(id);
  revalidatePath("/ems/work/discipline", "layout");
  return {
    ok: true,
    message: approve
      ? res.created.length
        ? `Одобрено. Проектов выговора: ${res.created.length} — они ждут одобрения во взысканиях.`
        : "Одобрено. Новых проектов выговора нет."
      : "Отклонено. Автору ушла причина в личные сообщения.",
  };
}

/** Сменить решение в архиве: куратор HAD и руководство. */
export async function overrideTruancy(id: number, approve: boolean, reason: string): Promise<TruancyResult> {
  return decideTruancy(id, approve, reason, true);
}

// ---------------- Маршруты и настройки ----------------

async function configurer() {
  const m = await me();
  return m?.rights.configure ? m : null;
}

/** Добавить (id null) или изменить маршрут: куратор HAD и руководство. */
export async function saveTruancyRouteAction(id: number | null, raw: unknown): Promise<TruancyResult> {
  const m = await configurer();
  if (!m) return fail("Маршруты правят куратор HAD и руководство.");
  const draft = checkTruancyRoute(raw);
  if (typeof draft === "string") return fail(draft);
  const res = await saveTruancyRoute(getDb(), { id: id ?? undefined, draft, actorId: m.id });
  if (res === "missing") return fail("Маршрут уже удалён. Обновите страницу.");
  if (res === "duplicate") return fail(`Маршрут №${draft.number} уже есть.`);
  if (res === "limit") return fail(`Не больше ${TRUANCY_LIMITS.routes} маршрутов.`);
  await writeEmsAudit(getDb(), {
    actorId: m.id,
    action: id ? "truancy.route.update" : "truancy.route.create",
    objectType: "truancy_route",
    objectId: String(res.id),
    newValue: draft,
    summary: `Маршрут проверки на прогулы №${draft.number}`,
  });
  refresh();
  return { ok: true, message: id ? "Маршрут изменён." : "Маршрут добавлен." };
}

export async function deleteTruancyRouteAction(id: number): Promise<TruancyResult> {
  const m = await configurer();
  if (!m) return fail("Маршруты правят куратор HAD и руководство.");
  const res = await deleteTruancyRoute(getDb(), { id });
  if (res === "missing") return fail("Маршрут уже удалён.");
  await writeEmsAudit(getDb(), {
    actorId: m.id,
    action: "truancy.route.delete",
    objectType: "truancy_route",
    objectId: String(id),
    summary: `Маршрут проверки на прогулы №${res.number} удалён`,
  });
  refresh();
  return { ok: true, message: "Маршрут удалён. Проверки по нему остались в архиве." };
}

/** Канал «Проверка на прогулы», статья устава за прогул, пояснение. */
export async function saveTruancyRules(base: number, raw: unknown): Promise<TruancyResult> {
  const m = await configurer();
  if (!m) return fail("Настройки правят куратор HAD и руководство.");
  if (!Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkTruancyRules(raw);
  if (typeof rules === "string") return fail(rules);
  const kept = rules.channelId === (await currentTruancyRules()).rules.channelId;
  if (rules.channelId && !kept && !(await textChannels()).some((ch) => ch.channelId === rules.channelId))
    return fail("Выберите канал из списка.");
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: TRUANCY_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: m.id,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: m.id,
    action: "norms.save",
    objectType: "norms",
    objectId: "truancy",
    newValue: rules,
    summary: `Проверка на прогулы: настройки, версия ${version}`,
  });
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.` };
}
