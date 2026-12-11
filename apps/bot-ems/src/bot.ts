/**
 * Бот EMS — фоновый процесс сайта без входа в Discord: бота на боевом сервере EMS нет. Он доставляет очередь
 * сайта (ems_outbox) в каналы вебхуками, раз в 5 минут помечает просроченную отработку взысканий и запросы
 * работы, раз в минуту шлёт напоминания (на сайте) и посты по расписанию (PSID, прогулы, список изменений).
 * Кто сотрудник, сайт узнаёт сам при входе человека через Discord (apps/web/src/lib/ems-member-sync.ts).
 */
import type { ConsoleLog } from "@shelby/core";
import {
  closeStaleEmsDuties,
  createDatabase,
  flagOverduePunishments,
  flagOverdueWorkRequests,
  flagOverrunBriefings,
  remindEmsExams,
  remindCalendarEvents,
  remindEmsPsidChecks,
  type Database,
  LATEST_MIGRATION,
  publishChangelog,
  schemaRevision,
  tickTruancyChecks,
} from "@shelby/db";
import type { EmsBotConfig } from "./config";
import { createOutboxWorker } from "./outbox";

export function createEmsBot(config: EmsBotConfig, log: ConsoleLog) {
  const database: Database = createDatabase(config.databaseUrl);
  const db = database.db;
  let overdueTimer: NodeJS.Timeout | null = null;
  let remindTimer: NodeJS.Timeout | null = null;
  const outbox = createOutboxWorker(
    db,
    { siteUrl: config.siteUrl, intervalSeconds: config.outboxSeconds },
    log,
  );

  const guarded =
    <A extends unknown[]>(what: string, fn: (...args: A) => Promise<void>) =>
    (...args: A) => {
      fn(...args).catch((error: unknown) => log.error(`${what}: ошибка, повторим`, error));
    };

  function startTimers() {
    // Просроченная отработка взысканий: пометка и уведомления (сайт сам по времени не срабатывает).
    const overdue = guarded("Просрочка взысканий, запросов работы и дежурств", async () => {
      const n = await flagOverduePunishments(db);
      if (n) log.info(`Просрочена отработка взысканий: ${n}`);
      // Запросы проделанной работы без ответа в срок (Q18): только уведомление инициатору.
      const w = await flagOverdueWorkRequests(db);
      if (w) log.info(`Нет ответа на запрос работы: ${w}`);
      // Забытые дежурства (Д9): закрыть через N часов (настройка) с пометкой.
      const d = await closeStaleEmsDuties(db);
      if (d) log.info(`Закрыто забытых дежурств: ${d}`);
    });
    void overdue();
    overdueTimer = setInterval(overdue, 5 * 60_000);
    // Экзамены и лекции: напоминание за 15 минут сотруднику и экзаменатору.
    // Проверки PSID: напоминание ответственному и пост в канал PSID (за сколько — настройка).
    // Календарь (А2): напоминания, которые люди поставили на события.
    const remind = guarded("Напоминания об экзаменах, проверках PSID и событиях", async () => {
      const n = await remindEmsExams(db);
      if (n) log.info(`Напоминаний об экзаменах: ${n}`);
      // Брифинг идёт дольше 40 минут (№119): уведомление руководству.
      const b = await flagOverrunBriefings(db);
      if (b) log.info(`Брифингов дольше 40 минут: ${b}`);
      const p = await remindEmsPsidChecks(db);
      if (p) log.info(`Напоминаний о проверках PSID: ${p}`);
      // Список изменений сайта: новые записи этой сборки — в канал из Ж5.
      const u = await publishChangelog(db);
      if (u) log.info(`Записей списка изменений: ${u}`);
      const c = await remindCalendarEvents(db);
      if (c) log.info(`Напоминаний о событиях календаря: ${c}`);
      // Проверка на прогулы: смена фазы брони в канале, напоминание об отчёте через час после начала.
      const t = await tickTruancyChecks(db);
      if (t) log.info(`Проверка на прогулы: обновлений и напоминаний — ${t}`);
    });
    void remind();
    remindTimer = setInterval(remind, 60_000);
  }

  return {
    async start() {
      await database.waitReady({
        onRetry: (attempt, attempts) => log.warn(`База недоступна, попытка ${attempt}/${attempts}`),
      });
      const revision = await schemaRevision(db);
      if (revision !== LATEST_MIGRATION) {
        throw new Error(
          `Схема базы ${revision ?? "без миграций"}, нужна ${LATEST_MIGRATION}. Примени миграции: pnpm bot:migrate:dev`,
        );
      }
      log.info(`База: ${database.label}, схема ${revision}`);
      outbox.start();
      startTimers();
      log.info("Бот EMS запущен: очередь — вебхуками каналов, таймеры — по расписанию");
    },
    async stop() {
      if (overdueTimer) clearInterval(overdueTimer);
      if (remindTimer) clearInterval(remindTimer);
      outbox.stop();
      await database.close();
    },
  };
}
