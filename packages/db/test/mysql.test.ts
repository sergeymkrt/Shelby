/**
 * Репозитории на настоящем MySQL. Запускаются, только если задан TEST_DATABASE_URL (например,
 * mysql://root:shelby@localhost:3306/shelby из docker-compose.yml). Схему создают миграции Drizzle
 * (на пустой базе — целиком, на копии базы старого бота — baseline).
 * Перед каждым тестом все таблицы, кроме служебных, очищаются: не запускать на боевой базе.
 */
import {
  ContractsCtx,
  invalidateCache,
  payout,
  submitReport,
  approve,
  type ContractsNotifier,
} from "@shelby/core";
import { CLEANUP_KEYS, DEFAULT_PUNISHMENT_RULES, type EmsGrant } from "@shelby/core/site";
import { sql } from "drizzle-orm";
import type { RowDataPacket } from "mysql2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addAutomodStrike,
  applyMigrations,
  resetAutomodStrikes,
  resetUserAutomodStrikes,
  countCleanup,
  runCleanup,
  emsForms,
  emsFormDrafts,
  emsSubmissions,
  cancelCalendarEvent,
  createCalendarEvent,
  decideCalendarEvent,
  listCalendarEvents,
  listPendingCalendarEvents,
  myCalendarReminders,
  myCalendarRsvps,
  remindCalendarEvents,
  setCalendarReminders,
  setCalendarRsvp,
  updateCalendarEvent,
  claimOutbox,
  completeRoleChange,
  getEmsChannelWebhook,
  listPendingRoleChanges,
  saveEmsChannel,
  settleRoleChanges,
  countUnreadNotifications,
  enqueueOutbox,
  deleteEmsDocTemplate,
  enqueueRoleChange,
  getEmsDocTemplate,
  listEmsDocTemplates,
  saveEmsDocTemplate,
  lastRoleChange,
  getPageContent,
  listNotifications,
  listOutbox,
  markOutboxFailed,
  markOutboxSent,
  notify,
  outboxStats,
  readAllNotifications,
  listUnreadLinks,
  readNotification,
  readNotificationsByLink,
  settleNotifications,
  retryOutbox,
  savePageContent,
  setNotificationPref,
  getNotificationPrefs,
  receivedNotificationGroups,
  warnDepartmentConflicts,
  changeEmsSubmission,
  listEmsReports,
  getEmsNorms,
  getEmsNormsVersion,
  listEmsNormsVersions,
  listEmsActions,
  createEmsPunishment,
  decideEmsPunishment,
  getEmsPunishment,
  resubmitEmsPunishment,
  cancelEmsPunishment,
  createEmsPunishmentRequest,
  decideEmsPunishmentRequest,
  flagOverduePunishments,
  answerEmsWorkRequest,
  cancelEmsWorkRequest,
  cancelEmsBriefing,
  createEmsBriefing,
  decideEmsBriefing,
  finishEmsBriefing,
  flagOverrunBriefings,
  listBriefingPunishments,
  listBriefingRequests,
  listEmsBriefings,
  saveEmsBriefingMedia,
  createEmsWorkRequest,
  decideEmsWorkReport,
  flagOverdueWorkRequests,
  listEmsWorkReports,
  listEmsWorkRequests,
  cancelEmsExam,
  createEmsExam,
  examDashboard,
  listEmsExams,
  remindEmsExams,
  remindEmsPsidChecks,
  startEmsDuty,
  getEmsDuty,
  endEmsDuty,
  fixEmsDuty,
  closeStaleEmsDuties,
  emsDutyMinutes,
  listOpenEmsDuties,
  grantEmsQualification,
  revokeEmsQualification,
  listEmsQualifications,
  listStaffSubmissions,
  listUnexecutedStaff,
  listInternTransfers,
  recordInternTransfer,
  recordStaffEvent,
  createEmsVacancy,
  closeEmsVacancy,
  listEmsVacancies,
  saveEmsPsidSlot,
  deleteEmsPsidSlot,
  recordEmsPsidCheck,
  listEmsPsidSlots,
  listPsidOccurrences,
  listPendingPsidChecks,
  resultEmsExam,
  scheduleEmsExam,
  takeEmsExam,
  takeEmsWorkReport,
  workDashboard,
  absenceDashboard,
  adminChangeEmsAbsence,
  cancelEmsAbsence,
  revokeEmsAbsence,
  createEmsAbsence,
  decideEmsAbsence,
  decideEmsExtension,
  endEmsAbsence,
  extendEmsAbsence,
  listEmsAbsenceApprovals,
  listEmsAbsenceEvents,
  listEmsAbsences,
  listEmsPunishmentEvents,
  listEmsPunishments,
  punishmentDashboard,
  saveEmsNorms,
  listEmsRatingEvents,
  getEmsSubmissionRatings,
  rateEmsSubmissionItem,
  getEmsSubmissionRatingCounts,
  addCheatsheetItem,
  cloneEmsForm,
  createPublishedEmsForm,
  findPromotionForm,
  getEmsRank,
  createEmsKbArticle,
  updateEmsKbArticle,
  deleteEmsKbArticle,
  getEmsKbArticle,
  listEmsKbArticles,
  listEmsKbTitles,
  publishChangelog,
  renameEmsKbCategories,
  setChangelogChannel,
  getUserPref,
  setUserPref,
  countMyEmsSubmissions,
  issueEmsLicense,
  renewEmsLicense,
  revokeEmsLicense,
  getEmsLicense,
  listEmsLicenseEvents,
  listMyEmsLicenses,
  createEmsDoc,
  addEmsDocVersion,
  publishEmsDoc,
  deleteEmsDoc,
  getEmsDoc,
  listPublishedEmsDocs,
  listMyEmsDocDrafts,
  listEmsDocVersions,
  updateEmsDocMeta,
  getEmsRanks,
  listEmsRankHistory,
  setEmsRank,
  createCharterArticle,
  createCharterChapter,
  createCheatsheet,
  createPriceCategory,
  deleteCharterArticle,
  deleteCharterChapter,
  deleteCheatsheet,
  deletePrice,
  deletePriceCategory,
  getCharterArticleVersion,
  importCharter,
  listCharter,
  listCheatsheets,
  listFeaturedPrices,
  markCheatsheetItemSeen,
  reorderCheatsheetItems,
  saveCheatsheetNote,
  savePrice,
  updateCharterArticle,
  countEmsFormSubmissions,
  createEmsForm,
  deleteEmsForm,
  createEmsSubmission,
  countAbsentNow,
  lastEmsServerSync,
  countOpenReportsByDepartment,
  countPunishmentsByDepartment,
  listOverduePunishments,
  listPendingHighStaffAbsences,
  listStaleReportTakes,
  getPremiumWeek,
  latestHonor,
  listApprovedWeeklies,
  listHonor,
  listHonorWeeks,
  listPremiumOverrides,
  approvePremiumWeek,
  saveHonor,
  savePremiumPlaces,
  serviceSinceOf,
  setPremiumOverride,
  setServiceSince,
  foreignEmsMedia,
  getEmsFillDraft,
  getEmsForm,
  getEmsFormVersion,
  listEmsChannels,
  listEmsSubmissionEvents,
  listMyEmsSubmissions,
  listPublishedEmsForms,
  publishEmsForm,
  registerEmsMedia,
  saveEmsFillDraft,
  saveEmsFormDraft,
  syncEmsChannels,
  getEmsSubmission,
  countEmsMembers,
  addEmsGrant,
  addEmsRoleMapping,
  auditEmsRoleChanges,
  deleteEmsSetting,
  listEmsAudit,
  listEmsGrants,
  listEmsRoleMap,
  removeEmsGrant,
  removeEmsRoleMapping,
  type EmsMemberSnapshot,
  getEmsMember,
  getEmsSetting,
  listEmsNickIssues,
  listEmsRoles,
  markEmsMemberLeft,
  markEmsRoleDeleted,
  setEmsSetting,
  syncEmsMembers,
  syncEmsRoles,
  upsertEmsMember,
  upsertEmsRole,
  SERVICE_TABLES,
  activeBookings,
  activeWarningCount,
  addVehicle,
  bookingsToRemind,
  bookVehicle,
  expiredBookings,
  extendBooking,
  getBooking,
  getVehicle,
  listVehicles,
  markBookingReminded,
  releaseBooking,
  setVehicleRoles,
  setVehicleStatus,
  vehicleHistory,
  addBpTicket,
  addChangeRequest,
  addGame,
  addGameEvent,
  addGameEventNotices,
  addNickException,
  addRrItem,
  addRrPanel,
  addSuggestion,
  addTask,
  addTempVoice,
  addWarning,
  cancelOpenApplications,
  changePoints,
  closeBpTicket,
  createContractsStore,
  createDatabase,
  createOrUpdateDraft,
  deleteBpTicketsBefore,
  expireWarnings,
  findBlacklist,
  addBlacklist,
  finishGameEvent,
  gameNoticeIds,
  getGameByName,
  getGameEvent,
  getNickException,
  getOpenApplication,
  getSetting,
  getTempVoice,
  getUser,
  lastRejectedAt,
  listGameParticipants,
  listRrItems,
  pendingChangeRequest,
  recruiterDecisions,
  reviewChangeRequest,
  saveUserProfile,
  setApplicationRejected,
  setGameEventStatus,
  enqueueFamilyBotJob,
  recentGameJobs,
  famqMemberSummary,
  famqMemberPayouts,
  famqContractRating,
  famqGameEvents,
  famqGameEventsBetween,
  setSetting,
  suggestionVoteCounts,
  takeTask,
  taskStats,
  toggleGameParticipant,
  voteSuggestion,
  type Database,
  type FamilyMemberSnapshot,
  finishFamilyBotJob,
  getFamilyMember,
  listFamilyRoles,
  markFamilyMemberLeft,
  pendingFamilyBotJobs,
  saveFamilySettings,
  syncFamilyMembers,
  syncFamilyRoles,
  upsertFamilyMember,
  contractStats,
  countBelow,
  enqueuePanelJob,
  homeStats,
  listFamilyPanels,
  memberPoints,
  PointsConflict,
  pointsStats,
  recentPanelJobs,
  replaceFamilyPanels,
  warningStats,
  accrueScoin,
  adminScoin,
  changeScoin,
  ensureScoinAccount,
  getGame,
  listGameEventsWithCounts,
  listScoinAccounts,
  listScoinHistory,
  ScoinShortage,
  scoinGameStats,
  setGameEventStart,
  claimReminder,
  createReminder,
  deleteReminder,
  dueReminders,
  finishReminder,
  getReminder,
  setReminderEnabled,
} from "../src";

const url = process.env.TEST_DATABASE_URL;
const BIG = "1488650733023789227";
const BIG2 = "798548965258952765";

describe.skipIf(!url)("репозитории на MySQL", () => {
  let database: Database;
  const db = () => database.db;
  const raw = async (query: string) => (await database.pool.query<RowDataPacket[]>(query))[0];

  beforeAll(async () => {
    database = createDatabase(url!);
    await database.waitReady({ attempts: 3 });
    await applyMigrations(database, { log: { info: () => {} } });
  });
  afterAll(async () => {
    await database?.close();
  });
  beforeEach(async () => {
    invalidateCache();
    const tables = await raw(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name NOT IN (${SERVICE_TABLES.map((t) => `'${t}'`).join(", ")})`,
    );
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const t of tables) await database.pool.query(`TRUNCATE TABLE \`${t.name as string}\``);
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 1");
  });

  it("настройки: JSON как у Python (ensure_ascii=False), 19-значные ID без потери точности", async () => {
    await setSetting(db(), "family_role_id", BigInt(BIG), BIG2);
    await setSetting(db(), "management_role_ids", [BigInt(BIG), 5n]);
    await setSetting(db(), "contracts", { report_channel_id: BIG, top_size: 7, panel_title: "Ёж «x»" });
    const rows = await raw("SELECT `key`, value FROM settings ORDER BY `key`");
    expect(rows.map((r) => [r.key, r.value])).toEqual([
      ["contracts", '{"report_channel_id": 1488650733023789227, "top_size": 7, "panel_title": "Ёж «x»"}'],
      ["family_role_id", "1488650733023789227"],
      ["management_role_ids", "[1488650733023789227, 5]"],
    ]);
    expect(await getSetting(db(), "family_role_id")).toBe(BIG);
    expect(await getSetting(db(), "management_role_ids")).toEqual([BIG, 5]);
  });

  it("дело, баллы с блокировкой строки, выговоры и их срок", async () => {
    await saveUserProfile(db(), BIG, {
      username: "atario",
      status: "active",
      inGameNick: "Atario Shelby",
      points: 100,
    });
    await saveUserProfile(db(), BIG, { realName: "Трофим" }); // null-поля при обновлении не трогаются
    const user = (await getUser(db(), BIG))!;
    expect(user).toMatchObject({ discordId: BIG, username: "atario", realName: "Трофим", points: 100 });
    // Параллельные изменения баллов не теряются (SELECT ... FOR UPDATE).
    await Promise.all(
      Array.from({ length: 10 }, () => changePoints(db(), BIG, BIG2, { delta: 5, reason: "x" })),
    );
    expect((await getUser(db(), BIG))!.points).toBe(150);
    const id = await addWarning(db(), {
      userId: BIG,
      authorId: BIG2,
      reason: "r",
      expiresAt: "2026-01-01T00:00:00+03:00",
    });
    expect(await activeWarningCount(db(), BIG)).toBe(1);
    expect((await expireWarnings(db(), "2026-12-02T00:00:00+03:00")).map((w) => w.id)).toEqual([id]);
    expect(await activeWarningCount(db(), BIG)).toBe(0);
  });

  it("upsert: исключение ника, роль в панели ролей, временный канал", async () => {
    await addNickException(db(), BIG, "Nick 1");
    await addNickException(db(), BIG, "Nick 2", "r");
    expect(await getNickException(db(), BIG)).toMatchObject({ allowedNick: "Nick 2", reason: "r" });
    const panel = await addRrPanel(db(), "Игры", null, "BUTTONS", BIG2);
    await addRrItem(db(), panel, BIG, "🎮", "Игрок");
    await addRrItem(db(), panel, BIG, "❤️", "Сердце");
    expect((await listRrItems(db(), panel)).map((i) => [i.roleId, i.emoji, i.label, i.position])).toEqual([
      [BIG, "❤️", "Сердце", 0],
    ]);
    await addTempVoice(db(), BIG, BIG2);
    await addTempVoice(db(), BIG, "5");
    expect((await getTempVoice(db(), BIG))!.ownerId).toBe("5");
  });

  it("ЧС, предложения с анонимным голосованием", async () => {
    await addBlacklist(db(), {
      static: "132056",
      discordId: null,
      reason: "r",
      evidence: null,
      addedBy: BIG2,
    });
    expect(await findBlacklist(db(), { discordId: BIG, static: "132056" })).toHaveLength(1);
    const sid = await addSuggestion(db(), BIG, "Идея", "Текст");
    expect(await voteSuggestion(db(), sid, "1", 1)).toBe(1);
    expect(await voteSuggestion(db(), sid, "2", -1)).toBe(-1);
    expect(await voteSuggestion(db(), sid, "1", 1)).toBe(0); // повторный голос снимает
    expect(await suggestionVoteCounts(db(), sid)).toEqual([0, 1]);
  });

  it("игры: регистр названия, запись, notice_ids, двойной старт", async () => {
    const gameId = await addGame(db(), "Mafia", null);
    const game = (await getGameByName(db(), "mafia"))!;
    expect(game.id).toBe(gameId);
    const eid = await addGameEvent(db(), {
      game,
      authorId: BIG,
      channelId: "2",
      startsAt: "2026-11-16T17:00:00+03:00",
      extra: null,
    });
    expect(await toggleGameParticipant(db(), eid, BIG)).toBe(true);
    expect(await toggleGameParticipant(db(), eid, "11")).toBe(true);
    expect(await toggleGameParticipant(db(), eid, BIG)).toBe(false);
    expect(await listGameParticipants(db(), eid)).toEqual(["11"]);
    expect(await setGameEventStatus(db(), eid, "STARTED")).toBe(true);
    expect(await setGameEventStatus(db(), eid, "STARTED")).toBe(false);
    await addGameEventNotices(db(), eid, [BIG]);
    await addGameEventNotices(db(), eid, ["222", "333"]);
    const event = (await getGameEvent(db(), eid))!;
    expect(event.noticeIds).toBe("[1488650733023789227, 222, 333]");
    expect(gameNoticeIds(event.noticeIds)).toEqual([BIG, "222", "333"]);
    expect(await finishGameEvent(db(), eid)).toBe(true);
  });

  it("задачи: взять может только один, статистика", async () => {
    const id = await addTask(db(), {
      title: "t",
      description: null,
      priority: 1,
      authorId: BIG2,
      assigneeRoleIds: [BIG, "5"],
      assigneeUserId: null,
    });
    const results = await Promise.all([
      takeTask(db(), id, "100"),
      takeTask(db(), id, "200"),
      takeTask(db(), id, "300"),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const [row] = await raw(`SELECT assignee_role_id, assignee_role_ids FROM tasks WHERE id = ${id}`);
    expect([String(row!.assignee_role_id), row!.assignee_role_ids]).toEqual([
      BIG,
      "[1488650733023789227, 5]",
    ]);
    const stats = await taskStats(db(), "2000-01-01");
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({ taken: 1, completed: 0, inProgress: 1 });
  });

  it("заявки: черновик, отказ и КД, закрытие ушедшего, смена ника, помощь с БП", async () => {
    await createOrUpdateDraft(db(), {
      discordId: BIG,
      username: "a",
      globalName: "a",
      age: 20,
      faction: "EMS",
      realName: "И",
      birthday: null,
    });
    const draft = await createOrUpdateDraft(db(), {
      discordId: BIG,
      username: "a",
      globalName: "a",
      age: 21,
      faction: "LSPD",
      realName: "И",
      birthday: "--03-05",
    });
    expect(draft).toMatchObject({ status: "draft", age: 21, faction: "LSPD", birthday: "--03-05" });
    expect((await getOpenApplication(db(), BIG))!.id).toBe(draft.id);
    await setApplicationRejected(db(), draft.id, BIG2, "мало лет");
    expect(await lastRejectedAt(db(), BIG)).toMatch(/^\d{4}-\d{2}-\d{2}T.*\+03:00$/);
    expect((await recruiterDecisions(db(), { staffId: BIG2 })).map((r) => r.rejectReason)).toEqual([
      "мало лет",
    ]);
    const other = await createOrUpdateDraft(db(), {
      discordId: "7",
      username: "b",
      globalName: "b",
      age: null,
      faction: "EMS",
      realName: "Б",
      birthday: null,
    });
    expect((await cancelOpenApplications(db(), "7")).map((a) => a.id)).toEqual([other.id]);

    const rid = await addChangeRequest(db(), {
      userId: BIG,
      kind: "nick",
      oldValue: null,
      newValue: "N",
      reason: null,
    });
    expect((await pendingChangeRequest(db(), BIG, "nick"))!.id).toBe(rid);
    expect(await reviewChangeRequest(db(), rid, "APPROVED", BIG2, null)).toBe(true);
    expect(await reviewChangeRequest(db(), rid, "REJECTED", BIG2, null)).toBe(false);

    const tid = await addBpTicket(db(), { authorId: BIG, title: "t", description: null });
    expect(await closeBpTicket(db(), tid, BIG)).toBe(true);
    expect(await closeBpTicket(db(), tid, BIG)).toBe(false);
    expect(await deleteBpTicketsBefore(db(), "2999-01-01")).toBe(1);
  });

  it("контракты: подача, одобрение с баллами, выплата в транзакции, уникальность", async () => {
    const store = createContractsStore(db());
    const logs: string[] = [];
    const notifier: ContractsNotifier = {
      postReport: async (r) => [r.channelId!, "555", null, null],
      markReviewed: async () => undefined,
      closeReports: async () => undefined,
      dm: async () => undefined,
      postPanel: async () => "1",
      editPanel: async () => true,
    };
    const ctx = new ContractsCtx(store, { log: async (_c, action) => void logs.push(action) }, notifier);
    await setSetting(db(), "contracts", { report_channel_id: BIG });
    await setSetting(db(), "punishments", { contract_points: 5 });
    await saveUserProfile(db(), "100", { status: "active", points: 10 });
    const categoryId = await store.addCategory({
      name: "Рыбалка",
      position: 0,
      isActive: 1,
      emoji: null,
      reportChannelId: null,
    });
    await expect(
      store.addCategory({ name: "Рыбалка", position: 0, isActive: 1, emoji: null, reportChannelId: null }),
    ).rejects.toThrow();
    const optionId = await store.addOption({
      categoryId,
      name: "Карп",
      price: 1000,
      pricing: "PER_UNIT",
      unit: "кг",
      allowFractional: 1,
      position: 0,
      isActive: 1,
    });
    const [added] = await store.syncRoles(0, ["10"], BIG2);
    expect(added).toEqual(["10"]);
    const member = { id: "100", roleIds: new Set<string>() };
    const reviewer = { id: "200", roleIds: new Set(["10"]) };
    const report = await submitReport(ctx, member, optionId, {
      staticRaw: "111",
      quantityRaw: "2,5",
      linkRaw: "https://x/y.png",
    });
    expect(report).toMatchObject({ quantity: 2.5, totalAmount: 2500, channelId: BIG, messageId: "555" });
    await approve(ctx, reviewer, report.id);
    expect((await getUser(db(), "100"))!.points).toBe(15);
    const result = (await payout(ctx, reviewer, new Date("2026-12-02T10:05:00+03:00")))!;
    expect(result.file.content).toBe("staticId;amount;comment\n111;2500;Рыбалка\n");
    expect(await payout(ctx, reviewer)).toBeNull(); // всё уже выплачено
    const [paid] = await raw(`SELECT paid, payout_id FROM contract_reports WHERE id = ${report.id}`);
    expect([paid!.paid, paid!.payout_id]).toEqual([1, result.payout.id]);
    const [count] = await raw("SELECT COUNT(*) AS n FROM contract_payouts");
    expect(Number(count!.n)).toBe(1);
    expect(await store.countData("all", null)).toEqual({
      reports: 1,
      categories: 1,
      options: 1,
      payouts: 1,
      panels: 0,
    });
  });

  it("транспорт: бронь, одновременная бронь, лимит, ремонт и удаление, истечение и напоминание", async () => {
    const at = (minutes: number) =>
      new Date(Date.UTC(2026, 11, 3, 15, minutes)).toISOString().slice(0, 19) + "+03:00";
    const car = await addVehicle(db(), { name: "Buffalo", kind: "Авто", plate: "FAM1" });
    const [bid, error] = await bookVehicle(db(), car, BIG, { endsAt: at(60), limit: 1, at: at(0) });
    expect(error).toBeNull();
    expect((await getVehicle(db(), car))!.bookingId).toBe(bid);
    expect(await bookVehicle(db(), car, BIG2, { endsAt: at(60), limit: 1 })).toEqual([null, "busy"]);
    expect((await activeBookings(db())).map((b) => [b.userId, b.vehicleName])).toEqual([[BIG, "Buffalo"]]);
    expect(await releaseBooking(db(), bid!, { by: BIG, reason: "self" })).toBe(true);
    expect(await releaseBooking(db(), bid!, { by: BIG, reason: "self" })).toBe(false);
    expect((await getVehicle(db(), car))!.bookingId).toBeNull();
    expect((await getBooking(db(), bid!))!.releaseReason).toBe("self");

    // Одновременно: проходит одна бронь, проигравшие ничего не записывают.
    const sultan = await addVehicle(db(), { name: "Sultan" });
    const race = await Promise.all(
      ["1", "2", "3", "4"].map((uid) => bookVehicle(db(), sultan, uid, { endsAt: at(60), limit: 1 })),
    );
    expect(race.filter(([id]) => id !== null)).toHaveLength(1);
    expect(race.filter(([, e]) => e === "busy")).toHaveLength(3);
    expect(await vehicleHistory(db(), sultan, 10)).toHaveLength(1);

    // Лимит: 0 — без лимита.
    const [a, b, c] = [
      await addVehicle(db(), { name: "A" }),
      await addVehicle(db(), { name: "B" }),
      await addVehicle(db(), { name: "C" }),
    ];
    expect((await bookVehicle(db(), a, "9", { endsAt: at(3), limit: 2 }))[1]).toBeNull();
    expect((await bookVehicle(db(), b, "9", { endsAt: at(60), limit: 2 }))[1]).toBeNull();
    expect(await bookVehicle(db(), c, "9", { endsAt: at(60), limit: 2 })).toEqual([null, "limit"]);
    expect((await bookVehicle(db(), c, "9", { endsAt: at(60), limit: 0 }))[1]).toBeNull();

    // Ремонт только свободной машины, на ремонте не берётся, удалённая пропадает из каталога.
    const heli = await addVehicle(db(), { name: "Maverick", kind: "Вертолёт" });
    const [hb] = await bookVehicle(db(), heli, "7", { endsAt: at(60), limit: 0 });
    expect(await setVehicleStatus(db(), heli, "REPAIR")).toBe(false);
    await releaseBooking(db(), hb!, { by: "8", reason: "staff" });
    expect(await setVehicleStatus(db(), heli, "REPAIR")).toBe(true);
    expect(await bookVehicle(db(), heli, "7", { endsAt: at(60), limit: 0 })).toEqual([null, "busy"]);
    await setVehicleStatus(db(), heli, "DELETED");
    expect((await listVehicles(db())).map((v) => v.name)).not.toContain("Maverick");
    expect(await vehicleHistory(db(), heli)).toHaveLength(1);

    // Роли машины — JSON-массив как у Python.
    await setVehicleRoles(db(), car, [BIG, "500"]);
    const [roles] = await raw(`SELECT role_ids FROM vehicles WHERE id = ${car}`);
    expect(roles!.role_ids).toBe("[500, 1488650733023789227]");

    // Истечение и напоминание: короткая бронь A заканчивается в at(3).
    const short = (await activeBookings(db(), "9")).find((x) => x.vehicleId === a)!;
    expect((await bookingsToRemind(db(), at(5))).map((x) => x.id)).toEqual([short.id]);
    expect(await markBookingReminded(db(), short.id)).toBe(true);
    expect(await markBookingReminded(db(), short.id)).toBe(false);
    expect((await expiredBookings(db(), at(3))).map((x) => x.id)).toEqual([short.id]);
    expect(await expiredBookings(db(), at(2))).toEqual([]);
    expect(await extendBooking(db(), short.id, at(33))).toBe(true);
    expect((await getBooking(db(), short.id))!.reminded).toBe(0);
  });

  it("служебное: простой запрос и версия сервера", async () => {
    expect(await database.ping()).toBeGreaterThanOrEqual(0);
    expect(await database.serverLabel()).toMatch(/^MySQL 8\.4/);
    const [row] = await database.db.execute(sql`select 1 as x`);
    expect(Number((row as unknown as { x: unknown }[])[0]!.x)).toBe(1);
  });
});

// Кэш сервера EMS и настройки EMS. В том же файле, что и остальные: тесты на одной базе идут по очереди.
describe.skipIf(!url)("EMS на MySQL", () => {
  let database: Database;
  const db = () => database.db;
  const T0 = new Date("2026-12-04T10:00:00.000Z");
  const T1 = new Date("2026-12-04T11:00:00.000Z");
  const member = (over: Partial<EmsMemberSnapshot> = {}): EmsMemberSnapshot => ({
    discordId: BIG,
    username: "tommy",
    globalName: "Tommy",
    serverNick: "PM | Томас Шелби | 104233",
    avatarUrl: null,
    joinedAt: T0,
    roleIds: ["111", "222"],
    ...over,
  });

  beforeAll(async () => {
    database = createDatabase(url!);
    await database.waitReady({ attempts: 3 });
    await applyMigrations(database, { log: { info: () => {} } });
  });
  afterAll(async () => {
    await database?.close();
  });
  beforeEach(async () => {
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const t of [
      "ems_member_roles",
      "ems_members",
      "ems_roles",
      "ems_settings",
      "ems_role_map",
      "ems_grants",
      "ems_audit_log",
      "site_content",
      "site_notifications",
      "site_notification_prefs",
      "ems_outbox",
      "ems_channels",
      "ems_forms",
      "ems_form_versions",
      "ems_form_drafts",
      "ems_submissions",
      "ems_submission_events",
      "ems_submission_ratings",
      "ems_submission_rating_events",
      "ems_norms",
      "ems_actions",
      "ems_punishments",
      "ems_punishment_events",
      "ems_punishment_requests",
      "ems_absences",
      "ems_absence_approvals",
      "ems_absence_events",
      "ems_briefings",
      "ems_work_requests",
      "ems_work_reports",
      "ems_exams",
      "ems_psid_slots",
      "ems_psid_checks",
      "ems_duties",
      "ems_qualifications",
      "ems_staff_events",
      "ems_doc_templates",
      "ems_vacancies",
      "ems_media",
      "ems_charter_chapters",
      "ems_charter_articles",
      "ems_charter_article_versions",
      "ems_cheatsheets",
      "ems_cheatsheet_items",
      "ems_price_categories",
      "ems_prices",
      "ems_ranks",
      "ems_rank_history",
      "ems_licenses",
      "ems_license_events",
      "ems_docs",
      "ems_doc_versions",
      "ems_kb_articles",
      "ems_kb_sections",
      "ems_kb_related",
      "site_user_prefs",
      "site_calendar_events",
      "site_calendar_rsvps",
      "site_calendar_reminders",
      "ems_premium_weeks",
      "ems_premium_overrides",
      "ems_service_since",
      "ems_honor",
    ]) {
      await database.pool.query(`TRUNCATE TABLE \`${t}\``);
    }
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 1");
  });

  it("участник: ник разобран, роли записаны, время в UTC", async () => {
    await upsertEmsMember(db(), member(), T1);
    const m = await getEmsMember(db(), BIG);
    expect(m).toMatchObject({
      discordId: BIG,
      nickPrefix: "PM",
      firstName: "Томас",
      lastName: "Шелби",
      staticId: "104233",
      nickIssues: "",
      leftAt: null,
    });
    expect(m!.roleIds.sort()).toEqual(["111", "222"]);
    expect(m!.joinedAt?.toISOString()).toBe(T0.toISOString());
    expect(m!.updatedAt.toISOString()).toBe(T1.toISOString());
  });

  it("смена ника и ролей заменяет их целиком; уход снимает роли", async () => {
    await upsertEmsMember(db(), member(), T0);
    await upsertEmsMember(db(), member({ serverNick: "tommy", roleIds: ["333"] }), T1);
    let m = await getEmsMember(db(), BIG);
    expect(m).toMatchObject({ firstName: "tommy", nickIssues: "no-prefix,no-static,no-surname" });
    expect(m!.roleIds).toEqual(["333"]);
    expect(await listEmsNickIssues(db())).toHaveLength(1);

    await markEmsMemberLeft(db(), BIG, T1);
    m = await getEmsMember(db(), BIG);
    expect(m!.leftAt?.toISOString()).toBe(T1.toISOString());
    expect(m!.roleIds).toEqual([]);
    expect(await listEmsNickIssues(db())).toHaveLength(0);

    // Вернулся — снова на сервере.
    await upsertEmsMember(db(), member(), T1);
    expect((await getEmsMember(db(), BIG))!.leftAt).toBeNull();
  });

  it("уход снимает личные точечные разрешения, запреты и чужие права остаются", async () => {
    const allow = (subjectId: string): EmsGrant => ({
      subject: "user",
      subjectId,
      permission: "export",
      object: "reports",
      scope: "all",
      department: null,
      effect: "allow",
    });
    const left = async () => (await listEmsGrants(db())).map((g) => [g.subjectId, g.effect]);
    await syncEmsMembers(db(), [member(), member({ discordId: BIG2 })], T0);
    await addEmsGrant(db(), allow(BIG), "", "выдано", null, T0);
    await addEmsGrant(db(), { ...allow(BIG), permission: "view", effect: "deny" }, "", "запрет", null, T0);
    await addEmsGrant(db(), allow(BIG2), "", "выдано", null, T0);
    await markEmsMemberLeft(db(), BIG, T1);
    expect(await left()).toEqual([
      [BIG, "deny"],
      [BIG2, "allow"],
    ]);
    const audit = await listEmsAudit(db(), { objectTypes: ["grant"] });
    expect(audit.filter((e) => e.action === "grant.remove")).toHaveLength(1);
    // Выход без события (бот лежал) ловит сверка.
    await syncEmsMembers(db(), [member()], T1);
    expect(await left()).toEqual([[BIG, "deny"]]);
  });

  it("полная сверка помечает ушедших", async () => {
    await syncEmsMembers(db(), [member(), member({ discordId: BIG2, roleIds: [] })], T0);
    expect(await countEmsMembers(db())).toBe(2);
    const result = await syncEmsMembers(db(), [member({ roleIds: ["111"] })], T1);
    expect(result).toMatchObject({ written: 1, left: 1 });
    expect(result.changes).toEqual([{ discordId: BIG, added: [], removed: ["222"] }]);
    expect(await countEmsMembers(db())).toBe(1);
    expect((await getEmsMember(db(), BIG2))!.leftAt?.toISOString()).toBe(T1.toISOString());
    expect((await getEmsMember(db(), BIG))!.roleIds).toEqual(["111"]);
  });

  it("роли сервера: сверка помечает удалённые", async () => {
    await syncEmsRoles(
      db(),
      [
        { roleId: "111", name: "EMS", color: 0xd32f25, position: 5, managed: false },
        { roleId: "222", name: "PM", color: 0, position: 3, managed: false },
      ],
      T0,
    );
    await syncEmsRoles(db(), [{ roleId: "111", name: "EMS", color: 0, position: 5, managed: false }], T1);
    expect((await listEmsRoles(db())).map((r) => r.name)).toEqual(["EMS"]);
    await upsertEmsRole(db(), { roleId: "222", name: "PM", color: 0, position: 9, managed: false }, T1);
    expect((await listEmsRoles(db())).map((r) => r.name)).toEqual(["PM", "EMS"]);
    await markEmsRoleDeleted(db(), "222", T1);
    expect((await listEmsRoles(db())).map((r) => r.name)).toEqual(["EMS"]);
  });

  it("настройки EMS: ID строкой", async () => {
    expect(await getEmsSetting(db(), "test_key")).toBeNull();
    await setEmsSetting(db(), "test_key", BIG, BIG2, T0);
    expect(await getEmsSetting<string>(db(), "test_key")).toBe(BIG);
    await setEmsSetting(db(), "test_key", "111", BIG2, T1);
    expect(await getEmsSetting<string>(db(), "test_key")).toBe("111");
    await deleteEmsSetting(db(), "test_key");
    expect(await getEmsSetting(db(), "test_key")).toBeNull();
  });

  it("роли сайта: добавить, повтор не дублирует, удалить — всё в журнале", async () => {
    const m = {
      discordRoleId: BIG,
      siteRole: "head" as const,
      department: "PM" as const,
      roleName: "Head PM",
    };
    expect(await addEmsRoleMapping(db(), m, BIG2, T0)).toBe(true);
    expect(await addEmsRoleMapping(db(), m, BIG2, T0)).toBe(false);
    await addEmsRoleMapping(db(), { ...m, department: null }, BIG2, T0);
    const rows = await listEmsRoleMap(db());
    expect(rows.map((r) => [r.discordRoleId, r.siteRole, r.department])).toEqual([
      [BIG, "head", "PM"],
      [BIG, "head", null],
    ]);
    expect(await removeEmsRoleMapping(db(), rows[0]!.id, "Head PM", BIG2, T1)).toBe(true);
    expect(await removeEmsRoleMapping(db(), rows[0]!.id, "Head PM", BIG2, T1)).toBe(false);
    const log = await listEmsAudit(db(), { objectTypes: ["role_map"] });
    expect(log.map((e) => e.action)).toEqual(["role_map.remove", "role_map.add", "role_map.add"]);
    expect(log[0]).toMatchObject({ actorId: BIG2, summary: "Роль Discord «Head PM» больше не Head PM" });
  });

  it("точечные права: то же право заменяется, удаление пишется в журнал", async () => {
    const g = {
      subject: "user" as const,
      subjectId: BIG,
      permission: "export" as const,
      object: "reports" as const,
      scope: "department" as const,
      department: "DI" as const,
      effect: "allow" as const,
    };
    await addEmsGrant(db(), g, "на месяц", "выдано", BIG2, T0);
    await addEmsGrant(db(), { ...g, effect: "deny" }, "", "запрещено", BIG2, T1);
    const grants = await listEmsGrants(db());
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ subjectId: BIG, effect: "deny", department: "DI" });
    expect(await removeEmsGrant(db(), grants[0]!.id, "снято", BIG2, T1)).toBe(true);
    expect(await listEmsGrants(db())).toEqual([]);
    expect((await listEmsAudit(db(), { objectTypes: ["grant"] })).map((e) => e.action)).toEqual([
      "grant.remove",
      "grant.replace",
      "grant.add",
    ]);
  });

  it("журнал ролей участников: только роли, сопоставленные ролям сайта", async () => {
    await syncEmsRoles(db(), [
      { roleId: "111", name: "EMS", color: 0, position: 5, managed: false },
      { roleId: "222", name: "Музыка", color: 0, position: 1, managed: false },
    ]);
    await addEmsRoleMapping(
      db(),
      { discordRoleId: "111", siteRole: "employee", department: null, roleName: "EMS" },
      null,
    );
    await upsertEmsMember(db(), member({ roleIds: ["222"] }), T0);
    const change = await upsertEmsMember(db(), member({ roleIds: ["111"] }), T1);
    expect(change).toEqual({ discordId: BIG, added: ["111"], removed: ["222"] });
    expect(await auditEmsRoleChanges(db(), [change!], T1)).toBe(1);
    expect(await auditEmsRoleChanges(db(), [{ discordId: BIG, added: ["222"], removed: [] }], T1)).toBe(0);
    const [entry] = await listEmsAudit(db(), { objectTypes: ["member"] });
    expect(entry).toMatchObject({
      actorId: null,
      objectId: BIG,
      summary: "PM | Томас Шелби | 104233: получил «EMS»",
    });
    const left = await markEmsMemberLeft(db(), BIG, T1);
    expect(left).toEqual({ discordId: BIG, added: [], removed: ["111"] });
  });

  it("контент ✎: пакет правок, версия защищает от одновременной правки", async () => {
    const r1 = await savePageContent(
      db(),
      "/",
      [
        { key: "hero.title", value: { kind: "text", text: "Shelby" }, version: 0 },
        { key: "about", value: { kind: "rich", text: "**О проекте**" }, version: 0 },
      ],
      BIG,
      T0,
    );
    expect(r1).toEqual({ ok: true, versions: { "hero.title": 1, about: 1 } });
    const stale = await savePageContent(
      db(),
      "/",
      [{ key: "hero.title", value: { kind: "text", text: "Старое" }, version: 0 }],
      BIG2,
      T1,
    );
    expect(stale).toEqual({ ok: false, conflicts: ["hero.title"] });
    const page = await getPageContent(db(), "/");
    expect(page.get("hero.title")).toEqual({ value: { kind: "text", text: "Shelby" }, version: 1 });
    expect((await listEmsAudit(db(), { objectTypes: ["content"] })).map((e) => e.objectId)).toEqual(["/"]);
  });

  it("уведомления: только на сайте, без ЛС; дубль по ключу не создаётся", async () => {
    const input = {
      recipients: [BIG, BIG2],
      category: "system" as const,
      group: "system" as const,
      title: "Проверка",
      body: "Текст",
      link: "/profile",
      dedupeKey: "k1",
    };
    expect(await notify(db(), input, T0)).toBe(2);
    expect(await notify(db(), input, T1)).toBe(0);
    expect(await countUnreadNotifications(db(), BIG)).toBe(1);
    const [n] = await listNotifications(db(), BIG);
    expect(n).toMatchObject({ title: "Проверка", category: "system", reminder: "system", readAt: null });
    // Бота на сервере EMS нет: в личные сообщения ничего не ставится.
    expect(await listOutbox(db(), ["pending"])).toEqual([]);

    expect(await readNotification(db(), BIG2, n!.id)).toEqual({ found: false, link: null });
    expect(await readNotification(db(), BIG, n!.id, T1)).toEqual({ found: true, link: "/profile" });
    expect(await countUnreadNotifications(db(), BIG)).toBe(0);
    expect(await readAllNotifications(db(), BIG2, T1)).toBe(1);
  });

  it("очистка данных: только выбранные группы, запись в журнале", async () => {
    for (const [id, rightsObject] of [
      [1, "reports"],
      [2, "forms"],
    ] as const)
      await db()
        .insert(emsForms)
        .values({
          id,
          slug: `f${id}`,
          title: "Ф",
          description: "",
          rightsObject,
          draft: "{}",
          createdAt: T0,
          updatedAt: T0,
        });
    for (const formId of [1, 2]) {
      await db()
        .insert(emsSubmissions)
        .values({
          formId,
          formVersion: 1,
          authorId: BIG,
          answers: "{}",
          status: "new",
          token: `t${formId}`,
          submitKey: `k${formId}`,
          createdAt: T0,
          updatedAt: T0,
        });
      await db().insert(emsFormDrafts).values({ formId, authorId: BIG, answers: "{}", updatedAt: T0 });
    }
    await saveEmsDocTemplate(db(), { id: null, version: 0, template: { title: "Ш", items: [] } }, BIG, T0);
    const note = (dedupeKey: string) =>
      notify(
        db(),
        { recipients: [BIG], category: "system", group: "system", title: "т", body: "", dedupeKey },
        T0,
      );
    await note("sent");
    await note("waiting");
    await enqueueOutbox(db(), { kind: "channel", target: BIG, message: { content: "пост" } }, T0);
    const [sent] = await claimOutbox(db(), T0);
    await markOutboxSent(db(), sent!.id, T0);
    await enqueueOutbox(db(), { kind: "channel", target: BIG, message: { content: "пост 2" } }, T0);

    expect(await countCleanup(db())).toMatchObject({ reports: 1, applications: 1, notifications: 2 });
    expect(await runCleanup(db(), ["reports"], BIG, T1)).toEqual({ reports: 1 });
    expect(await countCleanup(db())).toMatchObject({ reports: 0, applications: 1, notifications: 2 });
    expect((await db().select().from(emsFormDrafts)).map((d) => d.formId)).toEqual([2]);

    await runCleanup(
      db(),
      CLEANUP_KEYS.filter((k) => k !== "server"),
      BIG,
      T1,
    );
    expect(Object.values(await countCleanup(db())).every((n) => n === 0)).toBe(true);
    expect(await outboxStats(db())).toMatchObject({ pending: 1, sent: 1 });
    expect(await listEmsDocTemplates(db())).toHaveLength(1);
    expect(await db().$count(emsForms)).toBe(2);
    // Переезд на другой сервер: участники, роли, каналы и очередь — заново.
    await upsertEmsMember(db(), member(), T0);
    await saveEmsChannel(
      db(),
      { channelId: BIG2, name: "заявки", type: 0, webhook: { id: BIG, token: "t" } },
      T0,
    );
    expect(await countCleanup(db())).toMatchObject({ server: 1 });
    await runCleanup(db(), ["server"], BIG, T1);
    expect(await outboxStats(db())).toMatchObject({ pending: 0, sent: 0 });
    expect(await getEmsMember(db(), BIG)).toBeNull();
    expect(await getEmsChannelWebhook(db(), BIG2)).toBeNull();
    expect(await listEmsAudit(db(), { objectTypes: ["cleanup"], limit: 5 })).toHaveLength(3);
  });

  it("шаблоны документов: версия защищает от одновременной правки, удалённого нет", async () => {
    const template = { title: "Приказ", items: [] };
    const made = await saveEmsDocTemplate(db(), { id: null, version: 0, template }, BIG, T0);
    const { id } = made!;
    const next = { ...template, title: "Приказ 2" };
    expect(await saveEmsDocTemplate(db(), { id, version: 1, template: next }, BIG, T1)).toEqual({
      id,
      version: 2,
    });
    expect(await saveEmsDocTemplate(db(), { id, version: 1, template }, BIG2, T1)).toBeNull();
    expect(await getEmsDocTemplate(db(), id)).toEqual({ id, version: 2, ...next });
    expect(await listEmsDocTemplates(db())).toEqual([{ id, title: "Приказ 2" }]);
    expect(await deleteEmsDocTemplate(db(), id, BIG, T1)).toBe(true);
    expect(await getEmsDocTemplate(db(), id)).toBeNull();
    expect(await saveEmsDocTemplate(db(), { id, version: 2, template }, BIG, T1)).toBeNull();
  });

  it("смена ролей: бот её не берёт, новая заменяет прежнюю, сделано — руками или по ролям", async () => {
    const roles = (add: string) => ({ add: [add], remove: ["9"], reason: "тест" });
    await enqueueRoleChange(db(), BIG, roles("1"), T0);
    // Выдают руками: очередь бота смену ролей не забирает.
    expect(await claimOutbox(db(), T0)).toEqual([]);
    await enqueueRoleChange(db(), BIG, roles("2"), T0);
    const pending = await listPendingRoleChanges(db());
    expect(pending.map((p) => JSON.parse(p.payload).roles.add)).toEqual([["2"]]);
    // Роли у человека ещё старые — не сделано.
    expect(await settleRoleChanges(db(), BIG, ["1", "9"], T1)).toBe(0);
    expect(await settleRoleChanges(db(), BIG, ["2"], T1)).toBe(1);
    expect(await lastRoleChange(db(), BIG)).toMatchObject({ status: "sent" });
    expect(await completeRoleChange(db(), pending[0]!.id, T1)).toBe(false);
    await enqueueRoleChange(db(), BIG2, roles("3"), T0);
    const [other] = await listPendingRoleChanges(db());
    expect(await completeRoleChange(db(), other!.id, T1)).toBe(true);
    expect(await listPendingRoleChanges(db())).toEqual([]);
    expect(await outboxStats(db())).toMatchObject({ pending: 0, sent: 0 });
  });

  it("уведомления гаснут: дело решено — у всех, страница открыта — у себя", async () => {
    const send = (dedupeKey: string | null, link: string) =>
      notify(
        db(),
        {
          recipients: [BIG, BIG2],
          category: "system",
          group: "system",
          title: "x",
          body: "",
          link,
          dedupeKey,
        },
        T0,
      );
    await send("absence:1:new", "/a/1");
    await send("absence:1:ext:5:ok", "/me");
    await send("absence:11:new", "/a/11");
    await send(null, "/admin/feedback#f7");
    expect(
      await settleNotifications(
        db(),
        { keys: ["absence:1:new"], prefixes: ["absence:1:ext:"], except: BIG2 },
        T1,
      ),
    ).toBe(2);
    expect(await settleNotifications(db(), {}, T1)).toBe(0);
    expect((await listUnreadLinks(db(), BIG)).sort()).toEqual(["/a/11", "/admin/feedback#f7"]);
    expect(await countUnreadNotifications(db(), BIG2)).toBe(4);
    expect(await settleNotifications(db(), { link: "/admin/feedback#f7" }, T1)).toBe(2);
    expect(await readNotificationsByLink(db(), BIG, ["/a/11", "/nope"], T1)).toBe(1);
    expect(await readNotificationsByLink(db(), BIG, [], T1)).toBe(0);
    expect(await countUnreadNotifications(db(), BIG)).toBe(0);
    expect((await listUnreadLinks(db(), BIG2)).sort()).toEqual(["/a/1", "/a/11", "/me"]);
  });

  it("выключенная группа не приходит, остальные — приходят (№114)", async () => {
    await setNotificationPref(db(), BIG, "calendar", { site: false, discord: false }, T0);
    // Прежнее «только в Discord»: ЛС больше нет — приходит на сайт.
    await setNotificationPref(db(), BIG, "mine_staff", { site: false, discord: true }, T0);
    await notify(
      db(),
      { recipients: [BIG], category: "calendar", group: "calendar", title: "Событие", body: "" },
      T0,
    );
    expect(await listNotifications(db(), BIG)).toEqual([]);
    await notify(
      db(),
      { recipients: [BIG], category: "promotions", group: "mine_staff", title: "Ранг", body: "" },
      T0,
    );
    expect(await listNotifications(db(), BIG)).toHaveLength(1);
    await notify(
      db(),
      { recipients: [BIG], category: "system", group: "system", title: "Служебное", body: "" },
      T0,
    );
    expect(await listNotifications(db(), BIG)).toHaveLength(2);
    expect(await listOutbox(db(), ["pending"])).toEqual([]);
    expect(await receivedNotificationGroups(db(), BIG)).toEqual(
      expect.arrayContaining(["mine_staff", "system"]),
    );
    expect([...(await getNotificationPrefs(db(), BIG)).keys()].sort()).toEqual(["calendar", "mine_staff"]);
  });

  it("очередь: забор, повтор с паузой, недоставлено, повтор вручную", async () => {
    await enqueueOutbox(db(), { kind: "dm", target: BIG, message: { content: "раз" }, dedupeKey: "d1" }, T0);
    expect(
      await enqueueOutbox(
        db(),
        { kind: "dm", target: BIG, message: { content: "раз" }, dedupeKey: "d1" },
        T0,
      ),
    ).toBe(false);
    await enqueueOutbox(db(), { kind: "channel", target: BIG2, message: { content: "два" } }, T0);

    const claimed = await claimOutbox(db(), T1);
    expect(claimed.map((c) => [c.kind, c.message.content, c.attempts])).toEqual([
      ["dm", "раз", 1],
      ["channel", "два", 1],
    ]);
    expect(await claimOutbox(db(), T1)).toEqual([]);

    await markOutboxSent(db(), claimed[1]!.id, T1);
    expect(await markOutboxFailed(db(), claimed[0]!.id, 1, "сеть", false, T1)).toBe("retry");
    expect(await claimOutbox(db(), T1)).toEqual([]);
    const later = new Date(T1.getTime() + 31_000);
    const again = await claimOutbox(db(), later);
    expect(again.map((c) => c.attempts)).toEqual([2]);
    expect(
      await markOutboxFailed(db(), again[0]!.id, 2, "Cannot send messages to this user", true, later),
    ).toBe("failed");
    expect(await outboxStats(db())).toEqual({ pending: 0, sending: 0, sent: 1, failed: 1 });
    expect(await retryOutbox(db(), again[0]!.id, later)).toBe(true);
    expect((await claimOutbox(db(), later)).map((c) => c.attempts)).toEqual([1]);
  });

  it("зависшее в отправке забирается снова после блокировки", async () => {
    await enqueueOutbox(db(), { kind: "dm", target: BIG, message: { content: "x" } }, T0);
    expect(await claimOutbox(db(), T0, 10, 1000)).toHaveLength(1);
    expect(await claimOutbox(db(), new Date(T0.getTime() + 500))).toEqual([]);
    expect(await claimOutbox(db(), new Date(T0.getTime() + 2000))).toHaveLength(1);
  });

  it("два отдела: CD и DCD получают предупреждение один раз", async () => {
    await syncEmsRoles(db(), [
      { roleId: "111", name: "EMS", color: 0, position: 9, managed: false },
      { roleId: "222", name: "PM", color: 0, position: 5, managed: false },
      { roleId: "333", name: "DI", color: 0, position: 4, managed: false },
      { roleId: "444", name: "CD", color: 0, position: 8, managed: false },
    ]);
    for (const m of [
      { discordRoleId: "111", siteRole: "employee" as const, department: null },
      { discordRoleId: "222", siteRole: "department" as const, department: "PM" as const },
      { discordRoleId: "333", siteRole: "department" as const, department: "DI" as const },
      { discordRoleId: "444", siteRole: "cd" as const, department: null },
    ])
      await addEmsRoleMapping(db(), { ...m, roleName: m.discordRoleId }, null);
    await upsertEmsMember(
      db(),
      member({ discordId: BIG2, serverNick: "CD | Артур Шелби | 1", roleIds: ["111", "444"] }),
      T0,
    );
    await upsertEmsMember(db(), member({ roleIds: ["111", "222"] }), T0);
    const change = await upsertEmsMember(db(), member({ roleIds: ["111", "222", "333"] }), T1);
    expect(await warnDepartmentConflicts(db(), [change!], T1)).toBe(1);
    expect(await warnDepartmentConflicts(db(), [change!], T1)).toBe(1);
    const got = await listNotifications(db(), BIG2);
    expect(got).toHaveLength(1);
    expect(got[0]!.body).toContain("DI и PM");
    expect(await listNotifications(db(), BIG)).toEqual([]);
    expect(await warnDepartmentConflicts(db(), [{ discordId: BIG, added: ["111"], removed: [] }], T1)).toBe(
      0,
    );
  });
  describe("формы (этап 5)", () => {
    const settings = {
      title: "Тест",
      description: "",
      department: "PM",
      audience: "ems",
      rightsObject: "reports",
      reportKind: "promotion",
      anonymous: false,
      channelId: "900000000000000001",
    };
    const draft = JSON.stringify({ questions: [{ id: "a", type: "text", title: "A", required: true }] });
    const KEY = "forms/0123456789abcdef01234567.jpg";

    async function publishedForm() {
      const id = (await createEmsForm(db(), { ...settings, slug: "test" }, BIG, T0))!;
      const saved = await saveEmsFormDraft(db(), id, { ...settings, draft }, 1, BIG, T0);
      expect(saved).toEqual({ ok: true, revision: 2 });
      expect(await saveEmsFormDraft(db(), id, { ...settings, draft }, 1, BIG, T0)).toEqual({ ok: false });
      expect(await publishEmsForm(db(), id, 2, draft, BIG, T0)).toBe(1);
      return id;
    }

    it("форма: адрес уникален, черновик с номером правки, публикация версий", async () => {
      const id = await publishedForm();
      expect(await createEmsForm(db(), { ...settings, slug: "test" }, BIG, T0)).toBeNull();
      expect(await publishEmsForm(db(), id, 1, draft, BIG, T0)).toBeNull();
      expect(await publishEmsForm(db(), id, 2, draft, BIG, T1)).toBe(2);
      expect((await getEmsForm(db(), id))!.publishedVersion).toBe(2);
      expect((await getEmsFormVersion(db(), id, 1))!.schema).toBe(draft);
      expect((await listPublishedEmsForms(db())).map((r) => r.version.version)).toEqual([2]);
    });

    it("подача: файлы, история, копия в канал, черновик удаляется, повтор не создаёт вторую", async () => {
      const formId = await publishedForm();
      await saveEmsFillDraft(db(), formId, BIG, { a: "x" }, null, T0);
      expect((await getEmsFillDraft(db(), formId, BIG))!.answers).toBe('{"a":"x"}');
      await registerEmsMedia(
        db(),
        { key: KEY, ownerId: BIG, kind: "photo", mime: "image/jpeg", size: 10 },
        T0,
      );
      expect(await foreignEmsMedia(db(), BIG2, [KEY])).toEqual([KEY]);
      expect(await foreignEmsMedia(db(), BIG, [KEY])).toEqual([]);
      const input = {
        formId,
        formVersion: 1,
        authorId: BIG,
        authorName: "Томас Шелби",
        staticId: "104233",
        answers: { a: "x", p: { files: [KEY], links: [] } },
        mediaKeys: [KEY],
        submitKey: "k1",
        parentId: null,
        channelId: settings.channelId,
        embed: (n: number) => ({ content: `№${n}` }),
      };
      const first = await createEmsSubmission(db(), input, T0);
      expect(first.duplicate).toBe(false);
      expect(first.token).toMatch(/^[\w-]{22}$/);
      expect(await createEmsSubmission(db(), input, T0)).toEqual({ ...first, duplicate: true });
      expect(await getEmsFillDraft(db(), formId, BIG)).toBeNull();
      expect(await foreignEmsMedia(db(), BIG, [KEY])).toEqual([KEY]);
      expect(await foreignEmsMedia(db(), BIG, [KEY], first.id)).toEqual([]);
      expect(await outboxStats(db())).toMatchObject({ pending: 1 });
      expect((await listMyEmsSubmissions(db(), BIG)).map((r) => r.submission.id)).toEqual([first.id]);
    });

    it("взять может только один; решает только взявший; уведомление автору", async () => {
      const formId = await publishedForm();
      const { id } = await createEmsSubmission(
        db(),
        {
          formId,
          formVersion: 1,
          authorId: BIG,
          authorName: null,
          staticId: null,
          answers: { a: "x" },
          mediaKeys: [],
          submitKey: "k2",
          parentId: null,
          channelId: null,
          embed: () => ({}),
        },
        T0,
      );
      const take = (actorId: string) =>
        changeEmsSubmission(db(), { id, actorId, action: "take", from: "pending", to: "taken" }, T1);
      const [r1, r2] = await Promise.all([take(BIG2), take("777")]);
      expect([r1, r2].filter(Boolean)).toHaveLength(1);
      const reviewer = (await getEmsSubmission(db(), id))!.reviewerId!;
      const other = reviewer === BIG2 ? "777" : BIG2;
      const reject = (actorId: string) =>
        changeEmsSubmission(
          db(),
          {
            id,
            actorId,
            action: "reject",
            from: "taken",
            to: "rejected",
            reviewerId: actorId,
            comment: "Нет доказательств",
            notify: {
              recipients: [BIG],
              category: "applications",
              group: "mine_forms",
              title: "Отклонено",
              body: "",
              link: "/r/x",
            },
          },
          T1,
        );
      expect(await reject(other)).toBe(false);
      expect(await reject(reviewer)).toBe(true);
      const row = (await getEmsSubmission(db(), id))!;
      expect(row).toMatchObject({ status: "rejected", decisionComment: "Нет доказательств" });
      expect((await listEmsSubmissionEvents(db(), id)).map((e) => e.action)).toEqual([
        "submit",
        "take",
        "reject",
      ]);
      expect(await listNotifications(db(), BIG)).toHaveLength(1);
    });

    it("копия формы: настройки и черновик, без версий; адрес уникален", async () => {
      const src = await publishedForm();
      const copy = (await cloneEmsForm(
        db(),
        src,
        { slug: "copy", title: "Копия", department: "PSID" },
        BIG,
        T1,
      ))!;
      expect(
        await cloneEmsForm(db(), src, { slug: "copy", title: "Ещё", department: "" }, BIG, T1),
      ).toBeNull();
      expect(
        await cloneEmsForm(db(), 999, { slug: "other", title: "Нет", department: "" }, BIG, T1),
      ).toBeNull();
      const row = (await getEmsForm(db(), copy))!;
      expect(row).toMatchObject({
        slug: "copy",
        title: "Копия",
        department: "PSID",
        rightsObject: "reports",
        reportKind: "promotion",
        channelId: settings.channelId,
        draft,
        publishedVersion: null,
      });
    });

    it("удаление формы: заявки, история, файлы, уведомления и очередь", async () => {
      const formId = await publishedForm();
      const keep = (await cloneEmsForm(
        db(),
        formId,
        { slug: "keep", title: "Другая", department: "PM" },
        BIG,
        T0,
      ))!;
      await registerEmsMedia(
        db(),
        { key: KEY, ownerId: BIG, kind: "photo", mime: "image/jpeg", size: 10 },
        T0,
      );
      const { id, token } = await createEmsSubmission(
        db(),
        {
          formId,
          formVersion: 1,
          authorId: BIG,
          authorName: null,
          staticId: null,
          answers: { p: { files: [KEY], links: [] } },
          mediaKeys: [KEY],
          submitKey: "k3",
          parentId: null,
          channelId: settings.channelId,
          embed: () => ({}),
        },
        T0,
      );
      await changeEmsSubmission(
        db(),
        {
          id,
          actorId: BIG,
          action: "withdraw",
          from: "pending",
          to: "withdrawn",
          notify: {
            recipients: [BIG2],
            category: "applications",
            group: "rv_forms",
            title: "Отозвано",
            body: "",
            link: `/r/${token}`,
          },
        },
        T1,
      );
      await saveEmsFillDraft(db(), formId, BIG2, { a: "y" }, null, T1);
      expect(await countEmsFormSubmissions(db(), formId)).toBe(1);
      expect(await listNotifications(db(), BIG2)).toHaveLength(1);

      expect(await deleteEmsForm(db(), formId, BIG, T1)).toEqual({ submissions: 1, mediaKeys: [KEY] });
      expect(await getEmsForm(db(), formId)).toBeNull();
      expect(await getEmsFormVersion(db(), formId, 1)).toBeNull();
      expect(await getEmsSubmission(db(), id)).toBeNull();
      expect(await listEmsSubmissionEvents(db(), id)).toEqual([]);
      expect(await getEmsFillDraft(db(), formId, BIG2)).toBeNull();
      expect(await listNotifications(db(), BIG2)).toEqual([]);
      expect(await outboxStats(db())).toMatchObject({ pending: 0 });
      expect(await getEmsForm(db(), keep)).not.toBeNull();
      expect(await deleteEmsForm(db(), formId, BIG, T1)).toBeNull();
    });

    it("каналы: сверка помечает удалённые", async () => {
      const ch = (channelId: string, name: string) => ({
        channelId,
        name,
        type: 0,
        position: 1,
        parentName: null,
      });
      await syncEmsChannels(db(), [ch("1", "заявки"), ch("2", "отчёты")], T0);
      await syncEmsChannels(db(), [ch("2", "отчёты-pm")], T1);
      expect((await listEmsChannels(db())).map((c) => c.name)).toEqual(["отчёты-pm"]);
    });

    it("отчёты (этап 8): реестр, оценки доказательств, перехват через 30 минут, снятие брони", async () => {
      const formId = await publishedForm();
      const submit = (key: string, authorName: string, late = false) =>
        createEmsSubmission(
          db(),
          {
            formId,
            formVersion: 1,
            authorId: BIG,
            authorName,
            staticId: "104233",
            answers: { a: "x" },
            mediaKeys: [],
            submitKey: key,
            parentId: null,
            channelId: null,
            embed: () => ({}),
            late,
          },
          T0,
        );
      const a = await submit("r1", "Томас Шелби", true);
      const b = await submit("r2", "Артур Шелби");
      expect((await getEmsSubmission(db(), a.id))!.late).toBe(true);
      expect((await getEmsSubmission(db(), b.id))!.late).toBe(false);
      expect((await listEmsReports(db(), { author: "Томас" })).map((r) => r.submission.id)).toEqual([a.id]);
      expect(await listEmsReports(db(), { kinds: ["weekly"] })).toEqual([]);
      expect(await listEmsReports(db(), { departments: [""] })).toEqual([]);
      expect((await listEmsReports(db(), { departments: ["PM"], statuses: ["pending"] })).length).toBe(2);

      // Оценивать можно только взятую и только тому, кто взял.
      const rate = (actorId: string, verdict: "up" | "down", reason: string | null = null) =>
        rateEmsSubmissionItem(db(), { submissionId: a.id, item: "f1", verdict, reason, actorId }, T1);
      expect(await rate(BIG2, "up")).toEqual({ ok: false, reason: "not_reviewer" });
      expect(
        await changeEmsSubmission(
          db(),
          { id: a.id, actorId: BIG2, action: "take", from: "pending", to: "taken" },
          T0,
        ),
      ).toBe(true);
      expect(await rate("777", "up")).toEqual({ ok: false, reason: "not_reviewer" });
      expect(await rate(BIG2, "up")).toEqual({ ok: true, previous: null });
      expect(await rate(BIG2, "up")).toEqual({ ok: false, reason: "same" });
      expect(await rate(BIG2, "down", "размыто")).toEqual({ ok: true, previous: "up" });
      expect(await getEmsSubmissionRatings(db(), a.id)).toEqual(new Map([["f1", "down"]]));
      expect((await listEmsRatingEvents(db(), a.id)).map((e) => [e.previous, e.verdict, e.reason])).toEqual([
        [null, "up", null],
        ["up", "down", "размыто"],
      ]);
      expect((await listEmsReports(db(), { reviewerId: BIG2 })).map((r) => r.submission.id)).toEqual([a.id]);

      // Ссылка или архив: засчитывается число действий; смена числа — новая строка истории.
      const rateLink = (verdict: "up" | "down", count: number | null) =>
        rateEmsSubmissionItem(
          db(),
          { submissionId: a.id, item: "link:p:0", verdict, count, reason: null, actorId: BIG2 },
          T1,
        );
      expect(await rateLink("up", 40)).toEqual({ ok: true, previous: null });
      expect(await rateLink("up", 40)).toEqual({ ok: false, reason: "same" });
      expect(await rateLink("up", 35)).toEqual({ ok: true, previous: "up" });
      expect(await getEmsSubmissionRatingCounts(db(), a.id)).toEqual(new Map([["link:p:0", 35]]));
      // «Не засчитано» число сбрасывает.
      expect(await rateLink("down", 35)).toEqual({ ok: true, previous: "up" });
      expect(await getEmsSubmissionRatingCounts(db(), a.id)).toEqual(new Map());
      expect(
        (await listEmsRatingEvents(db(), a.id)).filter((e) => e.item === "link:p:0").map((e) => e.count),
      ).toEqual([40, 35, null]);

      // Перехват: только если бронь старше границы.
      const takeover = (takenBefore: Date) =>
        changeEmsSubmission(
          db(),
          { id: a.id, actorId: "777", action: "takeover", from: "taken", to: "taken", takenBefore },
          T1,
        );
      expect(await takeover(new Date(T0.getTime() - 1000))).toBe(false);
      expect(await takeover(T0)).toBe(true);
      expect((await getEmsSubmission(db(), a.id))!).toMatchObject({ reviewerId: "777", status: "taken" });
      expect(await rate(BIG2, "up")).toEqual({ ok: false, reason: "not_reviewer" });

      expect(
        await changeEmsSubmission(
          db(),
          { id: a.id, actorId: "777", action: "release", from: "taken", to: "pending" },
          T1,
        ),
      ).toBe(true);
      expect((await getEmsSubmission(db(), a.id))!).toMatchObject({
        status: "pending",
        reviewerId: null,
        takenAt: null,
      });
      expect((await listEmsSubmissionEvents(db(), a.id)).map((e) => e.action)).toEqual([
        "submit",
        "take",
        "takeover",
        "release",
      ]);
    });

    it("взыскания (Г5а): ступени, предел, одобрение, отработка, обжалование, просрочка, массовое", async () => {
      const rules = DEFAULT_PUNISHMENT_RULES;
      const base = {
        subjectId: BIG,
        subjectName: "Иван",
        staticId: "123",
        department: "PM",
        track: "ordinary" as const,
        kind: "strict" as const,
        articleId: null,
        articleNumber: "3.1",
        reason: "Опоздание",
        evidence: '{"files":[],"links":[]}',
        authorId: BIG2,
        kindTitle: "Строгий выговор",
      };
      const issue = { rules, rulesVersion: null };
      const p1 = (await createEmsPunishment(db(), { ...base, issue }, T0))!;
      expect([p1.status, p1.step, p1.stepLimit, p1.final]).toEqual(["active", 1, 3, false]);
      expect(p1.dueAt).toEqual(new Date(T0.getTime() + 48 * 3_600_000));
      // Проект: отклонён, исправлен, одобрен — вступает в силу 2/3.
      const boss = "111111111111111111";
      const draft = (await createEmsPunishment(db(), { ...base, issue: null }, T0))!;
      expect(draft.status).toBe("pending");
      expect(
        await decideEmsPunishment(
          db(),
          {
            id: draft.id,
            actorId: boss,
            approve: false,
            comment: "нет фото",
            rules,
            rulesVersion: null,
            kindTitle: "x",
          },
          T0,
        ),
      ).toMatchObject({ status: "rejected" });
      expect(await resubmitEmsPunishment(db(), { id: draft.id, authorId: BIG, patch: { ...base } }, T0)).toBe(
        false,
      );
      expect(
        await resubmitEmsPunishment(
          db(),
          { id: draft.id, authorId: BIG2, patch: { ...base, reason: "С фото" } },
          T0,
        ),
      ).toBe(true);
      const p2 = (await decideEmsPunishment(
        db(),
        {
          id: draft.id,
          actorId: boss,
          approve: true,
          comment: null,
          rules,
          rulesVersion: null,
          kindTitle: "x",
        },
        T1,
      ))!;
      expect([p2.status, p2.step, p2.reason]).toEqual(["active", 2, "С фото"]);
      expect(
        await decideEmsPunishment(
          db(),
          {
            id: draft.id,
            actorId: boss,
            approve: true,
            comment: null,
            rules,
            rulesVersion: null,
            kindTitle: "x",
          },
          T1,
        ),
      ).toBeNull();
      // Отказ и одобрение исправленного — два действия проверяющего.
      const acts = await listEmsActions(db(), boss, { from: T0, to: new Date(T1.getTime() + 1) });
      expect(acts.map((a) => a.result).sort()).toEqual(["approved", "rejected"]);
      // Переаттестация не в счёте; третий строгий — предел, без срока.
      const recert = (await createEmsPunishment(db(), { ...base, kind: "recert", issue }, T1))!;
      expect([recert.step, recert.dueAt]).toEqual([null, null]);
      const p3 = (await createEmsPunishment(db(), { ...base, issue }, T1))!;
      expect([p3.step, p3.final, p3.dueAt]).toEqual([3, true, null]);

      // Отработка p1: вторая такая же не подаётся; принята — отработано, ступени у новых снова считаются.
      const w = (await createEmsPunishmentRequest(
        db(),
        { punishmentId: p1.id, kind: "workoff", authorId: BIG, body: "Выплатил", evidence: "{}" },
        T1,
      ))!;
      expect(
        await createEmsPunishmentRequest(
          db(),
          { punishmentId: p1.id, kind: "workoff", authorId: BIG, body: "ещё", evidence: "{}" },
          T1,
        ),
      ).toBeNull();
      const done = (await decideEmsPunishmentRequest(
        db(),
        { requestId: w, actorId: boss, approve: true, comment: null, kindTitle: "x" },
        T1,
      ))!;
      expect(done.punishment.status).toBe("worked_off");
      expect(
        await decideEmsPunishmentRequest(
          db(),
          { requestId: w, actorId: boss, approve: false, comment: "x", kindTitle: "x" },
          T1,
        ),
      ).toBeNull();
      // Обжалование p2 отклонено, затем подано снова и принято — аннулировано.
      const a1 = (await createEmsPunishmentRequest(
        db(),
        { punishmentId: p2.id, kind: "appeal", authorId: BIG, body: "не я", evidence: "{}" },
        T1,
      ))!;
      await decideEmsPunishmentRequest(
        db(),
        { requestId: a1, actorId: boss, approve: false, comment: "видно на фото", kindTitle: "x" },
        T1,
      );
      const a2 = (await createEmsPunishmentRequest(
        db(),
        { punishmentId: p2.id, kind: "appeal", authorId: BIG, body: "точно не я", evidence: "{}" },
        T1,
      ))!;
      expect(
        (await decideEmsPunishmentRequest(
          db(),
          { requestId: a2, actorId: boss, approve: true, comment: "ошибка", kindTitle: "x" },
          T1,
        ))!.punishment.status,
      ).toBe("annulled");

      // Отмена p3 закрывает его заявки.
      await createEmsPunishmentRequest(
        db(),
        { punishmentId: p3.id, kind: "appeal", authorId: BIG, body: "?", evidence: "{}" },
        T1,
      );
      expect(
        (await cancelEmsPunishment(
          db(),
          { id: p3.id, actorId: boss, comment: "по ошибке", kindTitle: "x" },
          T1,
        ))!.status,
      ).toBe("annulled");
      expect(
        await cancelEmsPunishment(db(), { id: p3.id, actorId: boss, comment: "ещё раз", kindTitle: "x" }, T1),
      ).toBeNull();

      // Просрочка: новый выговор (снова 1/3) после срока помечается один раз.
      const p4 = (await createEmsPunishment(db(), { ...base, issue }, T1))!;
      expect(p4.step).toBe(1);
      const later = new Date(T1.getTime() + 49 * 3_600_000);
      expect(await flagOverduePunishments(db(), new Date(T1.getTime() + 3_600_000))).toBe(0);
      expect(await flagOverduePunishments(db(), later)).toBe(1);
      expect(await flagOverduePunishments(db(), later)).toBe(0);
      expect((await listEmsPunishmentEvents(db(), p4.id)).map((e) => e.action)).toEqual(["issue", "overdue"]);
      expect(await punishmentDashboard(db(), ["PM"], later)).toMatchObject({
        active: 2,
        overdue: 1,
        pending: 0,
        requests: 0,
      });
      expect(await punishmentDashboard(db(), ["DI"], later)).toMatchObject({ active: 0 });

      // Массовое: та же операция тому же сотруднику — один раз.
      const m1 = await createEmsPunishment(
        db(),
        { ...base, subjectId: BIG2, authorId: boss, issue, batchKey: "batch-0001" },
        T1,
      );
      const m2 = await createEmsPunishment(
        db(),
        { ...base, subjectId: BIG2, authorId: boss, issue, batchKey: "batch-0001" },
        T1,
      );
      expect(m1).not.toBeNull();
      expect(m2).toBeNull();

      // «2/3»: выдача и одобрение проекта дают два выговора; повтор массовой операции — ничего.
      const pair = { ...base, kind: "strict2" as const, subjectId: "222222222222222222" };
      const d1 = (await createEmsPunishment(db(), { ...pair, issue, batchKey: "batch-0002" }, T1))!;
      expect([d1.kind, d1.step, d1.final]).toEqual(["strict", 1, false]);
      expect(await getEmsPunishment(db(), d1.secondId!)).toMatchObject({
        kind: "strict",
        status: "active",
        step: 2,
        final: false,
        dueAt: d1.dueAt,
      });
      expect(await createEmsPunishment(db(), { ...pair, issue, batchKey: "batch-0002" }, T1)).toBeNull();
      // Осталась одна ступень до предела — выговор один.
      const d2 = (await createEmsPunishment(db(), { ...pair, issue }, T1))!;
      expect([d2.step, d2.final, d2.secondId]).toEqual([3, true, null]);
      const proj = (await createEmsPunishment(
        db(),
        { ...pair, subjectId: "333333333333333333", issue: null },
        T1,
      ))!;
      expect([proj.kind, proj.secondId]).toEqual(["strict2", null]);
      const ok = (await decideEmsPunishment(
        db(),
        {
          id: proj.id,
          actorId: boss,
          approve: true,
          comment: null,
          rules,
          rulesVersion: null,
          kindTitle: "x",
        },
        T1,
      ))!;
      expect([ok.kind, ok.step]).toEqual(["strict", 1]);
      expect(await getEmsPunishment(db(), ok.secondId!)).toMatchObject({ step: 2, decidedBy: boss });
    });

    it("отсутствия (Г5б): перерыв сразу, пересечения, отпуск HighStaff — куратор, потом CD/DCD, продление", async () => {
      const H = 3_600_000;
      const base = {
        subjectId: BIG,
        subjectName: "Иван",
        staticId: "123",
        department: "PM",
        rank: 3,
        highStaff: false,
        reason: "",
        evidence: '{"files":[],"links":[]}',
        reviewers: [BIG2],
        kindTitle: "x",
      };
      const brk = await createEmsAbsence(
        db(),
        { ...base, kind: "break", startsAt: T0, endsAt: new Date(T0.getTime() + H), immediate: true },
        T0,
      );
      if (brk === "overlap") throw new Error("overlap");
      expect(brk.status).toBe("approved");
      // Пересечение со своим перерывом — нельзя; встык — можно.
      expect(
        await createEmsAbsence(
          db(),
          {
            ...base,
            kind: "ic",
            startsAt: new Date(T0.getTime() + H / 2),
            endsAt: new Date(T0.getTime() + 5 * H),
            immediate: false,
          },
          T0,
        ),
      ).toBe("overlap");
      const leave = await createEmsAbsence(
        db(),
        {
          ...base,
          kind: "ic",
          reason: "Дела",
          startsAt: new Date(T0.getTime() + H),
          endsAt: new Date(T0.getTime() + 24 * H),
          immediate: false,
        },
        T0,
      );
      if (leave === "overlap") throw new Error("overlap");
      expect(leave.status).toBe("pending");
      // HAD отклоняет уже начатый перерыв; отклонённый больше не мешает.
      expect(
        await decideEmsAbsence(
          db(),
          { id: brk.id, actorId: BIG2, approve: false, comment: "нет скрина", slot: null, kindTitle: "x" },
          T0,
        ),
      ).toMatchObject({ ok: true, done: true, row: { status: "rejected" } });
      expect(
        await decideEmsAbsence(
          db(),
          { id: leave.id, actorId: BIG2, approve: true, comment: null, slot: null, kindTitle: "x" },
          T0,
        ),
      ).toMatchObject({ ok: true, row: { status: "approved", decidedBy: BIG2 } });
      expect(await listEmsAbsences(db(), { phase: "upcoming" }, T0)).toHaveLength(1);
      expect(await listEmsAbsences(db(), { phase: "active" }, new Date(T0.getTime() + 2 * H))).toHaveLength(
        1,
      );
      // Продление отпуска — запрос, решает рассматривающий.
      const ext = await extendEmsAbsence(
        db(),
        {
          id: leave.id,
          subjectId: BIG,
          endsAt: new Date(T0.getTime() + 30 * H),
          reviewers: [BIG2],
          kindTitle: "x",
        },
        T0,
      );
      expect(ext).toMatchObject({ pendingEndsAt: new Date(T0.getTime() + 30 * H) });
      expect(await absenceDashboard(db(), ["PM"], T0)).toMatchObject({
        pending: 0,
        extensions: 1,
        active: 0,
      });
      expect(
        await decideEmsExtension(
          db(),
          { id: leave.id, actorId: BIG2, approve: true, comment: null, kindTitle: "x" },
          T0,
        ),
      ).toMatchObject({
        endsAt: new Date(T0.getTime() + 30 * H),
        originalEndsAt: new Date(T0.getTime() + 24 * H),
        pendingEndsAt: null,
      });
      // Досрочно — только идёт сейчас; отменить начавшееся нельзя.
      expect(await endEmsAbsence(db(), { id: leave.id, subjectId: BIG }, T0)).toBe("status");
      const mid = new Date(T0.getTime() + 3 * H);
      expect(await cancelEmsAbsence(db(), { id: leave.id, subjectId: BIG }, mid)).toBe("status");
      expect(await endEmsAbsence(db(), { id: leave.id, subjectId: BIG }, mid)).toMatchObject({ endsAt: mid });
      expect(await listEmsAbsences(db(), { phase: "archive" }, mid)).toHaveLength(2);

      // Отпуск HighStaff: куратор, потом CD/DCD; человек — одно; отказ — отказ.
      const hs = {
        ...base,
        subjectId: "222222222222222222",
        highStaff: true,
        kind: "ooc",
        reason: "Отъезд",
        immediate: false,
      };
      const day = 24 * H;
      const a1 = await createEmsAbsence(
        db(),
        { ...hs, startsAt: new Date(T0.getTime() + day), endsAt: new Date(T0.getTime() + 3 * day) },
        T0,
      );
      if (a1 === "overlap") throw new Error("overlap");
      const vote = (actorId: string, slot: "curator" | "chief") =>
        decideEmsAbsence(
          db(),
          {
            id: a1.id,
            actorId,
            approve: true,
            comment: null,
            slot,
            route: ["curator", "chief"],
            nextReviewers: ["555555555555555555"],
            kindTitle: "x",
          },
          T0,
        );
      const toChief = async () =>
        (await listNotifications(db(), "555555555555555555")).filter((n) => n.title.startsWith("Заявка"));
      // CD/DCD раньше куратора — нельзя.
      expect(await vote("555555555555555555", "chief")).toEqual({ ok: false, error: "slot" });
      expect(await toChief()).toHaveLength(0);
      expect(await vote("444444444444444444", "curator")).toMatchObject({
        ok: true,
        done: false,
        row: { status: "pending" },
      });
      expect(await toChief()).toHaveLength(1);
      expect(await vote("333333333333333333", "curator")).toEqual({ ok: false, error: "slot" });
      expect(await vote("444444444444444444", "chief")).toEqual({ ok: false, error: "slot" });
      expect(await vote("555555555555555555", "chief")).toMatchObject({
        ok: true,
        done: true,
        row: { status: "approved" },
      });
      expect(await listEmsAbsenceApprovals(db(), [a1.id])).toHaveLength(2);
      const a2 = await createEmsAbsence(
        db(),
        { ...hs, startsAt: new Date(T0.getTime() + 5 * day), endsAt: new Date(T0.getTime() + 6 * day) },
        T0,
      );
      if (a2 === "overlap") throw new Error("overlap");
      await decideEmsAbsence(
        db(),
        {
          id: a2.id,
          actorId: "333333333333333333",
          approve: true,
          comment: null,
          slot: "curator",
          route: ["curator", "chief"],
          kindTitle: "x",
        },
        T0,
      );
      expect(
        await decideEmsAbsence(
          db(),
          {
            id: a2.id,
            actorId: "444444444444444444",
            approve: false,
            comment: "нет",
            slot: null,
            kindTitle: "x",
          },
          T0,
        ),
      ).toMatchObject({ ok: true, row: { status: "rejected" } });
      // Журнал: каждое решение — действие; согласование — «согласовано».
      const acts = await database.pool.query<RowDataPacket[]>(
        "SELECT result, COUNT(*) n FROM ems_actions WHERE kind = 'absence_review' GROUP BY result ORDER BY result",
      );
      expect(acts[0].map((r) => [r.result, Number(r.n)])).toEqual([
        ["agreed", 2],
        ["approved", 3],
        ["rejected", 2],
      ]);
      expect((await listEmsAbsenceEvents(db(), a1.id)).map((e) => e.action)).toEqual([
        "create",
        "slot",
        "slot",
        "approve",
      ]);

      // №90: одобренный отпуск отменяют с причиной; отклонённый, перерыв и закончившийся — нет.
      const revoke = (id: number, at = T0) =>
        revokeEmsAbsence(
          db(),
          { id, actorId: "444444444444444444", comment: "нарушение", kindTitle: "x" },
          at,
        );
      expect(await revoke(a2.id)).toBe("status");
      expect(await revoke(a1.id, new Date(T0.getTime() + 4 * day))).toBe("status");
      expect(await revoke(a1.id, new Date(T0.getTime() + 2 * day))).toMatchObject({
        status: "cancelled",
        decidedBy: "444444444444444444",
        decisionComment: "нарушение",
      });
      expect(await revoke(a1.id)).toBe("status");
      expect((await listEmsAbsenceEvents(db(), a1.id)).at(-1)).toMatchObject({
        action: "revoke",
        comment: "нарушение",
      });
      expect(
        (await listNotifications(db(), a1.subjectId)).find((n) => n.title === `x №${a1.id}: отменено`),
      ).toMatchObject({ body: "нарушение" });
      const bre = await createEmsAbsence(
        db(),
        { ...hs, kind: "break", startsAt: T0, endsAt: new Date(T0.getTime() + H / 2), immediate: true },
        T0,
      );
      if (bre === "overlap") throw new Error("overlap");
      expect(await revoke(bre.id)).toBe("status");
    });

    it("приёмка 16–18: проект не действует до одобрения, просрочка без автовыдачи, чужие отпуска не видны", async () => {
      const H = 3_600_000;
      const issue = { rules: DEFAULT_PUNISHMENT_RULES, rulesVersion: null };
      const base = {
        subjectId: BIG,
        subjectName: "Иван",
        staticId: "123",
        department: "PM",
        track: "ordinary" as const,
        kind: "strict" as const,
        articleId: null,
        articleNumber: "3.1",
        reason: "Опоздание",
        evidence: '{"files":[],"links":[]}',
        kindTitle: "Строгий выговор",
      };
      const mine = () => listEmsPunishments(db(), { subjectId: BIG, statuses: ["active"] });
      // 16: проект среднего HAD у сотрудника не действует и не в счёте; HighStaff HAD — действует сразу.
      const draft = (await createEmsPunishment(db(), { ...base, authorId: BIG2, issue: null }, T0))!;
      expect(draft.status).toBe("pending");
      expect(await mine()).toHaveLength(0);
      const direct = (await createEmsPunishment(
        db(),
        { ...base, authorId: "111111111111111111", issue },
        T0,
      ))!;
      expect([direct.status, direct.step]).toEqual(["active", 1]);
      expect((await mine()).map((p) => p.id)).toEqual([direct.id]);
      const approved = (await decideEmsPunishment(
        db(),
        {
          id: draft.id,
          actorId: "111111111111111111",
          approve: true,
          comment: null,
          rules: DEFAULT_PUNISHMENT_RULES,
          rulesVersion: null,
          kindTitle: "x",
        },
        T1,
      ))!;
      expect([approved.status, approved.step]).toEqual(["active", 2]);
      // 17: на каждое — своя отработка; просрочка помечает оба, новых взысканий не появляется.
      for (const p of [direct, approved])
        expect(
          await createEmsPunishmentRequest(
            db(),
            { punishmentId: p.id, kind: "workoff", authorId: BIG, body: "Выплатил", evidence: "{}" },
            T1,
          ),
        ).not.toBeNull();
      const late = new Date(T1.getTime() + 49 * H);
      expect(await flagOverduePunishments(db(), late)).toBe(2);
      expect(await listEmsPunishments(db(), { subjectId: BIG })).toHaveLength(2);
      // 18: в личном кабинете — только свои периоды.
      const absence = {
        staticId: "1",
        department: "PM",
        rank: 3,
        highStaff: false,
        kind: "ic",
        reason: "Дела",
        evidence: '{"files":[],"links":[]}',
        reviewers: [],
        kindTitle: "x",
        startsAt: new Date(T0.getTime() + H),
        endsAt: new Date(T0.getTime() + 24 * H),
        immediate: false,
      };
      await createEmsAbsence(db(), { ...absence, subjectId: BIG, subjectName: "Иван" }, T0);
      await createEmsAbsence(db(), { ...absence, subjectId: BIG2, subjectName: "Пётр" }, T0);
      expect((await listEmsAbsences(db(), { subjectId: BIG }, T0)).map((a) => a.subjectId)).toEqual([BIG]);
      // Техадминистратор (№88): меняет окончание и отменяет даже прошедшее; второй раз — нечего.
      const [x] = await listEmsAbsences(db(), { subjectId: BIG }, T0);
      const admin = { id: x!.id, actorId: BIG2, kindTitle: "x" };
      const after = new Date(T0.getTime() + 48 * H);
      const ends = new Date(T0.getTime() + 2 * H);
      expect(await adminChangeEmsAbsence(db(), { ...admin, endsAt: T0 }, T0)).toBe("status");
      expect(await adminChangeEmsAbsence(db(), { ...admin, endsAt: ends }, T0)).toMatchObject({
        endsAt: ends,
      });
      expect(await adminChangeEmsAbsence(db(), { ...admin, endsAt: null }, after)).toMatchObject({
        status: "cancelled",
      });
      expect(await adminChangeEmsAbsence(db(), { ...admin, endsAt: null }, after)).toBe("status");
    });

    it("контроль работы (Д6): брифинг, запрос со сроком, ответ, бронь, решение, просрочка", async () => {
      const H = 3_600_000;
      const ORG = "333333333333333333";
      const author = { authorName: "Иван", staticId: "123", department: "PM", rank: 3 };
      const ev = '{"files":[],"links":["https://x.test/a"]}';
      // №119: брифинг на согласовании — объявление уходит после решения; отмена — сообщение в канал.
      const START = new Date(T0.getTime() + 20 * 60_000);
      const post = { channelId: "555555555555555555", message: { content: "брифинг" } };
      const briefing = {
        organizerId: ORG,
        organizerName: "Организатор",
        departments: ["PM", "DI"] as const,
        startsAt: START,
        location: "у больницы",
        note: "",
        withReport: true,
        needsApproval: true,
        approvers: [BIG2],
        announce: null,
        startsText: "s",
      };
      const b1 = await createEmsBriefing(db(), briefing, T0);
      expect(b1).toMatchObject({ status: "approval", departments: "PM,DI" });
      expect(await listNotifications(db(), BIG2)).toHaveLength(1);
      const outbox = async () =>
        (
          await database.pool.query("SELECT COUNT(*) AS n FROM ems_outbox WHERE dedupe_key LIKE 'briefing:%'")
        )[0] as [{ n: number }];
      expect(
        await decideEmsBriefing(
          db(),
          { id: b1.id, actorId: BIG2, approve: true, comment: null, announce: post },
          T0,
        ),
      ).toMatchObject({ status: "scheduled", decidedBy: BIG2 });
      expect(
        await decideEmsBriefing(
          db(),
          { id: b1.id, actorId: BIG2, approve: true, comment: null, announce: post },
          T0,
        ),
      ).toBe("status");
      expect(Number((await outbox())[0].n)).toBe(1);
      const b2 = await createEmsBriefing(db(), { ...briefing, needsApproval: false, announce: post }, T0);
      expect(b2.status).toBe("scheduled");
      expect(await cancelEmsBriefing(db(), { id: b2.id, actorId: ORG, notice: post }, T0)).toMatchObject({
        status: "cancelled",
      });
      expect(Number((await outbox())[0].n)).toBe(3);
      expect(await cancelEmsBriefing(db(), { id: b2.id, actorId: ORG, notice: post }, T0)).toBe("status");

      // Скриншоты, завершение не раньше начала; дольше 40 минут — пометка один раз.
      const media = { tablet: ["forms/a.png"], formation: ["forms/b.png"] };
      expect(await saveEmsBriefingMedia(db(), { id: b1.id, media }, T0)).toMatchObject({
        media: JSON.stringify(media),
      });
      const running = new Date(START.getTime() + 41 * 60_000);
      expect(await flagOverrunBriefings(db(), T0)).toBe(0);
      expect(await flagOverrunBriefings(db(), running)).toBe(1);
      expect(await flagOverrunBriefings(db(), running)).toBe(0);
      const finish = {
        id: b1.id,
        actorId: ORG,
        present: ["123"],
        online: ["123", "456"],
        absent: ["456"],
        media,
        report: {
          reporters: [{ id: BIG, name: "Иван", staticId: "123", department: "PM" }],
          periodFrom: new Date(START.getTime() - H),
          periodTo: START,
          dueAt: new Date(running.getTime() + 30 * 60_000),
          text: "p",
        },
        punishments: [
          {
            subjectId: BIG2,
            subjectName: "Пётр",
            staticId: "456",
            department: "PM",
            track: "ordinary" as const,
            kind: "strict" as const,
            articleId: null,
            articleNumber: "13.8",
            reason: "Неявка",
            evidence: '{"files":[],"links":[]}',
            authorId: ORG,
            issue: null,
            batchKey: `brief-${b1.id}`,
            kindTitle: "Строгий выговор",
          },
        ],
        approvers: [BIG2],
      };
      expect(await finishEmsBriefing(db(), finish, T0)).toBe("status");
      const done = await finishEmsBriefing(db(), finish, running);
      if (done === "status") throw new Error("status");
      expect(done.briefing).toMatchObject({ status: "ended", absent: "456", endedBy: ORG });
      expect(await finishEmsBriefing(db(), finish, running)).toBe("status");
      expect(await listBriefingPunishments(db(), b1.id)).toEqual([
        { id: done.punishments[0], subjectName: "Пётр", staticId: "456", status: "pending" },
      ]);
      const [request] = await listBriefingRequests(db(), b1.id);
      expect(request).toMatchObject({ subjectId: BIG, status: "open", briefingId: b1.id });
      expect((await listEmsBriefings(db(), { statuses: ["ended"] })).map((b) => b.id)).toEqual([b1.id]);

      // Отчёт после брифинга: после срока не принимается; в срок — с видом работы.
      expect(
        await answerEmsWorkRequest(
          db(),
          { ...author, authorId: BIG, requestId: request!.id, work: "ПМП", evidence: ev, workType: "fa" },
          new Date(running.getTime() + 31 * 60_000),
        ),
      ).toBe("late");
      const before0 = (await listNotifications(db(), ORG)).length;
      const brief = await answerEmsWorkRequest(
        db(),
        { ...author, authorId: BIG, requestId: request!.id, work: "ПМП", evidence: ev, workType: "fa" },
        running,
      );
      if (brief === "status" || brief === "late") throw new Error("status");
      expect(brief).toMatchObject({
        kind: "briefing",
        status: "pending",
        organizerId: ORG,
        late: false,
        workType: "fa",
      });
      expect(await listNotifications(db(), ORG)).toHaveLength(before0 + 1);

      // Бронь: взял один — второй ни взять, ни решить не может; через 30 минут — может.
      expect(await takeEmsWorkReport(db(), { id: brief.id, actorId: ORG, release: false }, T0)).toMatchObject(
        { takenBy: ORG },
      );
      expect(await takeEmsWorkReport(db(), { id: brief.id, actorId: BIG2, release: false }, T0)).toBe(
        "taken",
      );
      expect(
        await decideEmsWorkReport(db(), { id: brief.id, actorId: BIG2, approve: true, comment: null }, T0),
      ).toBe("taken");
      const later = new Date(T0.getTime() + 31 * 60_000);
      expect(
        await decideEmsWorkReport(db(), { id: brief.id, actorId: BIG2, approve: true, comment: null }, later),
      ).toMatchObject({ status: "approved", decidedBy: BIG2, takenBy: null });
      expect(
        await decideEmsWorkReport(db(), { id: brief.id, actorId: ORG, approve: false, comment: "x" }, later),
      ).toBe("status");

      // Запрос: срок 2 ч; ответ в срок; отклонённый — уведомление инициатору.
      const req = {
        subjectId: BIG,
        subjectName: "Иван",
        staticId: "123",
        department: "PM",
        initiatorId: ORG,
        initiatorName: "Организатор",
        periodFrom: new Date(T0.getTime() - H / 2),
        periodTo: T0,
        note: "",
        dueAt: new Date(T0.getTime() + 2 * H),
        periodText: "p",
        dueText: "d",
      };
      const r1 = await createEmsWorkRequest(db(), req, T0);
      expect(r1.status).toBe("open");
      expect(await workDashboard(db(), ORG, T0)).toEqual({ briefing: 0, answers: 0, waiting: 1, overdue: 0 });
      // Ответить может только тот, у кого запросили.
      expect(
        await answerEmsWorkRequest(
          db(),
          { ...author, authorId: BIG2, requestId: r1.id, work: "w", evidence: ev },
          T0,
        ),
      ).toBe("status");
      const ans = await answerEmsWorkRequest(
        db(),
        { ...author, authorId: BIG, requestId: r1.id, work: "Вызовы", evidence: ev },
        new Date(T0.getTime() + H),
      );
      if (ans === "status" || ans === "late") throw new Error("status");
      expect(ans).toMatchObject({
        kind: "request",
        requestId: r1.id,
        organizerId: ORG,
        periodFrom: req.periodFrom,
        late: false,
      });
      expect(
        await answerEmsWorkRequest(
          db(),
          { ...author, authorId: BIG, requestId: r1.id, work: "ещё", evidence: ev },
          T0,
        ),
      ).toBe("status");
      const before = (await listNotifications(db(), ORG)).length;
      expect(
        await decideEmsWorkReport(db(), { id: ans.id, actorId: BIG2, approve: false, comment: "мало" }, T0),
      ).toMatchObject({ status: "rejected", decisionComment: "мало" });
      expect(await listNotifications(db(), ORG)).toHaveLength(before + 1);

      // Без ответа: просрочка помечается один раз; ответ после срока — «Поздно»; отмена — только открытого.
      const r2 = await createEmsWorkRequest(db(), req, T0);
      const r3 = await createEmsWorkRequest(db(), req, T0);
      const late = new Date(T0.getTime() + 3 * H);
      expect(await flagOverdueWorkRequests(db(), T0)).toBe(0);
      expect(await flagOverdueWorkRequests(db(), late)).toBe(2);
      expect(await flagOverdueWorkRequests(db(), late)).toBe(0);
      expect(await listEmsWorkRequests(db(), { phase: "overdue" }, late)).toHaveLength(2);
      const lateAns = await answerEmsWorkRequest(
        db(),
        { ...author, authorId: BIG, requestId: r2.id, work: "w", evidence: ev },
        late,
      );
      expect(lateAns).toMatchObject({ late: true });
      expect(await cancelEmsWorkRequest(db(), { id: r2.id, actorId: ORG }, late)).toBe("status");
      expect(await cancelEmsWorkRequest(db(), { id: r3.id, actorId: ORG }, late)).toMatchObject({
        status: "cancelled",
        cancelledBy: ORG,
      });
      expect(
        (await listEmsWorkReports(db(), { organizerId: ORG, status: "pending" })).map((r) => r.id),
      ).toEqual([(lateAns as { id: number }).id]);

      // Журнал: три запроса и два решения проверяющего.
      const acts = await database.pool.query<RowDataPacket[]>(
        "SELECT kind, result, COUNT(*) n FROM ems_actions WHERE kind LIKE 'work%' GROUP BY kind, result ORDER BY kind, result",
      );
      expect(acts[0].map((r) => [r.kind, r.result, Number(r.n)])).toEqual([
        ["work_request", "requested", 3],
        ["work_review", "approved", 1],
        ["work_review", "rejected", 1],
      ]);
    });

    it("экзамены (этап 10): запись, повтор, взять, назначить, напоминание, результат, предел попыток", async () => {
      const M = 60_000;
      const rules = { exams: [{ id: "pmp", title: "ПМП" }], attempts: 1, note: "" };
      const who = { subjectName: "Иван", staticId: "123", subjectDepartment: "PM", rank: 3 };
      const signup = (subjectId: string, at = T0) =>
        createEmsExam(
          db(),
          {
            ...who,
            subjectId,
            kind: "exam",
            department: "PM",
            examKey: "pmp",
            examTitle: "ПМП",
            note: "",
            rules,
          },
          at,
        );
      const e1 = await signup(BIG);
      if (typeof e1 === "string") throw new Error(e1);
      expect(e1.status).toBe("pending");
      // Вторая запись на тот же открытый экзамен — нельзя.
      expect(await signup(BIG)).toMatch(/уже записаны/);
      const examiner = "333333333333333333";
      const other = "444444444444444444";
      expect(
        await takeEmsExam(db(), { id: e1.id, actorId: examiner, actorName: "Экз", release: false }, T0),
      ).toMatchObject({
        examinerId: examiner,
        status: "pending",
      });
      expect(
        await takeEmsExam(db(), { id: e1.id, actorId: other, actorName: "Др", release: false }, T0),
      ).toBe("taken");
      const at = new Date(T0.getTime() + 60 * M);
      const sched = (actorId: string) =>
        scheduleEmsExam(
          db(),
          {
            id: e1.id,
            actorId,
            actorName: "Экз",
            scheduledAt: at,
            channelId: "555555555555555555",
            channelName: "Экзамены",
            whenText: "x",
            whereText: "y",
          },
          T0,
        );
      expect(await sched(other)).toBe("taken");
      expect(await sched(examiner)).toMatchObject({ status: "scheduled", channelName: "Экзамены" });
      expect(await examDashboard(db(), ["PM"], examiner)).toEqual({
        free: 0,
        mine: 0,
        mineScheduled: 1,
        scheduled: 1,
      });
      // Напоминание — за 15 минут и один раз.
      expect(await remindEmsExams(db(), new Date(at.getTime() - 20 * M))).toBe(0);
      expect(await remindEmsExams(db(), new Date(at.getTime() - 10 * M))).toBe(1);
      expect(await remindEmsExams(db(), new Date(at.getTime() - 5 * M))).toBe(0);
      // Старший снимает экзаменатора: назначение сбрасывается.
      expect(
        await takeEmsExam(
          db(),
          { id: e1.id, actorId: other, actorName: "Др", release: true, force: true },
          T0,
        ),
      ).toMatchObject({ status: "pending", examinerId: null, scheduledAt: null });
      // Результат без «взять» — экзаменатор закрепляется сам; повторно — нельзя.
      const failed = await resultEmsExam(
        db(),
        { id: e1.id, actorId: examiner, actorName: "Экз", passed: false, comment: "Не знал", evidence: "{}" },
        T1,
      );
      expect(failed).toMatchObject({ status: "failed", examinerId: examiner, resultComment: "Не знал" });
      expect(
        await resultEmsExam(
          db(),
          { id: e1.id, actorId: examiner, actorName: "Экз", passed: true, comment: "", evidence: "{}" },
          T1,
        ),
      ).toBe("status");
      // Предел попыток (1): снова записаться нельзя. Отменённая запись попыткой не считается.
      expect(await signup(BIG, T1)).toMatch(/Попытки закончились/);
      const e2 = await signup(BIG2, T1);
      if (typeof e2 === "string") throw new Error(e2);
      expect(await cancelEmsExam(db(), { id: e2.id, actorId: BIG2, comment: null }, T1)).toMatchObject({
        status: "cancelled",
      });
      expect(await cancelEmsExam(db(), { id: e2.id, actorId: BIG2, comment: null }, T1)).toBe("status");
      expect(typeof (await signup(BIG2, T1))).not.toBe("string");
      // Вкладки и журнал: результат — действие экзаменатора.
      expect((await listEmsExams(db(), { departments: ["PM"], tab: "done" })).map((e) => e.id)).toEqual([
        e1.id,
      ]);
      expect(await listEmsExams(db(), { departments: ["PSID"], tab: "done" })).toHaveLength(0);
      expect(
        (await listEmsActions(db(), examiner, { from: T0, to: new Date(T1.getTime() + 1) })).map((a) => [
          a.kind,
          a.result,
        ]),
      ).toEqual([["exam_result", "failed"]]);
      const notes = await database.pool.query<RowDataPacket[]>(
        "SELECT recipient_id, reminder FROM site_notifications WHERE title LIKE 'Экзамен «ПМП»%' ORDER BY id",
      );
      expect(notes[0].map((r) => [String(r.recipient_id), r.reminder])).toEqual([
        [BIG, "mine_forms"], // назначено время
        [BIG, "calendar"], // напоминание
        [examiner, "calendar"],
        [BIG, "mine_forms"], // время отменено
        [BIG, "mine_forms"], // не сдан
      ]);
    });

    it("проверки PSID (этап 10): график, пост с ролью, напоминание, результат, смена ответственного", async () => {
      const M = 60_000;
      const H = 60 * M;
      const ROLE = "666666666666666666";
      const CH = "777777777777777777";
      await addEmsRoleMapping(
        db(),
        { discordRoleId: ROLE, siteRole: "department", department: "PSID", roleName: "PSID" },
        null,
      );
      await saveEmsNorms(
        db(),
        {
          scope: "PSIDCHK",
          base: 0,
          data: JSON.stringify({
            factions: ["LSPD", "FIB"],
            channelId: CH,
            mentionRole: true,
            remindMinutes: 30,
            note: "",
          }),
          authorId: BIG2,
        },
        T0,
      );
      // Приёмка 19: график сначала пуст.
      expect(await listEmsPsidSlots(db())).toEqual([]);
      // T0 — пятница 13:00 МСК; проверка — пятница 18:00 МСК (15:00 UTC).
      const draft = { weekday: 5, minute: 18 * 60, faction: "LSPD", responsibleId: BIG, note: "" };
      const slot = await saveEmsPsidSlot(db(), { draft, responsibleName: "Томас", actorId: BIG2 }, T0);
      if (typeof slot === "string") throw new Error(slot);
      const at = new Date("2026-12-04T15:00:00.000Z");
      const week = new Date("2026-11-29T21:00:00.000Z");
      expect(
        (await listPsidOccurrences(db(), week, new Date(week.getTime() + 7 * 24 * H))).map((o) => [
          o.slot.id,
          o.at,
        ]),
      ).toEqual([[slot.id, at]]);
      const [posts] = await database.pool.query<RowDataPacket[]>(
        "SELECT target, payload FROM ems_outbox WHERE kind = 'channel' ORDER BY id",
      );
      expect(posts.map((p) => String(p.target))).toEqual([CH]);
      expect(JSON.parse(posts[0]!.payload)).toMatchObject({ content: `<@&${ROLE}>`, mentionRoles: [ROLE] });
      // Без изменений — «same»; только заметка — та же запись.
      expect(
        await saveEmsPsidSlot(db(), { id: slot.id, draft, responsibleName: "Томас", actorId: BIG2 }, T0),
      ).toBe("same");
      expect(
        await saveEmsPsidSlot(
          db(),
          { id: slot.id, draft: { ...draft, note: "Пост у мэрии" }, responsibleName: "Томас", actorId: BIG2 },
          T0,
        ),
      ).toMatchObject({ id: slot.id, note: "Пост у мэрии" });
      // Напоминание — за 30 минут и один раз: ответственному и в канал.
      expect(await remindEmsPsidChecks(db(), new Date(at.getTime() - 40 * M))).toBe(0);
      expect(await remindEmsPsidChecks(db(), new Date(at.getTime() - 20 * M))).toBe(1);
      expect(await remindEmsPsidChecks(db(), new Date(at.getTime() - 10 * M))).toBe(0);
      // Результат: раз существовал, повтор — нельзя, неверное время — нет такого раза.
      const after = new Date(at.getTime() + H);
      const rec = (when: Date, conducted = true) =>
        recordEmsPsidCheck(
          db(),
          {
            slotId: slot.id,
            at: when,
            conducted,
            participants: [{ id: BIG2, name: "Артур" }],
            evidence: '{"files":[],"links":["https://x.y"]}',
            comment: "",
            authorId: BIG,
            authorName: "Томас",
          },
          after,
        );
      expect(await rec(new Date(at.getTime() + M))).toBe("missing");
      expect(await rec(at)).toMatchObject({ conducted: true, faction: "LSPD", responsibleId: BIG });
      expect(await rec(at, false)).toBe("exists");
      expect(await listPendingPsidChecks(db(), after)).toEqual([]);
      expect(
        (await listEmsActions(db(), BIG, { from: T0, to: new Date(after.getTime() + 1) })).map((a) => [
          a.kind,
          a.result,
        ]),
      ).toEqual([["psid_check", "conducted"]]);
      // Смена ответственного — новая запись; прошлый раз остаётся за старой, будущие — за новой.
      const T2 = new Date("2026-12-05T10:00:00.000Z");
      const moved = await saveEmsPsidSlot(
        db(),
        { id: slot.id, draft: { ...draft, responsibleId: BIG2 }, responsibleName: "Артур", actorId: BIG2 },
        T2,
      );
      if (typeof moved === "string") throw new Error(moved);
      expect(moved.id).not.toBe(slot.id);
      expect((await listEmsPsidSlots(db())).map((s) => s.id)).toEqual([moved.id]);
      const next = new Date(at.getTime() + 7 * 24 * H);
      expect(
        (
          await listPsidOccurrences(
            db(),
            new Date(week.getTime() + 7 * 24 * H),
            new Date(week.getTime() + 14 * 24 * H),
          )
        ).map((o) => [o.slot.id, o.at]),
      ).toEqual([[moved.id, next]]);
      expect((await listPendingPsidChecks(db(), new Date(next.getTime() + H))).map((o) => o.slot.id)).toEqual(
        [moved.id],
      );
      const [offs] = await database.pool.query<RowDataPacket[]>(
        "SELECT recipient_id FROM site_notifications WHERE title LIKE 'Вы больше не ответственный%'",
      );
      expect(offs.map((r) => String(r.recipient_id))).toEqual([BIG]);
      // Удаление: убранной проверки нет в графике, повтор — «missing».
      expect(await deleteEmsPsidSlot(db(), { id: moved.id, actorId: BIG2 }, T2)).toMatchObject({
        id: moved.id,
      });
      expect(await deleteEmsPsidSlot(db(), { id: moved.id, actorId: BIG2 }, T2)).toBe("missing");
      expect(await listEmsPsidSlots(db())).toEqual([]);
    });

    it("дежурства (этап 10): одно открытое, завершение, автозакрытие, исправление без накладок", async () => {
      const H = 3_600_000;
      const who = {
        userName: "Томас",
        department: "PM",
        hospital: "elsh" as const,
        kind: "hospital" as const,
      };
      const d1 = await startEmsDuty(db(), { ...who, userId: BIG }, T0);
      if (typeof d1 === "string") throw new Error(d1);
      // Второе открытое у того же человека — нельзя; у другого — можно.
      expect(await startEmsDuty(db(), { ...who, userId: BIG, hospital: "sandy" }, T0)).toBe("open");
      const d2 = await startEmsDuty(db(), { ...who, userId: BIG2, hospital: "paleto", kind: "fa" }, T0);
      if (typeof d2 === "string") throw new Error(d2);
      expect((await listOpenEmsDuties(db())).map((d) => d.userId).sort()).toEqual([BIG, BIG2].sort());
      // Завершить: открытого больше нет, можно начать новое.
      expect(await endEmsDuty(db(), BIG, new Date(T0.getTime() + 2 * H))).toMatchObject({ id: d1.id });
      expect(await endEmsDuty(db(), BIG, new Date(T0.getTime() + 2 * H))).toBe("none");
      // Автозакрытие через 6 часов (по умолчанию): закрыт концом «начало + 6 ч» с пометкой и уведомлением.
      expect(await closeStaleEmsDuties(db(), new Date(T0.getTime() + 5 * H))).toBe(0);
      expect(await closeStaleEmsDuties(db(), new Date(T0.getTime() + 7 * H))).toBe(1);
      expect(await closeStaleEmsDuties(db(), new Date(T0.getTime() + 8 * H))).toBe(0);
      const [auto] = await database.pool.query<RowDataPacket[]>(
        "SELECT ended_at, auto_closed, open_user_id FROM ems_duties WHERE id = ?",
        [d2.id],
      );
      expect(auto[0]).toMatchObject({ auto_closed: 1, open_user_id: null });
      expect((await getEmsDuty(db(), d2.id))?.endedAt?.getTime()).toBe(T0.getTime() + 6 * H);
      // Часы в окне.
      const window = { start: T0, end: new Date(T0.getTime() + 24 * H) };
      expect(await emsDutyMinutes(db(), BIG, window)).toBe(120);
      // Исправление: накладка с другим своим дежурством — нельзя; иначе — время и пометка.
      const d3 = await startEmsDuty(db(), { ...who, userId: BIG }, new Date(T0.getTime() + 3 * H));
      if (typeof d3 === "string") throw new Error(d3);
      const fix = (startedAt: Date, endedAt: Date) =>
        fixEmsDuty(
          db(),
          { id: d3.id, startedAt, endedAt, reason: "забыл", actorId: BIG2, actorName: "Артур" },
          T1,
        );
      expect(await fix(new Date(T0.getTime() + H), new Date(T0.getTime() + 4 * H))).toBe("overlap");
      expect(await fix(new Date(T0.getTime() + 3 * H), new Date(T0.getTime() + 4 * H))).toMatchObject({
        openUserId: null,
        editedBy: BIG2,
        editReason: "забыл",
      });
      expect(await emsDutyMinutes(db(), BIG, window)).toBe(180);
    });

    it("квалификация «Терапевт» (этап 10): выдача, повтор, отзыв, снова выдача", async () => {
      const grant = () =>
        grantEmsQualification(
          db(),
          {
            qualification: "therapist",
            userId: BIG,
            userName: "Томас",
            link: "",
            comment: "",
            actorId: BIG2,
          },
          T0,
        );
      const q = await grant();
      if (typeof q === "string") throw new Error(q);
      expect(await grant()).toBe("active");
      expect(
        await revokeEmsQualification(db(), { id: q.id, actorId: BIG2, reason: "Нарушение" }, T1),
      ).toMatchObject({
        activeUserId: null,
        revokeReason: "Нарушение",
      });
      expect(await revokeEmsQualification(db(), { id: q.id, actorId: BIG2, reason: "x" }, T1)).toBe(
        "missing",
      );
      expect(typeof (await grant())).not.toBe("string");
      expect(await listEmsQualifications(db(), "therapist", { active: true })).toHaveLength(1);
      expect(await listEmsQualifications(db(), "therapist")).toHaveLength(2);
      const [notes] = await database.pool.query<RowDataPacket[]>(
        "SELECT title FROM site_notifications WHERE recipient_id = ? ORDER BY id",
        [BIG],
      );
      expect(notes.map((n) => n.title)).toEqual([
        "Вам выдана квалификация «Терапевт»",
        "Квалификация «Терапевт» отозвана",
        "Вам выдана квалификация «Терапевт»",
      ]);
    });

    it("кадровые действия (Д5): очередь, исполнение перевода один раз, зачёт помощи, вакансии", async () => {
      const staffForm = async (slug: string, staffKind: string) =>
        (await createPublishedEmsForm(
          db(),
          { ...settings, slug, rightsObject: "staff", reportKind: null, staffKind },
          draft,
          BIG,
          T0,
        ))!;
      const submit = async (formId: number, key: string, extra: Record<string, unknown>) =>
        (
          await createEmsSubmission(
            db(),
            {
              formId,
              formVersion: 1,
              authorId: BIG,
              authorName: "Томас",
              staticId: null,
              answers: { a: "x" },
              mediaKeys: [],
              submitKey: key,
              parentId: null,
              channelId: null,
              embed: () => ({}),
              ...extra,
            },
            T0,
          )
        ).id;
      const transferForm = await staffForm("transfer", "transfer");
      const helpForm = await staffForm("hs-help", "hs_help");
      const t = await submit(transferForm, "st1", { department: "DI" });
      const h = await submit(helpForm, "st2", { department: "HAD", subjectId: BIG2, subjectName: "Артур" });
      const queue = await listStaffSubmissions(db(), ["pending"]);
      expect(queue.map((q) => [q.s.id, q.form.staffKind, q.s.department])).toEqual([
        [h, "hs_help", "HAD"],
        [t, "transfer", "DI"],
      ]);
      expect(queue[0]!.s).toMatchObject({ subjectId: BIG2, subjectName: "Артур" });

      // Перевод одобрен → ждёт исполнения; исполняется один раз.
      const REV = "300000000000000003";
      const decide = (id: number, extra = {}) =>
        changeEmsSubmission(
          db(),
          { id, actorId: REV, action: "take", from: "pending", to: "taken" },
          T1,
        ).then(() =>
          changeEmsSubmission(
            db(),
            { id, actorId: REV, action: "approve", from: "taken", to: "approved", reviewerId: REV, ...extra },
            T1,
          ),
        );
      expect(await decide(t)).toBe(true);
      expect((await listUnexecutedStaff(db())).map((q) => q.s.id)).toEqual([t]);
      const event = {
        kind: "transfer" as const,
        userId: BIG,
        userName: "Томас",
        departmentFrom: "PM",
        departmentTo: "DI",
        position: null,
        submissionId: t,
        auditLink: "https://discord.com/channels/1/2/3",
        note: "",
        actorId: REV,
      };
      expect(await recordStaffEvent(db(), event, T1)).toMatchObject({ kind: "transfer", submissionId: t });
      expect(await recordStaffEvent(db(), event, T1)).toBe("done");
      expect(await listUnexecutedStaff(db())).toEqual([]);
      // Назначение без заявки — сколько угодно записей.
      const appoint = {
        ...event,
        kind: "appoint" as const,
        position: "instructor" as const,
        submissionId: null,
      };
      expect(typeof (await recordStaffEvent(db(), appoint, T1))).toBe("object");
      expect(typeof (await recordStaffEvent(db(), appoint, T1))).toBe("object");

      // Интерн на 3 ранге — перевод в PM без заявления (№71): один раз, и после смены роли на PM.
      const PM_HS = "300000000000000072";
      const IN3 = "300000000000000071";
      const raise = (rank: number, from: number | null, at: Date) =>
        setEmsRank(
          db(),
          { discordId: IN3, rank, expectedFrom: from, auditUrl: "https://a.test/1", department: "IN" },
          PM_HS,
          at,
        );
      const scope = { interns: [IN3], moved: [] as string[], since: T0 };
      const moved = { interns: [] as string[], moved: [IN3], since: T0 };
      await raise(2, null, T0);
      expect(await listInternTransfers(db(), scope)).toEqual([]);
      await raise(3, 2, T0);
      expect(await listInternTransfers(db(), scope)).toMatchObject([
        { userId: IN3, auditUrl: "https://a.test/1" },
      ]);
      expect(await listInternTransfers(db(), moved)).toHaveLength(1);
      expect(await listInternTransfers(db(), { ...moved, since: new Date(T0.getTime() + 60_000) })).toEqual(
        [],
      );
      const intern = {
        userId: IN3,
        userName: "Интерн",
        auditLink: "https://a.test/2",
        note: "",
        actorId: PM_HS,
      };
      const twice = await Promise.all([
        recordInternTransfer(db(), intern, scope, T1),
        recordInternTransfer(db(), intern, scope, T1),
      ]);
      expect(twice.filter((x) => x === "done")).toHaveLength(1);
      expect(twice.find((x) => x !== "done")).toMatchObject({ departmentFrom: "IN", departmentTo: "PM" });
      expect(await listInternTransfers(db(), scope)).toEqual([]);

      // Помощь СС: одобрение засчитывается помогавшему, смена решения на отказ — снимает.
      const credit = {
        actorId: BIG2,
        kind: "hs_help",
        summary: "Помощь",
        link: null,
        department: "HAD",
        subjectId: BIG,
      };
      expect(await decide(h, { credit })).toBe(true);
      const helped = async () =>
        (
          await database.pool.query<RowDataPacket[]>(
            "SELECT cancelled_at FROM ems_actions WHERE actor_id = ? AND kind = 'hs_help'",
            [BIG2],
          )
        )[0];
      expect(await helped()).toEqual([{ cancelled_at: null }]);
      expect(
        await changeEmsSubmission(
          db(),
          {
            id: h,
            actorId: "300000000000000004",
            action: "override",
            from: "approved",
            to: "rejected",
            comment: "нет",
            credit,
          },
          T1,
        ),
      ).toBe(true);
      expect((await helped())[0]!.cancelled_at).not.toBeNull();

      // №69: помощь принимается сразу при подаче и засчитывается помогавшему.
      const thanks = await submit(helpForm, "st3", {
        department: "HAD",
        subjectId: BIG2,
        subjectName: "Артур",
        accepted: () => credit,
      });
      expect((await listStaffSubmissions(db(), ["approved"], 20, "hs_help")).map((q) => q.s.id)).toEqual([
        thanks,
      ]);
      expect((await helped()).map((x) => x.cancelled_at === null)).toEqual([false, true]);
      const [kinds] = await database.pool.query<RowDataPacket[]>(
        "SELECT kind, result FROM ems_actions WHERE actor_id = ? ORDER BY id",
        [REV],
      );
      expect(kinds.map((k) => `${k.kind}:${k.result}`)).toEqual([
        "staff_event:transfer",
        "staff_event:appoint",
        "staff_event:appoint",
      ]);

      // Вакансии: открыть, закрыть один раз.
      const v = await createEmsVacancy(
        db(),
        { department: "PM", title: "Инструктор", description: "", actorId: BIG },
        T0,
      );
      expect(await listEmsVacancies(db(), { open: true })).toHaveLength(1);
      expect(await closeEmsVacancy(db(), v.id, BIG, T1)).toMatchObject({ closedBy: BIG });
      expect(await closeEmsVacancy(db(), v.id, BIG, T1)).toBe("missing");
      expect(await listEmsVacancies(db(), { open: true })).toEqual([]);
    });

    it("журнал служебных действий (§9.6): решение, новый круг, изменение решения, смена ранга", async () => {
      const formId = await publishedForm();
      const { id } = await createEmsSubmission(
        db(),
        {
          formId,
          formVersion: 1,
          authorId: BIG,
          authorName: "Автор",
          staticId: null,
          answers: { a: "x" },
          mediaKeys: [],
          submitKey: "act1",
          parentId: null,
          channelId: null,
          embed: () => ({}),
        },
        T0,
      );
      const log = { kind: "report_review", summary: "Отчёт", link: "/x", department: "PM", subjectId: BIG };
      const step = (
        actorId: string,
        action: "take" | "return" | "resubmit" | "reject" | "override",
        from: string,
        to: string,
        extra = {},
      ) => changeEmsSubmission(db(), { id, actorId, action, from, to, log, ...extra } as never, T1);
      expect(await step(BIG2, "take", "pending", "taken")).toBe(true);
      expect(
        await step(BIG2, "return", "taken", "revision", { reviewerId: BIG2, comment: "доработай" }),
      ).toBe(true);
      expect(await step(BIG, "resubmit", "revision", "taken", { authorId: BIG })).toBe(true);
      expect(await step(BIG2, "reject", "taken", "rejected", { reviewerId: BIG2, comment: "нет" })).toBe(
        true,
      );
      const period = { from: T0, to: new Date(T1.getTime() + 1000) };
      let mine = await listEmsActions(db(), BIG2, period);
      // Возврат и отказ — разные круги: два действия; взятие и доработка автора — не действия.
      expect(mine.map((a) => [a.kind, a.objectKey, a.result]).sort()).toEqual([
        ["report_review", `submission:${id}:0`, "revision"],
        ["report_review", `submission:${id}:1`, "rejected"],
      ]);
      expect(await listEmsActions(db(), BIG, period)).toEqual([]);

      // Старший меняет решение: отказ проверяющего отменён, у старшего — своё действие; повтор не дублирует.
      const boss = "111111111111111111";
      expect(await step(boss, "override", "rejected", "approved", { comment: "ошибка" })).toBe(true);
      expect(await step(boss, "override", "approved", "rejected", { comment: "всё же нет" })).toBe(true);
      mine = await listEmsActions(db(), BIG2, period);
      const rejected = mine.find((a) => a.result === "rejected")!;
      expect([rejected.cancelledBy, rejected.cancelReason]).toEqual([boss, "ошибка"]);
      expect(mine.find((a) => a.result === "revision")!.cancelledAt).toBeNull();
      const bossActs = await listEmsActions(db(), boss, period);
      expect(bossActs.map((a) => [a.kind, a.result, a.cancelledAt])).toEqual([
        ["decision_override", "approved", null],
      ]);

      // Смена ранга: выдача — назначение, повышение — исполнение повышения.
      await setEmsRank(db(), { discordId: BIG, rank: 3, expectedFrom: null, auditUrl: null }, BIG2, T1);
      await setEmsRank(
        db(),
        {
          discordId: BIG,
          rank: 4,
          expectedFrom: 3,
          auditUrl: "https://discord.com/x",
          subjectName: "Автор",
          department: "PM",
        },
        BIG2,
        T1,
      );
      const ranks = (await listEmsActions(db(), BIG2, period)).filter((a) => a.objectKey.startsWith("rank:"));
      expect(ranks.map((a) => [a.kind, a.result, a.summary, a.department]).sort()).toEqual([
        ["rank_assign", "grant", "выдан ранг 3", ""],
        ["rank_promote", "up", "Автор: ранг 3 → 4", "PM"],
      ]);
    });

    it("нормативы (Ж4): версии, конфликт правок, версия в заявке", async () => {
      expect(await getEmsNorms(db(), "PM")).toBeNull();
      expect(await saveEmsNorms(db(), { scope: "PM", base: 0, data: '{"v":1}', authorId: BIG }, T0)).toBe(1);
      expect(
        await saveEmsNorms(db(), { scope: "PM", base: 0, data: '{"v":2}', authorId: BIG2 }, T1),
      ).toBeNull();
      expect(await saveEmsNorms(db(), { scope: "PM", base: 1, data: '{"v":2}', authorId: BIG2 }, T1)).toBe(2);
      expect(await saveEmsNorms(db(), { scope: "", base: 0, data: "{}", authorId: BIG }, T1)).toBe(1);
      expect((await getEmsNorms(db(), "PM"))!.data).toBe('{"v":2}');
      expect((await getEmsNormsVersion(db(), "PM", 1))!.data).toBe('{"v":1}');
      expect((await listEmsNormsVersions(db(), "PM")).map((v) => [v.version, v.authorId])).toEqual([
        [2, BIG2],
        [1, BIG],
      ]);
      const formId = await publishedForm();
      const { id } = await createEmsSubmission(
        db(),
        {
          formId,
          formVersion: 1,
          authorId: BIG,
          authorName: null,
          staticId: null,
          answers: { a: "x" },
          mediaKeys: [],
          submitKey: "n1",
          parentId: null,
          channelId: null,
          embed: () => ({}),
          normsVersion: 2,
        },
        T1,
      );
      expect((await getEmsSubmission(db(), id))!.normsVersion).toBe(2);
    });
  });
  describe("публичный EMS (этап 6)", () => {
    const art = (number: string, body = "Текст") => ({ number, title: "", body });

    it("устав: главы, статьи, номера уникальны, правка с прошлой редакцией и защитой от затирания", async () => {
      const ch1 = (await createCharterChapter(db(), { number: 1, title: "Общее" }, BIG, T0))!;
      expect(await createCharterChapter(db(), { number: 1, title: "Ещё" }, BIG, T0)).toBeNull();
      const a = await createCharterArticle(db(), ch1, art("1.2"), BIG, T0);
      const b = await createCharterArticle(db(), ch1, art("1.10"), BIG, T0);
      await createCharterArticle(db(), ch1, art("1.1"), BIG, T0);
      expect(await createCharterArticle(db(), ch1, art("1.2"), BIG, T0)).toEqual({
        ok: false,
        reason: "duplicate",
      });
      expect(a.ok && b.ok).toBe(true);
      if (!a.ok) return;
      expect((await listCharter(db())).articles.map((x) => x.number)).toEqual(["1.1", "1.2", "1.10"]);

      expect(await updateCharterArticle(db(), a.id, art("1.2", "Новый"), 1, BIG2, T1)).toEqual({
        ok: true,
        id: a.id,
        version: 2,
      });
      expect(await updateCharterArticle(db(), a.id, art("1.2", "Чужой"), 1, BIG, T1)).toEqual({
        ok: false,
        reason: "conflict",
      });
      expect(await updateCharterArticle(db(), a.id, art("1.1", "Новый"), 2, BIG, T1)).toEqual({
        ok: false,
        reason: "duplicate",
      });
      expect(await updateCharterArticle(db(), a.id, art("1.2", "Новый"), 2, BIG, T1)).toMatchObject({
        version: 2,
      });
      expect((await getCharterArticleVersion(db(), a.id, 1))!.body).toBe("Текст");
      expect((await getCharterArticleVersion(db(), a.id, 2))!.body).toBe("Новый");

      expect(await deleteCharterArticle(db(), a.id, BIG, T1)).toBe(true);
      expect((await listCharter(db())).articles.map((x) => x.number)).toEqual(["1.1", "1.10"]);
      expect((await createCharterArticle(db(), ch1, art("1.2"), BIG, T1)).ok).toBe(true);
      expect(await deleteCharterChapter(db(), ch1, BIG, T1)).toBe(true);
      expect(await listCharter(db())).toEqual({ chapters: [], articles: [] });
    });

    it("устав: загрузка текста — новые, изменённые и убранные статьи", async () => {
      const load = (
        chapters: { number: number; title: string; articles: ReturnType<typeof art>[] }[],
        at = T0,
      ) => importCharter(db(), { chapters, skipped: [] }, BIG, at);
      const first = [{ number: 1, title: "Общее", articles: [art("1.1"), art("1.2")] }];
      expect(await load(first)).toEqual({ added: ["1.1", "1.2"], changed: [], removed: [], same: 0 });
      expect(await load(first)).toEqual({ added: [], changed: [], removed: [], same: 2 });
      const before = (await listCharter(db())).articles[0]!;
      expect(
        await load(
          [
            { number: 1, title: "Положения", articles: [art("1.1", "Новый"), art("1.3")] },
            { number: 2, title: "Права", articles: [art("2.1")] },
          ],
          T1,
        ),
      ).toEqual({ added: ["1.3", "2.1"], changed: ["1.1"], removed: ["1.2"], same: 0 });
      const { chapters, articles } = await listCharter(db());
      expect(chapters.map((c) => c.title)).toEqual(["Положения", "Права"]);
      expect(articles.map((a) => a.number)).toEqual(["1.1", "1.3", "2.1"]);
      expect(articles[0]).toMatchObject({ id: before.id, version: 2, body: "Новый" });
      expect((await getCharterArticleVersion(db(), before.id, 1))!.body).toBe("Текст");
      await load(first, T1);
      expect((await listCharter(db())).chapters.map((c) => c.number)).toEqual([1]);
    });

    it("шпаргалки: только свои, пометка изменённой статьи, заметки и порядок", async () => {
      const ch = (await createCharterChapter(db(), { number: 2, title: "Права" }, BIG, T0))!;
      const a1 = await createCharterArticle(db(), ch, art("2.1"), BIG, T0);
      const a2 = await createCharterArticle(db(), ch, art("2.2"), BIG, T0);
      if (!a1.ok || !a2.ok) throw new Error("статьи");
      const sheet = (await createCheatsheet(db(), BIG, "Смена", T0))!;
      expect(await addCheatsheetItem(db(), BIG2, sheet, a1.id, T0)).toBe("missing");
      expect(await addCheatsheetItem(db(), BIG, sheet, a1.id, T0)).toBe("ok");
      expect(await addCheatsheetItem(db(), BIG, sheet, a1.id, T0)).toBe("ok");
      expect(await addCheatsheetItem(db(), BIG, sheet, a2.id, T0)).toBe("ok");
      expect(await saveCheatsheetNote(db(), BIG2, sheet, a1.id, "чужая")).toBe(false);
      expect(await saveCheatsheetNote(db(), BIG, sheet, a1.id, "важно")).toBe(true);
      expect(await reorderCheatsheetItems(db(), BIG, sheet, [a2.id, a1.id])).toBe(true);

      await updateCharterArticle(db(), a1.id, art("2.1", "Изменено"), 1, BIG, T1);
      await deleteCharterArticle(db(), a2.id, BIG, T1);
      let [s] = await listCheatsheets(db(), BIG);
      expect(s!.items.map((i) => [i.number, i.note, i.seenVersion, i.version, i.deleted])).toEqual([
        ["2.2", "", 1, 1, true],
        ["2.1", "важно", 1, 2, false],
      ]);
      expect(await markCheatsheetItemSeen(db(), BIG, sheet, a1.id)).toBe(true);
      [s] = await listCheatsheets(db(), BIG);
      expect(s!.items[1]!.seenVersion).toBe(2);
      expect(await listCheatsheets(db(), BIG2)).toEqual([]);
      expect(await deleteCheatsheet(db(), BIG2, sheet)).toBe(false);
      expect(await deleteCheatsheet(db(), BIG, sheet)).toBe(true);
      expect(await listCheatsheets(db(), BIG)).toEqual([]);
    });

    it("прейскурант: не больше пяти главных цен, пустую категорию можно удалить", async () => {
      const cat = await createPriceCategory(db(), "Лечение", BIG, T0);
      const item = (n: number, featured = true) => ({
        categoryId: cat,
        title: `Услуга ${n}`,
        description: "",
        price: n * 100,
        featured,
        imageKey: n === 1 ? "site/0123456789abcdef01234567.png" : null,
      });
      const ids: number[] = [];
      for (let n = 1; n <= 5; n++) {
        const r = await savePrice(db(), null, item(n), BIG, T0);
        if (r.ok) ids.push(r.id);
      }
      expect(await savePrice(db(), null, item(6), BIG, T0)).toEqual({ ok: false, reason: "featured-full" });
      expect((await savePrice(db(), ids[0]!, { ...item(1), price: 150 }, BIG, T1)).ok).toBe(true);
      expect((await savePrice(db(), null, item(6, false), BIG, T0)).ok).toBe(true);
      expect((await listFeaturedPrices(db())).map((p) => p.price)).toEqual([150, 200, 300, 400, 500]);
      expect(await deletePriceCategory(db(), cat, BIG, T1)).toBe("not-empty");
      expect(await deletePrice(db(), ids[0]!, BIG, T1)).toEqual({
        imageKey: "site/0123456789abcdef01234567.png",
      });
      expect(await savePrice(db(), null, { ...item(7), categoryId: 999 }, BIG, T1)).toEqual({
        ok: false,
        reason: "missing",
      });
    });
  });
  describe("ранги", () => {
    it("выдать, сменить, конфликт и повтор; история и журнал", async () => {
      expect(await getEmsRank(db(), BIG2)).toBeNull();
      expect(
        await setEmsRank(db(), { discordId: BIG2, rank: 2, expectedFrom: null, auditUrl: null }, BIG, T0),
      ).toEqual({ ok: true });
      expect(
        await setEmsRank(db(), { discordId: BIG2, rank: 3, expectedFrom: null, auditUrl: null }, BIG, T1),
      ).toEqual({ ok: false, reason: "conflict" });
      expect(
        await setEmsRank(
          db(),
          { discordId: BIG2, rank: 2, expectedFrom: 2, auditUrl: "https://a/1" },
          BIG,
          T1,
        ),
      ).toEqual({ ok: false, reason: "same" });
      expect(
        await setEmsRank(
          db(),
          { discordId: BIG2, rank: 3, expectedFrom: 2, auditUrl: "https://a/1" },
          BIG,
          T1,
        ),
      ).toEqual({ ok: true });
      expect(await getEmsRank(db(), BIG2)).toBe(3);
      // Второе повышение за сутки МСК — нет (№78).
      expect(
        await setEmsRank(
          db(),
          { discordId: BIG2, rank: 4, expectedFrom: 3, auditUrl: "https://a/2" },
          BIG,
          T1,
        ),
      ).toEqual({ ok: false, reason: "daily" });
      expect(await getEmsRanks(db(), [BIG, BIG2])).toEqual(new Map([[BIG2, 3]]));
      const history = await listEmsRankHistory(db(), BIG2);
      expect(history.map((h) => [h.rankFrom, h.rankTo, h.auditUrl, h.by])).toEqual([
        [2, 3, "https://a/1", BIG],
        [null, 2, null, BIG],
      ]);
      const audit = await listEmsAudit(db(), { objectTypes: ["rank"] });
      expect(audit.map((r) => r.action)).toEqual(["rank.change", "rank.grant"]);
    });

    it("стандартная форма создаётся опубликованной, повтор ничего не дублирует; поиск отчёта отдела", async () => {
      const settings = {
        slug: "pm-promotion",
        title: "Отчёт на повышение | PM",
        description: "",
        department: "PM",
        audience: "ems",
        rightsObject: "reports",
        reportKind: "promotion",
        anonymous: false,
        channelId: null,
      };
      const schema = JSON.stringify({ questions: [] });
      const id = await createPublishedEmsForm(db(), settings, schema, BIG, T0);
      expect(id).not.toBeNull();
      expect(await createPublishedEmsForm(db(), settings, schema, BIG, T1)).toBeNull();
      expect((await getEmsFormVersion(db(), id!, 1))?.title).toBe("Отчёт на повышение | PM");
      expect((await findPromotionForm(db(), "PM"))?.id).toBe(id);
      expect(await findPromotionForm(db(), "")).toBeNull();
      expect(await findPromotionForm(db(), "IN")).toBeNull();
    });
  });

  describe("лицензии", () => {
    it("выдача, продление от конца срока, отзыв; мои — по Discord ID и static", async () => {
      const DAY = 24 * 60 * 60 * 1000;
      const holder = { name: "Иван Петров", staticId: "555", discordId: BIG2, note: "экзамен" };
      const id = await issueEmsLicense(db(), holder, 30, BIG, T0);
      const issued = await getEmsLicense(db(), id);
      expect(issued).toMatchObject({
        holderName: "Иван Петров",
        staticId: "555",
        holderId: BIG2,
        issuedBy: BIG,
      });
      expect(issued!.expiresAt.getTime()).toBe(T0.getTime() + 30 * DAY);
      const renewed = await renewEmsLicense(db(), id, 10, BIG, T1);
      expect(renewed).toEqual({ ok: true, expiresAt: new Date(T0.getTime() + 40 * DAY) });
      expect(await revokeEmsLicense(db(), id, "нарушение", BIG, T1)).toEqual({ ok: true });
      expect(await renewEmsLicense(db(), id, 10, BIG, T1)).toEqual({ ok: false, reason: "revoked" });
      expect(await revokeEmsLicense(db(), 999, "x", BIG, T1)).toEqual({ ok: false, reason: "missing" });
      expect((await getEmsLicense(db(), id))!.revokeReason).toBe("нарушение");
      expect((await listEmsLicenseEvents(db(), id)).map((e) => e.action)).toEqual([
        "issue",
        "renew",
        "revoke",
      ]);
      const other = await issueEmsLicense(db(), { ...holder, discordId: null }, 30, BIG, T1);
      expect((await listMyEmsLicenses(db(), BIG2, null)).map((l) => l.id)).toEqual([id]);
      expect((await listMyEmsLicenses(db(), BIG2, "555")).map((l) => l.id)).toEqual([other, id]);
      const audit = await listEmsAudit(db(), { objectTypes: ["license"] });
      expect(audit.map((r) => r.action)).toEqual([
        "license.issue",
        "license.revoke",
        "license.renew",
        "license.issue",
      ]);
    });
  });

  describe("документы", () => {
    const docKey = (n: number) => `docs/${String(n).padStart(24, "0")}.pdf`;
    const file = (n: number) => ({
      key: docKey(n),
      fileName: `f${n}.pdf`,
      mime: "application/pdf",
      size: 100,
    });
    const upload = (n: number, owner = BIG, kind = "doc") =>
      registerEmsMedia(
        db(),
        { key: docKey(n), ownerId: owner, kind, mime: "application/pdf", size: 100 },
        T0,
      );
    const meta = { title: "Приказ №1", description: "", category: "Приказ" };

    it("черновик → версия → публикация; чужой или занятый файл не подходит", async () => {
      await upload(1);
      await upload(2, BIG2);
      await upload(3, BIG, "photo");
      expect(await createEmsDoc(db(), meta, file(2), BIG, T0)).toBeNull();
      expect(await createEmsDoc(db(), meta, file(3), BIG, T0)).toBeNull();
      const id = (await createEmsDoc(db(), meta, file(1), BIG, T0))!;
      expect(id).toBeGreaterThan(0);
      expect(await createEmsDoc(db(), meta, file(1), BIG, T0)).toBeNull();
      expect(await listPublishedEmsDocs(db())).toEqual([]);
      expect((await listMyEmsDocDrafts(db(), BIG)).map((d) => [d.id, d.file?.fileKey])).toEqual([
        [id, docKey(1)],
      ]);

      await upload(4);
      expect(await addEmsDocVersion(db(), id, file(4), "правка", BIG, T1)).toBe(2);
      await updateEmsDocMeta(db(), id, { ...meta, title: "Приказ №1 (ред.)" }, BIG, T1);
      expect(await publishEmsDoc(db(), id, BIG, T1)).toBe(true);
      expect(await publishEmsDoc(db(), id, BIG, T1)).toBe(false);
      const [pub] = await listPublishedEmsDocs(db());
      expect(pub).toMatchObject({ id, title: "Приказ №1 (ред.)", status: "published", version: 2 });
      expect(pub!.file).toMatchObject({ fileKey: docKey(4), note: "правка" });
      expect((await listEmsDocVersions(db(), id)).map((v) => v.version)).toEqual([2, 1]);
      expect(await listMyEmsDocDrafts(db(), BIG)).toEqual([]);
    });

    it("удаление: черновик — целиком с ключами файлов, опубликованный — мягко", async () => {
      await upload(5);
      await upload(6);
      const draft = (await createEmsDoc(db(), meta, file(5), BIG, T0))!;
      expect(await deleteEmsDoc(db(), draft, BIG, T1)).toEqual({ fileKeys: [docKey(5)] });
      expect(await getEmsDoc(db(), draft)).toBeNull();
      const pub = (await createEmsDoc(db(), meta, file(6), BIG, T0))!;
      await publishEmsDoc(db(), pub, BIG, T0);
      expect(await deleteEmsDoc(db(), pub, BIG, T1)).toEqual({ fileKeys: [] });
      expect((await getEmsDoc(db(), pub))!.deletedAt).toEqual(T1);
      expect(await deleteEmsDoc(db(), pub, BIG, T1)).toBeNull();
      expect(await listPublishedEmsDocs(db())).toEqual([]);
    });
  });

  describe("список изменений", () => {
    it("без канала молчит; с каналом — каждая запись один раз; перерыв без канала не копит", async () => {
      const e = (...ids: string[]) => ids.map((id) => ({ id, added: ["Новое"] }));
      const one = e("2026-01-01", "2026-01-02");
      expect(await publishChangelog(db(), one)).toBe(0);
      expect(await setChangelogChannel(db(), BIG, BIG2, one)).toBe(true);
      expect(await publishChangelog(db(), one)).toBe(1);
      expect(await publishChangelog(db(), one)).toBe(0);
      const two = [...one, ...e("2026-01-03", "2026-01-04")];
      expect(await publishChangelog(db(), two)).toBe(2);
      expect(await setChangelogChannel(db(), null, BIG2, two)).toBe(true);
      const three = [...two, ...e("2026-01-05", "2026-01-06")];
      expect(await publishChangelog(db(), three)).toBe(0);
      expect(await setChangelogChannel(db(), BIG, BIG2, three)).toBe(true);
      expect(await publishChangelog(db(), three)).toBe(1);
      const [rows] = await database.pool.query<RowDataPacket[]>(
        "SELECT dedupe_key FROM ems_outbox WHERE dedupe_key LIKE 'changelog:%' ORDER BY id",
      );
      expect(rows.map((x) => x.dedupe_key)).toEqual(
        ["02", "03", "04", "06"].map((d) => `changelog:2026-01-${d}`),
      );
    });
  });

  describe("база знаний", () => {
    const input = (title: string, sections: ("ems" | "PM" | "IN")[], related: number[] = []) => ({
      title,
      summary: "",
      category: "Отделы",
      body: "## Шаг\nТекст",
      coverKey: null,
      sections,
      related,
    });

    it("статья в нескольких разделах, связанные, правка с конфликтом версии, удаление", async () => {
      const a = await createEmsKbArticle(db(), input("Общая и PM", ["ems", "PM"]), BIG, T0);
      const b = await createEmsKbArticle(db(), input("Только IN", ["IN"], [a, 999]), BIG, T1);
      expect((await listEmsKbArticles(db(), "PM")).map((x) => x.id)).toEqual([a]);
      expect((await listEmsKbArticles(db(), "ems")).map((x) => x.sections)).toEqual([["ems", "PM"]]);
      expect((await listEmsKbArticles(db())).map((x) => x.id)).toEqual([b, a]);
      expect((await getEmsKbArticle(db(), b))!.related).toEqual([{ id: a, title: "Общая и PM" }]);

      expect(await updateEmsKbArticle(db(), a, input("Правка", ["PM"], [b, a]), 1, BIG2, T1)).toEqual({
        ok: true,
        version: 2,
      });
      expect(await updateEmsKbArticle(db(), a, input("Старая", ["PM"]), 1, BIG2, T1)).toEqual({
        ok: false,
        reason: "conflict",
      });
      const edited = (await getEmsKbArticle(db(), a))!;
      expect(edited).toMatchObject({
        title: "Правка",
        version: 2,
        updatedBy: BIG2,
        authorId: BIG,
        sections: ["PM"],
      });
      expect(edited.related).toEqual([{ id: b, title: "Только IN" }]);
      expect(await listEmsKbArticles(db(), "ems")).toEqual([]);

      await renameEmsKbCategories(db(), [
        { articleId: a, from: "Отделы", to: "Гайды" },
        { articleId: b, from: "Чужая", to: "Гайды" },
      ]);
      expect((await getEmsKbArticle(db(), a))!.category).toBe("Гайды");
      expect((await getEmsKbArticle(db(), b))!.category).toBe("Отделы");

      expect(await deleteEmsKbArticle(db(), a, BIG, T1)).toBe(true);
      expect(await deleteEmsKbArticle(db(), a, BIG, T1)).toBe(false);
      expect(await getEmsKbArticle(db(), a)).toBeNull();
      expect((await getEmsKbArticle(db(), b))!.related).toEqual([]);
      expect(await listEmsKbTitles(db())).toEqual([{ id: b, title: "Только IN" }]);
      expect(await updateEmsKbArticle(db(), a, input("x", ["PM"]), 2, BIG, T1)).toEqual({
        ok: false,
        reason: "missing",
      });
      const audit = await listEmsAudit(db(), { objectTypes: ["kb"] });
      expect(audit.map((r) => r.action).sort()).toEqual(["kb.create", "kb.create", "kb.delete", "kb.update"]);
    });
  });

  describe("календарь (А2)", () => {
    it("видимость в выборке, согласование, «Пойду», напоминания по повторам, отмена", async () => {
      const H = 3_600_000;
      const base = {
        title: "Собрание PM",
        description: "",
        location: "ELSH",
        startsAt: new Date("2026-12-09T16:00:00.000Z"),
        endsAt: new Date("2026-12-09T17:00:00.000Z"),
        repeatWeekly: true,
        repeatUntil: new Date("2026-12-16T20:59:00.000Z"),
      };
      const from = new Date("2026-11-29T21:00:00.000Z");
      const to = new Date("2027-01-03T21:00:00.000Z");
      const personal = await createCalendarEvent(
        db(),
        {
          draft: {
            ...base,
            title: "Моё",
            scope: "personal",
            department: null,
            repeatWeekly: false,
            repeatUntil: null,
          },
          status: "published",
          authorId: BIG,
          authorName: "Томас",
        },
        T0,
      );
      // Предложение сотрудника: согласующим — уведомление (автору — нет).
      const proposed = await createCalendarEvent(
        db(),
        {
          draft: { ...base, scope: "department", department: "PM" },
          status: "pending",
          authorId: BIG2,
          authorName: "Артур",
          reviewers: [BIG, BIG2],
        },
        T0,
      );
      const titles = async (who: string | null) =>
        (await listCalendarEvents(db(), from, to, who)).map((e) => e.title).sort();
      expect(await titles(BIG)).toEqual(["Моё"]);
      // Техадминистратор видит и чужое личное (№77).
      expect((await listCalendarEvents(db(), from, to, BIG2, true)).map((e) => e.title)).toContain("Моё");
      expect(await titles(BIG2)).toEqual(["Собрание PM"]); // своё на согласовании видит автор
      expect(await titles(null)).toEqual([]);
      expect((await listPendingCalendarEvents(db())).map((e) => e.id)).toEqual([proposed.id]);
      const [review] = await database.pool.query<RowDataPacket[]>(
        "SELECT recipient_id, title FROM site_notifications ORDER BY id",
      );
      expect(review.map((r) => [String(r.recipient_id), r.title])).toEqual([
        [BIG, "Событие на согласование: Собрание PM"],
      ]);

      // Согласовано — видно всем вошедшим (отдел проверяет сайт), гостю — нет.
      expect(
        await decideCalendarEvent(db(), { id: proposed.id, approve: true, comment: "", actorId: BIG }, T1),
      ).toMatchObject({ status: "published", decidedBy: BIG });
      expect(
        await decideCalendarEvent(db(), { id: proposed.id, approve: false, comment: "x", actorId: BIG }, T1),
      ).toBe("missing");
      expect(await titles(BIG)).toEqual(["Моё", "Собрание PM"]);
      const open = await createCalendarEvent(
        db(),
        {
          draft: {
            ...base,
            title: "День открытых дверей",
            scope: "open",
            department: null,
            repeatWeekly: false,
            repeatUntil: null,
          },
          status: "published",
          authorId: BIG,
          authorName: "Томас",
        },
        T1,
      );
      expect(await titles(null)).toEqual(["День открытых дверей"]);
      // После repeat_until повторов нет.
      expect(
        (await listCalendarEvents(db(), new Date("2026-12-20T00:00:00.000Z"), to, BIG)).map((e) => e.id),
      ).toEqual([]);

      // «Пойду» и напоминание за час: по одному на каждый раз повтора, без дублей.
      await setCalendarRsvp(
        db(),
        { eventId: proposed.id, userId: BIG, userName: "Томас", going: true, author: false },
        T1,
      );
      await setCalendarRsvp(
        db(),
        { eventId: proposed.id, userId: BIG, userName: "Томас", going: true, author: false },
        T1,
      );
      expect(await myCalendarRsvps(db(), BIG, [proposed.id, open.id])).toEqual(new Set([proposed.id]));
      await setCalendarReminders(db(), { eventId: proposed.id, userId: BIG, minutes: [60, 15] });
      expect(await myCalendarReminders(db(), BIG, [proposed.id])).toEqual(new Map([[proposed.id, [15, 60]]]));
      const first = base.startsAt.getTime();
      expect(await remindCalendarEvents(db(), new Date(first - 2 * H))).toBe(0);
      expect(await remindCalendarEvents(db(), new Date(first - H + 60_000))).toBe(1);
      expect(await remindCalendarEvents(db(), new Date(first - H + 120_000))).toBe(0);
      expect(await remindCalendarEvents(db(), new Date(first - 15 * 60_000))).toBe(1);
      expect(await remindCalendarEvents(db(), new Date(first + 7 * 24 * H - H))).toBe(1);
      // Повтор — до 16.12 включительно: третьего раза (23.12) нет.
      expect(await remindCalendarEvents(db(), new Date(first + 14 * 24 * H - H))).toBe(0);
      // «Не пойду» снимает напоминания (не автору).
      await setCalendarRsvp(
        db(),
        { eventId: proposed.id, userId: BIG, userName: "Томас", going: false, author: false },
        T1,
      );
      expect(await myCalendarReminders(db(), BIG, [proposed.id])).toEqual(new Map());

      // Правка автором без права публикации — снова на согласование, решение сброшено.
      const again = await updateCalendarEvent(
        db(),
        {
          id: proposed.id,
          draft: { ...base, title: "Собрание PM (перенос)", scope: "department", department: "PM" },
          status: "pending",
          reviewers: [BIG],
        },
        T1,
      );
      expect(again).toMatchObject({ status: "pending", decidedBy: null, title: "Собрание PM (перенос)" });

      // Отмена: «Пойду» отмечавшим — уведомление; отменённое не правится и повторно не отменяется.
      await setCalendarRsvp(
        db(),
        { eventId: open.id, userId: BIG2, userName: "Артур", going: true, author: false },
        T1,
      );
      expect(await cancelCalendarEvent(db(), { id: open.id, actorId: BIG }, T1)).toMatchObject({
        status: "cancelled",
      });
      expect(await cancelCalendarEvent(db(), { id: open.id, actorId: BIG }, T1)).toBe("missing");
      expect(
        await updateCalendarEvent(
          db(),
          { id: open.id, draft: { ...base, scope: "open", department: null }, status: "published" },
          T1,
        ),
      ).toBe("missing");
      const [cancelled] = await database.pool.query<RowDataPacket[]>(
        "SELECT recipient_id FROM site_notifications WHERE title LIKE 'Событие отменено%'",
      );
      expect(cancelled.map((r) => String(r.recipient_id))).toEqual([BIG2]);
      expect(await titles(null)).toEqual([]);
      expect(personal.scope).toBe("personal");
    });
  });

  describe("панель руководства (Д8)", () => {
    it("сводка по отделам и «Требует внимания»", async () => {
      const q = (sqlText: string, args: unknown[] = []) => database.pool.query(sqlText, args);
      await q(
        "INSERT INTO ems_forms (id, slug, title, description, department, audience, rights_object, report_kind, draft, published_version, created_at, updated_at) VALUES (1, 'w', 'Недельник', '', 'PM', 'ems', 'reports', 'weekly', '{}', 1, ?, ?), (2, 'f', 'Форма', '', 'PM', 'ems', 'forms', NULL, '{}', 1, ?, ?)",
        [T0, T0, T0, T0],
      );
      const sub = (id: number, form: number, status: string, takenAt: Date | null) =>
        q(
          "INSERT INTO ems_submissions (id, form_id, form_version, author_id, answers, status, token, submit_key, taken_at, created_at, updated_at) VALUES (?, ?, 1, ?, '{}', ?, ?, ?, ?, ?, ?)",
          [id, form, BIG, status, `t${id}`, `k${id}`, takenAt, T0, T0],
        );
      await sub(1, 1, "pending", null);
      await sub(2, 1, "taken", T0);
      await sub(3, 1, "taken", T1);
      await sub(4, 1, "approved", null);
      await sub(5, 2, "pending", null); // не отчёт
      expect(
        (await countOpenReportsByDepartment(db())).map((r) => [r.department, r.status, Number(r.n)]).sort(),
      ).toEqual([
        ["PM", "pending", 1],
        ["PM", "taken", 2],
      ]);
      expect((await listStaleReportTakes(db(), new Date(T0.getTime() + 60_000))).map((r) => r.id)).toEqual([
        2,
      ]);

      const pun = (status: string, overdueAt: Date | null, department = "PM") =>
        q(
          "INSERT INTO ems_punishments (subject_id, subject_name, department, track, kind, reason, evidence, status, author_id, overdue_at, created_at, updated_at) VALUES (?, 'Артур', ?, 'staff', 'warning', 'r', '{}', ?, ?, ?, ?, ?)",
          [BIG2, department, status, BIG, overdueAt, T0, T0],
        );
      await pun("pending", null);
      await pun("active", null);
      await pun("active", T1);
      await pun("annulled", T1);
      await pun("active", null, "HAD");
      expect(await countPunishmentsByDepartment(db())).toEqual(
        expect.arrayContaining([
          { department: "PM", pending: 1, active: 2, overdue: 1 },
          { department: "HAD", pending: 0, active: 1, overdue: 0 },
        ]),
      );
      expect((await listOverduePunishments(db())).map((p) => p.department)).toEqual(["PM"]);

      const abs = (status: string, highStaff: boolean, from: string, to: string) =>
        q(
          "INSERT INTO ems_absences (subject_id, subject_name, department, high_staff, kind, starts_at, ends_at, reason, evidence, status, created_at, updated_at) VALUES (?, 'Томас', 'PM', ?, 'ic', ?, ?, 'r', '{}', ?, ?, ?)",
          [BIG, highStaff, new Date(from), new Date(to), status, T0, T0],
        );
      await abs("approved", false, "2026-12-04T00:00:00Z", "2026-12-06T00:00:00Z");
      await abs("approved", false, "2026-12-05T00:00:00Z", "2026-12-06T00:00:00Z"); // ещё не началось
      await abs("pending", true, "2026-12-10T00:00:00Z", "2026-12-12T00:00:00Z");
      await abs("pending", false, "2026-12-10T00:00:00Z", "2026-12-12T00:00:00Z");
      expect((await countAbsentNow(db(), T0)).map((r) => [r.department, Number(r.n)])).toEqual([["PM", 1]]);
      expect((await listPendingHighStaffAbsences(db())).map((a) => a.subjectName)).toEqual(["Томас"]);
      expect(await lastEmsServerSync(db())).toBeNull();
      await upsertEmsMember(db(), member(), T1);
      expect(await lastEmsServerSync(db())).toEqual(T1);
    });
  });

  describe("рейтинги, премии, доска почёта (Д7)", () => {
    it("недельники недели, места и исключения, утверждение, недели во фракции, победитель", async () => {
      const settings = {
        title: "Недельник PM",
        description: "",
        department: "PM",
        audience: "ems",
        rightsObject: "reports",
        reportKind: "weekly",
        anonymous: false,
        channelId: "900000000000000001",
      };
      const draft = JSON.stringify({ questions: [{ id: "a", type: "text", title: "A", required: true }] });
      const formId = (await createEmsForm(db(), { ...settings, slug: "weekly-pm" }, BIG, T0))!;
      await saveEmsFormDraft(db(), formId, { ...settings, draft }, 1, BIG, T0);
      await publishEmsForm(db(), formId, 2, draft, BIG, T0);
      const submit = async (key: string, at: Date) =>
        (
          await createEmsSubmission(
            db(),
            {
              formId,
              formVersion: 1,
              authorId: BIG,
              authorName: null,
              staticId: null,
              answers: { a: "x" },
              mediaKeys: [],
              submitKey: key,
              parentId: null,
              channelId: settings.channelId,
              embed: (n: number) => ({ content: `№${n}` }),
            },
            at,
          )
        ).id;
      // Неделя 30.11–06.12 МСК: недельник с четверга 03.12 до четверга 10.12.
      const week = { start: new Date("2026-11-29T21:00:00.000Z") };
      const inWeek = await submit("w1", T0);
      const early = await submit("w0", new Date("2026-12-02T20:00:00.000Z"));
      const pending = await submit("w2", new Date("2026-12-09T20:00:00.000Z"));
      await database.pool.query("UPDATE ems_submissions SET status = 'approved' WHERE id IN (?, ?)", [
        inWeek,
        early,
      ]);
      expect((await listApprovedWeeklies(db(), week)).map((r) => [r.submission.id, r.department])).toEqual([
        [inWeek, "PM"],
      ]);
      expect(pending).toBeGreaterThan(0);

      // Места и исключения правятся до утверждения; снимок строк; вернуть в черновик.
      const W = "2026-11-30";
      expect(await getPremiumWeek(db(), W)).toBeNull();
      expect(await savePremiumPlaces(db(), { weekKey: W, places: '{"PM":2}', actorId: BIG }, T0)).toBe("ok");
      await setPremiumOverride(
        db(),
        { weekKey: W, userId: BIG2, action: "add", reason: "ничья", actorId: BIG },
        T0,
      );
      await setPremiumOverride(
        db(),
        { weekKey: W, userId: BIG2, action: "remove", reason: "нет", actorId: BIG },
        T1,
      );
      expect((await listPremiumOverrides(db(), W)).map((o) => [o.userId, o.action, o.reason])).toEqual([
        [BIG2, "remove", "нет"],
      ]);
      expect(
        await approvePremiumWeek(
          db(),
          { weekKey: W, lines: "А;1;7;3", places: '{"PM":2}', actorId: BIG },
          T1,
        ),
      ).toBe("ok");
      expect(await getPremiumWeek(db(), W)).toMatchObject({
        status: "approved",
        lines: "А;1;7;3",
        approvedBy: BIG,
      });
      expect(await savePremiumPlaces(db(), { weekKey: W, places: "{}", actorId: BIG }, T1)).toBe("approved");
      expect(
        await setPremiumOverride(
          db(),
          { weekKey: W, userId: BIG2, action: null, reason: "", actorId: BIG },
          T1,
        ),
      ).toBe("approved");
      expect(await approvePremiumWeek(db(), { weekKey: W, lines: "x", places: "{}", actorId: BIG }, T1)).toBe(
        "same",
      );
      expect(
        await approvePremiumWeek(db(), { weekKey: W, lines: null, places: "{}", actorId: BIG }, T1),
      ).toBe("ok");
      expect(await getPremiumWeek(db(), W)).toMatchObject({
        status: "draft",
        lines: null,
        places: '{"PM":2}',
      });
      await setPremiumOverride(
        db(),
        { weekKey: W, userId: BIG2, action: null, reason: "", actorId: BIG },
        T1,
      );
      expect(await listPremiumOverrides(db(), W)).toEqual([]);

      // Недели во фракции: заданная дата важнее даты входа; null — вернуть дату входа.
      await upsertEmsMember(db(), member({ joinedAt: T0 }), T0);
      expect((await serviceSinceOf(db(), [BIG, BIG2])).get(BIG)).toEqual({ since: T0, manual: false });
      await setServiceSince(
        db(),
        { discordId: BIG, since: new Date("2026-01-01T00:00:00.000Z"), actorId: BIG },
        T1,
      );
      expect((await serviceSinceOf(db(), [BIG])).get(BIG)).toMatchObject({ manual: true });
      await setServiceSince(db(), { discordId: BIG, since: null, actorId: BIG }, T1);
      expect((await serviceSinceOf(db(), [BIG])).get(BIG)).toEqual({ since: T0, manual: false });

      // Доска почёта: замена победителя недели отдела, последний — на главную.
      const honor = {
        weekKey: W,
        department: "PM",
        userName: "Томас",
        staticId: "1",
        photo: null,
        actorId: BIG,
      };
      await saveHonor(db(), { ...honor, userId: BIG, description: "раз" }, T0);
      const replaced = await saveHonor(db(), { ...honor, userId: BIG2, description: "два" }, T1);
      expect(replaced).toMatchObject({ userId: BIG2, description: "два" });
      await saveHonor(db(), { ...honor, weekKey: "2026-11-23", userId: BIG, description: "ранее" }, T1);
      expect(await listHonor(db(), { weekKey: W })).toHaveLength(1);
      expect(await listHonorWeeks(db())).toEqual([W, "2026-11-23"]);
      expect((await latestHonor(db(), "PM"))?.weekKey).toBe(W);
      expect(await latestHonor(db(), "HAD")).toBeNull();
    });
  });

  describe("личные настройки", () => {
    it("пусто — null, запись и перезапись", async () => {
      expect(await getUserPref(db(), BIG, "ems.home.layout")).toBeNull();
      await setUserPref(db(), BIG, "ems.home.layout", { order: ["ems"] }, T0);
      await setUserPref(db(), BIG, "ems.home.layout", { order: ["widgets"] }, T1);
      expect(await getUserPref(db(), BIG, "ems.home.layout")).toEqual({ order: ["widgets"] });
      expect(await getUserPref(db(), BIG2, "ems.home.layout")).toBeNull();
      expect(await countMyEmsSubmissions(db(), BIG2)).toEqual(new Map());
    });
  });
});

describe.skipIf(!url)("семья на MySQL (этап 13)", () => {
  let database: Database;
  const db = () => database.db;
  const T0 = new Date("2026-12-09T10:00:00.000Z");
  const member = (over: Partial<FamilyMemberSnapshot> = {}): FamilyMemberSnapshot => ({
    discordId: BIG,
    username: "tommy",
    globalName: "Tommy",
    serverNick: "Thomas Shelby",
    avatarUrl: null,
    joinedAt: T0,
    roleIds: ["111", "222"],
    ...over,
  });

  beforeAll(async () => {
    database = createDatabase(url!);
    await database.waitReady({ attempts: 3 });
    await applyMigrations(database, { log: { info: () => {} } });
  });
  afterAll(async () => {
    await database?.close();
  });
  beforeEach(async () => {
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const t of ["family_members", "family_member_roles", "family_roles", "family_bot_jobs", "settings"])
      await database.pool.query(`TRUNCATE TABLE \`${t}\``);
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 1");
  });

  it("участник: роли целиком, уход снимает роли, сверка помечает ушедших", async () => {
    await upsertFamilyMember(db(), member(), T0);
    expect((await getFamilyMember(db(), BIG))!.roleIds.sort()).toEqual(["111", "222"]);
    await upsertFamilyMember(db(), member({ roleIds: ["333"] }), T0);
    expect((await getFamilyMember(db(), BIG))!.roleIds).toEqual(["333"]);
    await markFamilyMemberLeft(db(), BIG, T0);
    expect(await getFamilyMember(db(), BIG)).toMatchObject({ roleIds: [], leftAt: T0 });
    await upsertFamilyMember(db(), member(), T0);
    expect((await getFamilyMember(db(), BIG))!.leftAt).toBeNull();
    const { written, left } = await syncFamilyMembers(db(), [member({ discordId: BIG2 })], T0);
    expect({ written, left }).toEqual({ written: 1, left: 1 });
    expect((await getFamilyMember(db(), BIG))!.leftAt).not.toBeNull();
  });

  it("роли: сверка помечает удалённые, «бот может выдать» сохраняется", async () => {
    const role = { name: "Shelby", color: 0, position: 2, managed: false, assignable: true };
    await syncFamilyRoles(
      db(),
      [
        { ...role, roleId: "1" },
        { ...role, roleId: "2", assignable: false },
      ],
      T0,
    );
    await syncFamilyRoles(db(), [{ ...role, roleId: "1" }], T0);
    expect((await listFamilyRoles(db())).map((r) => [r.roleId, r.assignable])).toEqual([["1", true]]);
  });

  it("настройки с сайта: формат Python, сброс сообщений при смене канала, задание боту", async () => {
    await setSetting(db(), "roster_channel_id", BigInt(10));
    await setSetting(db(), "roster_message_ids", [BigInt(5)]);
    const job = { changes: ["Канал состава: <#10>"], effects: ["roster" as const] };
    // Тот же канал — сообщения состава остаются.
    await saveFamilySettings(
      db(),
      BIG,
      [{ key: "roster_channel_id", value: BigInt(10), resets: ["roster_message_ids"] }],
      job,
      T0,
    );
    expect(await getSetting(db(), "roster_message_ids")).toEqual([5]);
    // Другой канал — сбрасываются, бот опубликует заново; 19-значный ID — без потери точности.
    await saveFamilySettings(
      db(),
      BIG,
      [{ key: "roster_channel_id", value: BigInt(BIG), resets: ["roster_message_ids"] }],
      job,
      T0,
    );
    expect(await getSetting(db(), "roster_message_ids")).toBeUndefined();
    expect(await getSetting(db(), "roster_channel_id")).toBe(BIG);
    await saveFamilySettings(db(), BIG, [{ key: "roster_channel_id", value: null }], job, T0);
    expect(await getSetting(db(), "roster_channel_id")).toBeUndefined();

    const pending = await pendingFamilyBotJobs(db());
    expect(pending).toHaveLength(3);
    expect(pending[0]).toMatchObject({ kind: "settings", actorId: BIG, job, attempts: 0 });
    await finishFamilyBotJob(db(), pending[0]!);
    await finishFamilyBotJob(db(), pending[1]!, "сбой");
    expect((await pendingFamilyBotJobs(db())).map((j) => [j.id, j.attempts])).toEqual([
      [pending[1]!.id, 1],
      [pending[2]!.id, 0],
    ]);
    await finishFamilyBotJob(db(), { id: pending[1]!.id, attempts: 2 }, "сбой");
    expect((await pendingFamilyBotJobs(db())).map((j) => j.id)).toEqual([pending[2]!.id]);
  });
});

describe.skipIf(!url)("веб-панель бота на MySQL (этап 14)", () => {
  let database: Database;
  const db = () => database.db;
  const T = "2026-12-15T10:00:00.000000+03:00";

  beforeAll(async () => {
    database = createDatabase(url!);
    await database.waitReady({ attempts: 3 });
    await applyMigrations(database, { log: { info: () => {} } });
  });
  afterAll(async () => {
    await database?.close();
  });
  beforeEach(async () => {
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const t of [
      "users",
      "points_history",
      "warnings",
      "family_panels",
      "family_bot_jobs",
      "contract_reports",
      "contract_payouts",
      "automod_strikes",
      "reminders",
      "scoin_accounts",
      "scoin_history",
      "blackjack_tables",
      "games",
      "game_events",
      "game_participants",
    ])
      await database.pool.query(`TRUNCATE TABLE \`${t}\``);
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 1");
  });

  it("предупреждения автомодерации: учёт, срок и сброс", async () => {
    const u = "301234567890123456";
    const add = (at: string, since: string | null) =>
      addAutomodStrike(db(), { userId: u, filter: "caps", reason: "капс", createdAt: at }, since);
    await add("2026-11-01T10:00:00+03:00", null);
    const second = await add(T, null);
    expect(second.active).toHaveLength(2);
    const third = await add(T, "2026-12-01T00:00:00+03:00");
    expect(third.active).toEqual([second.id, third.id]);
    await resetAutomodStrikes(db(), [second.id]);
    expect((await add(T, null)).active).toHaveLength(3);
    expect(await resetUserAutomodStrikes(db(), u)).toBe(3);
    expect((await add(T, null)).active).toHaveLength(1);
  });

  it("напоминания: забирает одно, отправку записывает", async () => {
    const id = await createReminder(db(), BIG, {
      title: "t",
      text: "x",
      color: null,
      target: "channel",
      channelId: BIG2,
      userId: null,
      mentionRoles: null,
      mentionUsers: null,
      schedule: '{"kind":"daily","time":"20:00"}',
      enabled: 1,
      nextAt: "2026-12-15T17:00:00.000Z",
    });
    expect(await dueReminders(db(), new Date("2026-12-15T16:59:00Z"))).toHaveLength(0);
    const [row] = await dueReminders(db(), new Date("2026-12-15T17:00:30Z"));
    expect(row!.id).toBe(id);
    expect(await claimReminder(db(), row!, "2026-12-16T17:00:00.000Z")).toBe(true);
    expect(await claimReminder(db(), row!, "2026-12-16T17:00:00.000Z")).toBe(false);
    await finishReminder(db(), id, null, new Date("2026-12-15T17:00:31Z"));
    await finishReminder(db(), id, "нет канала");
    expect(await getReminder(db(), id)).toMatchObject({
      sentCount: 1,
      lastError: "нет канала",
      nextAt: "2026-12-16T17:00:00.000Z",
      lastSentAt: "2026-12-15T17:00:31.000Z",
    });
    expect(await setReminderEnabled(db(), id, false, null)).toBe(true);
    expect(await dueReminders(db(), new Date("2027-01-01T00:00:00Z"))).toHaveLength(0);
    expect(await deleteReminder(db(), id)).toBe(true);
  });

  it("SCoin: старт, ставка без ухода в минус, правка, начисление", async () => {
    const acc = await ensureScoinAccount(db(), BIG, 1000);
    expect(acc.balance).toBe(1000);
    expect((await ensureScoinAccount(db(), BIG, 5000)).balance).toBe(1000);
    expect(await changeScoin(db(), BIG, -300, "bet", "Стол #1")).toBe(700);
    await expect(changeScoin(db(), BIG, -800, "bet")).rejects.toBeInstanceOf(ScoinShortage);
    expect(await adminScoin(db(), BIG, "sub", 5000, BIG2, "штраф", 1000)).toEqual({ old: 700, next: 0 });
    expect(await adminScoin(db(), BIG2, "add", 50, BIG, "приз", 1000)).toEqual({ old: 1000, next: 1050 });
    expect(await accrueScoin(db(), 100, "daily")).toBe(2);
    expect((await listScoinAccounts(db())).map((a) => [a.userId, a.balance])).toEqual([
      [BIG2, 1150],
      [BIG, 100],
    ]);
    const h = await listScoinHistory(db(), { userId: BIG });
    expect(h.map((x) => x.kind)).toEqual(["daily", "admin_sub", "bet", "start"]);
    expect(h[0]!.balanceAfter).toBe(100);
    expect(await scoinGameStats(db(), new Date(0))).toEqual({ bets: 300, payouts: 0, games: 1 });
  });

  it("анонсы игр: перенос только запланированной, счётчик записавшихся", async () => {
    const gameId = await addGame(db(), "Мафия", null);
    const game = (await getGame(db(), gameId))!;
    expect(game.enabled).toBe(1);
    const eventId = await addGameEvent(db(), {
      game,
      authorId: BIG,
      channelId: BIG2,
      startsAt: "2026-12-20T18:00:00+03:00",
      extra: null,
    });
    await toggleGameParticipant(db(), eventId, BIG2);
    expect(await setGameEventStart(db(), eventId, "2026-12-21T18:00:00+03:00")).toBe(true);
    const [row] = await listGameEventsWithCounts(db());
    expect(row).toMatchObject({ id: eventId, participants: 1, startsAt: "2026-12-21T18:00:00+03:00" });
    await setGameEventStatus(db(), eventId, "CANCELLED");
    expect(await setGameEventStart(db(), eventId, "2026-12-22T18:00:00+03:00")).toBe(false);
  });

  it("баллы: сверка с балансом не даёт применить повтор", async () => {
    await database.pool.query(
      "INSERT INTO users (discord_id, points, created_at, updated_at) VALUES (?, 100, ?, ?)",
      [BIG, T, T],
    );
    expect(await changePoints(db(), BIG, BIG2, { delta: 10, reason: "x", expected: 100 })).toEqual([
      100, 110,
    ]);
    await expect(
      changePoints(db(), BIG, BIG2, { delta: 10, reason: "x", expected: 100 }),
    ).rejects.toBeInstanceOf(PointsConflict);
    expect((await memberPoints(db(), BIG)).points).toBe(110);
  });

  it("статистика: запросы считают по своим датам, отсутствие порога — не ноль", async () => {
    await database.pool.query(
      "INSERT INTO users (discord_id, points, created_at, updated_at) VALUES (?, 50, ?, ?), (?, 150, ?, ?)",
      [BIG, T, T, BIG2, T, T],
    );
    await database.pool.query(
      "INSERT INTO warnings (user_id, author_id, reason, active, created_at, removed_at, removed_by) VALUES (?, ?, 'a', 1, ?, NULL, NULL), (?, ?, 'a', 0, ?, ?, NULL)",
      [BIG, BIG2, T, BIG, BIG2, T, T],
    );
    await database.pool.query(
      "INSERT INTO points_history (user_id, author_id, amount, balance_after, reason, created_at) VALUES (?, ?, -20, 50, 'Выговор #1', ?), (?, ?, 5, 55, 'руками', ?)",
      [BIG, BIG2, T, BIG, BIG2, T],
    );
    const period = { since: new Date("2026-12-10T00:00:00Z"), until: null };
    const w = await warningStats(db(), period);
    expect(w).toMatchObject({
      issued: 2,
      active: 1,
      removed: 0,
      expired: 1,
      byDay: [{ day: "2026-12-15", n: 2 }],
    });
    const p = await pointsStats(db(), period, 100);
    expect(p).toMatchObject({ average: 100, people: 2, below: 1 });
    expect(p.byKind.find((k) => k.kind === "warning")).toMatchObject({ minus: -20 });
    expect(p.byKind.find((k) => k.kind === "manual")).toMatchObject({ plus: 5 });
    const home = await homeStats(db(), period);
    expect(home.warnings).toEqual({ active: 1, issued: 2 });
    expect(home.points.people).toBe(2);
    const c = await contractStats(db(), period);
    expect(c).toMatchObject({ submitted: 0, approved: 0, paidSum: 0 });
    expect(await countBelow(db(), 100)).toBe(1);
  });

  it("раздел семьи: сводка участника, выплаты, рейтинг, игры для календаря", async () => {
    await database.pool.query(
      "INSERT INTO users (discord_id, points, in_game_nick, created_at, updated_at) VALUES (?, 90, 'Tommy', ?, ?)",
      [BIG, T, T],
    );
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 0");
    await database.pool.query(
      "INSERT INTO contract_payouts (id, actor_id, approved_count, rejected_count, recipient_count, total_amount, created_at) VALUES (1, ?, 2, 0, 2, 300, ?)",
      [BIG2, T],
    );
    const report = (member: string, status: string, amount: number, paid: number, payout: number | null) =>
      database.pool.query(
        "INSERT INTO contract_reports (category_id, option_id, member_id, static_id, quantity, unit_price, total_amount, category_name, option_name, status, paid, payout_id, reviewed_at, created_at) VALUES (1, 1, ?, '1', 1, ?, ?, 'Рыба', 'Окунь', ?, ?, ?, ?, ?)",
        [member, amount, amount, status, paid, payout, status === "PENDING" ? null : T, T],
      );
    await report(BIG, "APPROVED", 100, 1, 1);
    await report(BIG2, "APPROVED", 200, 1, 1);
    await report(BIG, "APPROVED", 50, 0, null);
    await report(BIG, "PENDING", 70, 0, null);
    await report(BIG, "REJECTED", 999, 0, null);
    await database.pool.query("SET FOREIGN_KEY_CHECKS = 1");

    const s = await famqMemberSummary(db(), BIG, new Date("2026-12-01T00:00:00Z"));
    expect(s).toMatchObject({
      points: 90,
      nick: "Tommy",
      activeWarnings: 0,
      period: { submitted: 4, approved: 2, sum: 150 },
      money: { pending: 70, accrued: 50, paid: 100 },
      scoin: null,
    });
    expect(await famqMemberPayouts(db(), BIG)).toMatchObject([{ payoutId: 1, reports: 1, sum: 100 }]);
    expect(await famqContractRating(db(), null)).toMatchObject([
      { memberId: BIG2, sum: 200 },
      { memberId: BIG, sum: 150, reports: 2 },
    ]);

    const gameId = await addGame(db(), "Мафия", null);
    const game = (await getGame(db(), gameId))!;
    const add = (startsAt: string) =>
      addGameEvent(db(), { game, authorId: BIG, channelId: BIG2, startsAt, extra: null });
    const soon = await add("2026-12-20T18:00:00.000000+03:00");
    const gone = await add("2026-12-21T18:00:00.000000+03:00");
    await toggleGameParticipant(db(), soon, BIG2);
    await setGameEventStatus(db(), gone, "CANCELLED");
    expect(await famqGameEvents(db(), true)).toMatchObject([{ id: soon, participants: [BIG2] }]);
    expect(await famqGameEvents(db(), false)).toMatchObject([{ id: gone, participants: [] }]);
    const between = await famqGameEventsBetween(
      db(),
      new Date("2026-12-19T00:00:00Z"),
      new Date("2026-12-23T00:00:00Z"),
    );
    expect(between.map((e) => e.id)).toEqual([soon]);

    await enqueueFamilyBotJob(db(), BIG, {
      changes: [],
      effects: [],
      games: [{ op: "refresh", eventId: soon }],
    });
    await enqueueFamilyBotJob(db(), BIG, {
      changes: [],
      effects: [],
      games: [{ op: "cancel", eventId: soon }],
    });
    expect((await recentGameJobs(db())).length).toBe(1);
  });

  it("реестр панелей переписывается целиком, задание панелей хранит отчёт", async () => {
    const row = {
      kind: "tasks",
      channelId: BIG,
      messageId: BIG2,
      url: null,
      state: "ok",
      detail: null,
      preview: "{}",
    };
    await replaceFamilyPanels(db(), [row, { ...row, kind: "rules" }]);
    await replaceFamilyPanels(db(), [row]);
    expect((await listFamilyPanels(db())).map((r) => [r.kind, r.channelId])).toEqual([["tasks", BIG]]);
    const id = await enqueuePanelJob(db(), BIG, { op: "check" });
    const [job] = await pendingFamilyBotJobs(db());
    expect(job).toMatchObject({ id, kind: "panels", raw: { op: "check" } });
    await finishFamilyBotJob(db(), job!, null, new Date(), "✅ ok");
    expect((await recentPanelJobs(db()))[0]).toMatchObject({ status: "done", result: "✅ ok" });
  });
});
