/**
 * Бот EMS: держит в базе кэш участников, ролей, текстовых и голосовых каналов сервера EMS (ems_members,
 * ems_member_roles, ems_roles, ems_channels), доставляет очередь сообщений сайта (ems_outbox), раз в 5 минут
 * помечает просроченную отработку взысканий и запросы работы, раз в минуту напоминает об экзаменах.
 * Сайт по этому кэшу решает, кто сотрудник: снятие роли в Discord закрывает доступ на следующем запросе.
 *
 * Как не потерять изменения: события Discord пишем сразу; при старте и каждые SYNC_MINUTES минут — полная
 * сверка (участники и роли целиком), она чинит всё, что пропущено, пока бот лежал или база была недоступна.
 * Ботов сервера в кэш не пишем.
 */
import type { ConsoleLog } from "@shelby/core";
import {
  auditEmsRoleChanges,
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
  markEmsChannelDeleted,
  markEmsMemberLeft,
  markEmsRoleDeleted,
  publishChangelog,
  schemaRevision,
  syncEmsChannels,
  syncEmsMembers,
  syncEmsRoles,
  tickTruancyChecks,
  upsertEmsChannel,
  upsertEmsMember,
  upsertEmsRole,
  warnDepartmentConflicts,
} from "@shelby/db";
import { Client, Events, GatewayIntentBits, type Guild, type GuildMember, Partials } from "discord.js";
import type { EmsBotConfig } from "./config";
import { createOutboxWorker } from "./outbox";
import { createTestPanel } from "./test-panel";
import { channelSnapshot, isCachedChannel, isEveryone, memberSnapshot, roleSnapshot } from "./snapshot";

export function createEmsBot(config: EmsBotConfig, log: ConsoleLog) {
  const database: Database = createDatabase(config.databaseUrl);
  const db = database.db;
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    // Ушедший участник может не быть в кэше: событие всё равно нужно.
    partials: [Partials.GuildMember, Partials.User],
  });
  let timer: NodeJS.Timeout | null = null;
  let overdueTimer: NodeJS.Timeout | null = null;
  let remindTimer: NodeJS.Timeout | null = null;
  const outbox = createOutboxWorker(
    client,
    db,
    { serverId: config.serverId, siteUrl: config.siteUrl, intervalSeconds: config.outboxSeconds },
    log,
  );
  let syncing = false;
  // Тестовая панель ролей — только с TEST_TOOLS=1 и только на маленьком сервере.
  const testPanel = config.testTools
    ? createTestPanel(db, { serverId: config.serverId, siteUrl: config.siteUrl }, log)
    : null;

  const ours = (guildId: string) => guildId === config.serverId;
  const guarded =
    <A extends unknown[]>(what: string, fn: (...args: A) => Promise<void>) =>
    (...args: A) => {
      fn(...args).catch((error: unknown) => log.error(`${what}: ошибка (исправит следующая сверка)`, error));
    };

  async function fullSync(guild: Guild, reason: string) {
    if (syncing) return;
    syncing = true;
    const started = performance.now();
    try {
      const roles = await guild.roles.fetch();
      await syncEmsRoles(db, [...roles.values()].filter((r) => !isEveryone(r)).map(roleSnapshot));
      const channels = [...(await guild.channels.fetch()).values()].filter(
        (c): c is NonNullable<typeof c> => !!c && isCachedChannel(c),
      );
      await syncEmsChannels(db, channels.map(channelSnapshot));
      const members = await guild.members.fetch();
      const people = [...members.values()].filter((m) => !m.user.bot);
      const { written, left, changes } = await syncEmsMembers(db, people.map(memberSnapshot));
      // Изменения, пропущенные событиями (бот лежал), попадают в журнал при сверке.
      const audited = await auditEmsRoleChanges(db, changes);
      await warnDepartmentConflicts(db, changes);
      const sec = ((performance.now() - started) / 1000).toFixed(1);
      log.info(
        `Сверка (${reason}): участников ${written}, ушли ${left}, ролей ${roles.size - 1}, каналов ${channels.length}, в журнал ${audited}, ${sec} с`,
      );
    } finally {
      syncing = false;
    }
  }

  const writeMember = async (m: GuildMember) => {
    if (!ours(m.guild.id) || m.user.bot) return;
    const full = m.partial ? await m.fetch() : m;
    const change = await upsertEmsMember(db, memberSnapshot(full));
    if (!change) return;
    await auditEmsRoleChanges(db, [change]);
    // Получил роль второго отдела — предупредить CD и DCD (§7.1).
    await warnDepartmentConflicts(db, [change]);
  };

  client.on(Events.GuildMemberAdd, guarded("Участник зашёл", writeMember));
  client.on(
    Events.GuildMemberUpdate,
    guarded("Участник изменился", (_old, m: GuildMember) => writeMember(m)),
  );
  client.on(
    Events.GuildMemberRemove,
    guarded("Участник ушёл", async (m) => {
      if (!ours(m.guild.id)) return;
      const change = await markEmsMemberLeft(db, m.id);
      if (change) await auditEmsRoleChanges(db, [change]);
    }),
  );
  // Имя пользователя и аватар аккаунта: событие пользователя, не участника.
  client.on(
    Events.UserUpdate,
    guarded("Пользователь изменился", async (_old, user) => {
      const member = client.guilds.cache.get(config.serverId)?.members.cache.get(user.id);
      if (member) await writeMember(member);
    }),
  );
  client.on(
    Events.GuildRoleCreate,
    guarded("Роль создана", async (r) => {
      if (ours(r.guild.id)) await upsertEmsRole(db, roleSnapshot(r));
    }),
  );
  client.on(
    Events.GuildRoleUpdate,
    guarded("Роль изменена", async (_old, r) => {
      if (ours(r.guild.id)) await upsertEmsRole(db, roleSnapshot(r));
    }),
  );
  client.on(
    Events.GuildRoleDelete,
    guarded("Роль удалена", async (r) => {
      if (ours(r.guild.id)) await markEmsRoleDeleted(db, r.id);
    }),
  );

  // Текстовые каналы — для выбора канала формы на сайте (Ж3), голосовые — для экзаменов.
  const writeChannel = async (
    c: { guildId?: string | null; id: string; type: number } & Parameters<typeof channelSnapshot>[0],
  ) => {
    if (c.guildId !== config.serverId) return;
    if (isCachedChannel(c)) await upsertEmsChannel(db, channelSnapshot(c));
    else await markEmsChannelDeleted(db, c.id);
  };
  client.on(Events.ChannelCreate, guarded("Канал создан", writeChannel));
  client.on(
    Events.ChannelUpdate,
    guarded("Канал изменён", async (_old, c) => {
      if (!c.isDMBased()) await writeChannel(c);
    }),
  );
  client.on(
    Events.ChannelDelete,
    guarded("Канал удалён", async (c) => {
      if (!c.isDMBased() && c.guildId === config.serverId) await markEmsChannelDeleted(db, c.id);
    }),
  );

  if (testPanel)
    client.on(
      Events.InteractionCreate,
      guarded("Тестовая панель", async (i) => {
        try {
          await testPanel.handle(i);
        } catch (error) {
          if (i.isRepliable() && (i.deferred || i.replied))
            await i.editReply({ content: "Не получилось — подробности в логе бота." }).catch(() => undefined);
          throw error;
        }
      }),
    );

  client.once(
    Events.ClientReady,
    guarded("Старт", async (c) => {
      log.info(`Вошёл как ${c.user.tag}`);
      const guild = c.guilds.cache.get(config.serverId);
      if (!guild) {
        log.error(
          `Бота нет на сервере ${config.serverId}. Пригласи его ссылкой из Developer Portal → OAuth2 → URL Generator (scope bot).`,
        );
        return;
      }
      log.info(`Сервер EMS: ${guild.name}`);
      await fullSync(guild, "старт");
      if (testPanel) await testPanel.register(guild);
      outbox.start();
      timer = setInterval(
        guarded("Сверка по расписанию", async () => {
          const g = client.guilds.cache.get(config.serverId);
          if (g) await fullSync(g, "по расписанию");
        }),
        config.syncMinutes * 60_000,
      );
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
    }),
  );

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
      await client.login(config.botToken);
    },
    async stop() {
      if (timer) clearInterval(timer);
      if (overdueTimer) clearInterval(overdueTimer);
      if (remindTimer) clearInterval(remindTimer);
      outbox.stop();
      await client.destroy();
      await database.close();
    },
  };
}
