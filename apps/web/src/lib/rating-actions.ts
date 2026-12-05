"use server";

import {
  checkHonor,
  checkPremiumOverride,
  checkPremiumPlaces,
  checkServiceWeeks,
  FORM_MEDIA_KEY,
  type FormMediaKind,
  parseActionWeek,
  sinceForWeeks,
} from "@shelby/core/site";
import {
  approvePremiumWeek,
  foreignEmsMedia,
  listHonor,
  savePremiumPlaces,
  saveHonor,
  setPremiumOverride,
  setServiceSince,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { honorCandidates, honorOpen, premiumsOf, ratingRights } from "./ratings";
import { issueMediaUpload, type UploadTicket } from "./uploads";
import { getViewer } from "./viewer";

export type RatingActionResult =
  { ok: true; message: string; lines?: string } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });
const refresh = () => {
  revalidatePath("/ems/work/ratings");
  revalidatePath("/ems/honor");
  revalidatePath("/ems/home");
};

async function leadership() {
  const viewer = await getViewer();
  if (!viewer.discordId) return null;
  return (await ratingRights(viewer)).premiums ? viewer.discordId : null;
}

/** Места по отделам на неделю. */
export async function savePlaces(weekKey: string, raw: unknown): Promise<RatingActionResult> {
  const me = await leadership();
  if (!me) return fail("Премии настраивает руководство.");
  const week = parseActionWeek(weekKey);
  if (!week) return fail("Обновите страницу.");
  const places = checkPremiumPlaces(raw);
  if (typeof places === "string") return fail(places);
  const json = JSON.stringify(places);
  const r = await savePremiumPlaces(getDb(), { weekKey: week.key, places: json, actorId: me });
  if (r === "approved") return fail("Список недели уже утверждён — сначала верните его в черновик.");
  await writeEmsAudit(getDb(), {
    actorId: me,
    action: "premiums.places",
    objectType: "premium_week",
    objectId: week.key,
    newValue: places,
    summary: `Места на премию, неделя ${week.key}`,
  });
  refresh();
  return { ok: true, message: "Места сохранены." };
}

/** Добавить или убрать человека вручную (с причиной); remove=true снимает исключение. */
export async function overridePremium(
  weekKey: string,
  raw: unknown,
  clear = false,
): Promise<RatingActionResult> {
  const me = await leadership();
  if (!me) return fail("Премии настраивает руководство.");
  const week = parseActionWeek(weekKey);
  if (!week) return fail("Обновите страницу.");
  const p = await premiumsOf(week);
  const db = getDb();
  if (clear) {
    const userId = (raw as { userId?: unknown } | null)?.userId;
    if (typeof userId !== "string" || !p.overrides.some((o) => o.userId === userId))
      return fail("Исключение не найдено.");
    const r = await setPremiumOverride(db, {
      weekKey: week.key,
      userId,
      action: null,
      reason: "",
      actorId: me,
    });
    if (r === "approved") return fail("Список недели уже утверждён.");
    refresh();
    return { ok: true, message: "Исключение снято." };
  }
  const o = checkPremiumOverride(raw, new Set(p.staff.map((s) => s.discordId)));
  if (typeof o === "string") return fail(o);
  const r = await setPremiumOverride(db, { weekKey: week.key, ...o, actorId: me });
  if (r === "approved") return fail("Список недели уже утверждён — сначала верните его в черновик.");
  const name = p.staff.find((s) => s.discordId === o.userId)?.name ?? o.userId;
  await writeEmsAudit(db, {
    actorId: me,
    action: o.action === "add" ? "premiums.add" : "premiums.remove",
    objectType: "premium_week",
    objectId: week.key,
    newValue: { userId: o.userId, reason: o.reason },
    summary: `${o.action === "add" ? "Добавлен в премию" : "Убран из премии"}: ${name} (${o.reason})`,
  });
  refresh();
  return { ok: true, message: o.action === "add" ? "Добавлен." : "Убран." };
}

/** Утвердить список (снимок строк экспорта) или вернуть в черновик. */
export async function approvePremiums(weekKey: string, approve: boolean): Promise<RatingActionResult> {
  const me = await leadership();
  if (!me) return fail("Премии утверждает руководство.");
  const week = parseActionWeek(weekKey);
  if (!week) return fail("Обновите страницу.");
  const p = await premiumsOf(week);
  if (approve && p.ties.length) return fail("Сначала решите ничьи: добавьте нужных людей вручную.");
  if (approve && !p.rows.length) return fail("Список пуст.");
  const lines = approve ? p.rows.map((r) => r.line).join("\n") : null;
  const r = await approvePremiumWeek(getDb(), {
    weekKey: week.key,
    lines,
    places: JSON.stringify(p.places),
    actorId: me,
  });
  if (r === "same") return fail(approve ? "Список уже утверждён." : "Список и так черновик.");
  await writeEmsAudit(getDb(), {
    actorId: me,
    action: approve ? "premiums.approve" : "premiums.reopen",
    objectType: "premium_week",
    objectId: week.key,
    newValue: approve ? { count: p.rows.length } : undefined,
    summary: approve
      ? `Премии недели ${week.key} утверждены: ${p.rows.length} чел.`
      : `Премии недели ${week.key} возвращены в черновик`,
  });
  refresh();
  return approve
    ? { ok: true, message: "Утверждено. Строки готовы к копированию.", lines: lines! }
    : { ok: true, message: "Возвращено в черновик." };
}

/** Задать полных недель во фракции на сегодня (дальше +1 сама) или вернуть отсчёт от входа (weeks null). */
export async function setWeeks(userId: string, weeks: unknown): Promise<RatingActionResult> {
  const me = await leadership();
  if (!me) return fail("Недели во фракции задаёт руководство.");
  if (typeof userId !== "string" || !/^\d{5,20}$/.test(userId)) return fail("Обновите страницу.");
  let since: Date | null = null;
  if (weeks !== null && weeks !== "") {
    const n = checkServiceWeeks(weeks);
    if (typeof n === "string") return fail(n);
    since = sinceForWeeks(n, new Date());
  }
  await setServiceSince(getDb(), { discordId: userId, since, actorId: me });
  await writeEmsAudit(getDb(), {
    actorId: me,
    action: "premiums.weeks",
    objectType: "service_weeks",
    objectId: userId,
    newValue: { weeks: since ? Number(weeks) : null },
    summary: since ? `Недели во фракции: ${Number(weeks)}` : "Недели во фракции — от входа на сервер",
  });
  refresh();
  return { ok: true, message: since ? "Недели заданы." : "Недели считаются от входа на сервер." };
}

/** Ссылка на загрузку фото для доски почёта. */
export async function requestHonorUpload(
  kind: FormMediaKind,
  file: { type: string; size: number },
): Promise<UploadTicket> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await ratingRights(viewer)).honor.length)
    return { ok: false, message: "Доску почёта ведёт куратор отдела." };
  if (kind !== "photo") return { ok: false, message: "Только фото." };
  return issueMediaUpload(viewer.discordId, kind, file);
}

/** Выбрать (или заменить) победителя недели отдела. */
export async function chooseHonor(weekKey: string, raw: unknown): Promise<RatingActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите на сайт.");
  const week = parseActionWeek(weekKey);
  if (!week) return fail("Обновите страницу.");
  if (!honorOpen(week)) return fail("Выбрать можно после конца недели и до конца следующей.");
  const rights = await ratingRights(viewer);
  const candidates = await honorCandidates(week);
  const draft = checkHonor(
    raw,
    (d) => new Set((candidates.get(d) ?? []).map((r) => r.userId)),
    FORM_MEDIA_KEY,
  );
  if (typeof draft === "string") return fail(draft);
  if (!rights.honor.includes(draft.department)) return fail("Победителя отдела выбирает его куратор.");
  const db = getDb();
  const existing = (await listHonor(db, { weekKey: week.key })).find(
    (h) => h.department === draft.department,
  );
  if (draft.photo && draft.photo !== existing?.photo && (await foreignEmsMedia(db, me, [draft.photo])).length)
    return fail("Фото не подходит: загрузите его заново.");
  const person = (candidates.get(draft.department) ?? []).find((r) => r.userId === draft.userId)!;
  await saveHonor(db, {
    weekKey: week.key,
    department: draft.department,
    userId: draft.userId,
    userName: person.name,
    staticId: person.staticId,
    photo: draft.photo,
    description: draft.description,
    actorId: me,
  });
  await writeEmsAudit(db, {
    actorId: me,
    action: existing ? "honor.replace" : "honor.choose",
    objectType: "honor",
    objectId: `${week.key}:${draft.department}`,
    newValue: { userId: draft.userId, description: draft.description },
    summary: `Доска почёта ${draft.department}, неделя ${week.key}: ${person.name}`,
  });
  refresh();
  return { ok: true, message: existing ? "Победитель заменён." : "Победитель выбран." };
}
