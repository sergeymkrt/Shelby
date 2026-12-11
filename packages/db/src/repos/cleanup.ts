/**
 * Ж8 «Очистка данных»: удаление накопленного группами (`CLEANUP_GROUPS`), одной транзакцией, с записью в
 * журнал действий. Только DELETE, не TRUNCATE: номера не начинаются заново, и ключи повторов в очереди
 * Discord не совпадут со старыми. Файлы в бакете и их записи (`ems_media`) остаются: копию базы можно
 * восстановить вместе с ними.
 */
import { CLEANUP_GROUPS, CLEANUP_KEYS, type CleanupKey } from "@shelby/core/site";
import { and, eq, inArray, isNotNull, ne, type SQL } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";
import type { Db } from "../client";
import {
  emsAbsenceApprovals,
  emsAbsenceEvents,
  emsAbsences,
  emsActions,
  emsBriefings,
  emsDiscordPosts,
  emsDuties,
  emsExams,
  emsFormDrafts,
  emsForms,
  emsHonor,
  emsLicenseEvents,
  emsLicenses,
  emsChannels,
  emsMemberRoles,
  emsMembers,
  emsOutbox,
  emsPremiumOverrides,
  emsPremiumWeeks,
  emsPsidChecks,
  emsPunishmentEvents,
  emsPunishmentRequests,
  emsPunishments,
  emsQualifications,
  emsRankHistory,
  emsRanks,
  emsRoleMap,
  emsRoles,
  emsStaffEvents,
  emsSubmissionEvents,
  emsSubmissionRatingEvents,
  emsSubmissionRatings,
  emsSubmissions,
  emsTruancyChecks,
  emsTruancyEvents,
  emsVacancies,
  emsWorkReports,
  emsWorkRequests,
  siteCalendarEvents,
  siteCalendarReminders,
  siteCalendarRsvps,
  siteFeedback,
  siteNotifications,
} from "../schema";
import { writeEmsAudit } from "./ems";

/** Таблицы группы целиком; первые — главные, их строки показываем числом. Заявки (формы) — отдельно. */
const TABLES: Record<CleanupKey, { main: MySqlTable[]; rest: MySqlTable[] }> = {
  reports: { main: [], rest: [] },
  applications: { main: [emsStaffEvents], rest: [] },
  punishments: { main: [emsPunishments], rest: [emsPunishmentEvents, emsPunishmentRequests] },
  absences: { main: [emsAbsences], rest: [emsAbsenceApprovals, emsAbsenceEvents] },
  work: {
    main: [emsBriefings, emsWorkRequests, emsWorkReports, emsTruancyChecks],
    rest: [emsTruancyEvents, emsDiscordPosts],
  },
  exams: { main: [emsExams], rest: [] },
  checks: { main: [emsPsidChecks], rest: [] },
  duties: { main: [emsDuties], rest: [] },
  actions: { main: [emsActions], rest: [] },
  ratings: { main: [emsPremiumWeeks, emsHonor], rest: [emsPremiumOverrides] },
  calendar: { main: [siteCalendarEvents], rest: [siteCalendarReminders, siteCalendarRsvps] },
  notifications: { main: [siteNotifications], rest: [] },
  vacancies: { main: [emsVacancies], rest: [] },
  ranks: { main: [emsRanks], rest: [emsRankHistory] },
  licenses: { main: [emsLicenses], rest: [emsLicenseEvents] },
  qualifications: { main: [emsQualifications], rest: [] },
  feedback: { main: [siteFeedback], rest: [] },
  server: {
    main: [emsMembers],
    rest: [emsMemberRoles, emsRoles, emsRoleMap, emsChannels, emsDiscordPosts, emsOutbox],
  },
};

/** Какие формы у группы: отчёты — вид `reports`, заявления — все прочие. */
const formsOf = (key: CleanupKey): SQL | null =>
  key === "reports"
    ? eq(emsForms.rightsObject, "reports")
    : key === "applications"
      ? ne(emsForms.rightsObject, "reports")
      : null;

async function formIds(db: Db, key: CleanupKey): Promise<number[]> {
  const where = formsOf(key);
  return where ? (await db.select({ id: emsForms.id }).from(emsForms).where(where)).map((f) => f.id) : [];
}

async function countGroup(db: Db, key: CleanupKey): Promise<number> {
  let n = 0;
  for (const t of TABLES[key].main) n += await db.$count(t);
  const forms = await formIds(db, key);
  if (forms.length) n += await db.$count(emsSubmissions, inArray(emsSubmissions.formId, forms));
  return n;
}

/** Сколько записей в каждой группе. */
export async function countCleanup(db: Db): Promise<Record<CleanupKey, number>> {
  const out = {} as Record<CleanupKey, number>;
  await Promise.all(CLEANUP_KEYS.map(async (k) => (out[k] = await countGroup(db, k))));
  return out;
}

async function deleteSubmissions(tx: Db, forms: number[]) {
  const ids = (
    await tx
      .select({ id: emsSubmissions.id })
      .from(emsSubmissions)
      .where(inArray(emsSubmissions.formId, forms))
      .for("update")
  ).map((s) => s.id);
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    await tx.delete(emsSubmissionRatingEvents).where(inArray(emsSubmissionRatingEvents.submissionId, part));
    await tx.delete(emsSubmissionRatings).where(inArray(emsSubmissionRatings.submissionId, part));
    await tx.delete(emsSubmissionEvents).where(inArray(emsSubmissionEvents.submissionId, part));
    await tx.delete(emsSubmissions).where(inArray(emsSubmissions.id, part));
  }
  await tx.delete(emsFormDrafts).where(inArray(emsFormDrafts.formId, forms));
}

/** Очистить группы; возвращает, сколько записей было удалено в каждой. */
export async function runCleanup(
  db: Db,
  keys: readonly CleanupKey[],
  by: string,
  now = new Date(),
): Promise<Partial<Record<CleanupKey, number>>> {
  return db.transaction(async (tx) => {
    const removed: Partial<Record<CleanupKey, number>> = {};
    for (const key of keys) {
      removed[key] = await countGroup(tx, key);
      const forms = await formIds(tx, key);
      if (forms.length) await deleteSubmissions(tx, forms);
      // Неотправленные личные сообщения об удалённых уведомлениях; отправляемые прямо сейчас не трогаем.
      if (key === "notifications")
        await tx
          .delete(emsOutbox)
          .where(and(isNotNull(emsOutbox.notificationId), inArray(emsOutbox.status, ["pending", "failed"])));
      for (const t of [...TABLES[key].rest, ...TABLES[key].main]) await tx.delete(t);
    }
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "cleanup.run",
        objectType: "cleanup",
        oldValue: removed,
        summary: `Очистка данных: ${keys.map((k) => `${CLEANUP_GROUPS[k].title.toLowerCase()} (${removed[k]})`).join(", ")}`,
      },
      now,
    );
    return removed;
  });
}
