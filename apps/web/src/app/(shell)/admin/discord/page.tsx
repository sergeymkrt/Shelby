import {
  canOpen,
  CHANGELOG,
  briefingAnnouncement,
  changelogMessage,
  DEFAULT_BRIEFING_RULES,
  emsPanelMessage,
  type OutboxMessage,
  submissionEmbed,
  truancyPost,
} from "@shelby/core/site";
import {
  getChangelogSettings,
  getEmsMemberNames,
  listEmsChannels,
  listEmsForms,
  listOutbox,
  outboxStats,
  getBriefingRules,
  psidChannelPost,
  psidSlotLine,
} from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { SendIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { ChannelForm } from "@/components/discord/channel-form";
import { EmbedPreview } from "@/components/discord/embed-preview";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { canSetChannels } from "@/lib/discord-channels";
import { currentPsidRules, psidRights, textChannels } from "@/lib/psid-checks";
import { getViewer } from "@/lib/viewer";
import { WEBHOOK_OAUTH_MESSAGES } from "@/lib/webhook-oauth";
import {
  addServerChannel,
  connectChannelViaDiscord,
  publishPanel,
  republishChangelog,
  removeServerChannel,
  retryDelivery,
  saveChannel,
} from "./actions";
import { ServerChannelForm } from "@/components/discord/server-channel-form";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Discord" };

const STATUS = {
  pending: { label: "Ждут отправки", tone: "text-foreground" },
  sending: { label: "Отправляются", tone: "text-foreground" },
  failed: { label: "Не доставлены", tone: "text-ems-foreground" },
  sent: { label: "Доставлены", tone: "text-success" },
} as const;
type Status = keyof typeof STATUS;

/** Заголовок сообщения для списка: заголовок embed или начало текста. */
function subject(payload: string): string {
  try {
    const m = JSON.parse(payload) as OutboxMessage;
    return m.embeds?.[0]?.title ?? m.content?.slice(0, 120) ?? "—";
  } catch {
    return "—";
  }
}

const LINK = "text-amber-300 no-underline hover:underline";

/** Что сайт пишет в Discord (Ж5): вид, куда, где задаётся канал, пример. Тексты — в коде. */
const MESSAGES: { title: string; where: string; setup: React.ReactNode; example: OutboxMessage }[] = [
  {
    title: "Новая заявка или отчёт",
    where: "Канал формы. Анонимная — без автора и ответов.",
    setup: (
      <>
        Канал выбирается в настройках формы —{" "}
        <Link href="/admin/forms" className={LINK}>
          конструктор форм
        </Link>
        .
      </>
    ),
    example: submissionEmbed({
      formTitle: "Отчёт на повышение | PM",
      number: 42,
      link: "/r/example",
      anonymous: false,
      author: { name: "Томас Шелби", staticId: "12345", discordId: "1" },
      rank: { from: 5, to: 6 },
      schema: { questions: [] },
      answers: {},
    }),
  },
  {
    title: "График проверок PSID",
    where: "Канал PSID с упоминанием роли PSID: добавление, изменение и удаление проверки, напоминание.",
    setup: (
      <>
        Канал — вверху страницы; упоминание роли и время напоминания —{" "}
        <Link href="/admin/norms?scope=psid" className={LINK}>
          нормативы, вкладка PSID
        </Link>
        .
      </>
    ),
    example: psidChannelPost({ channelId: "1", roleId: "2" }, "📅 Новая проверка в графике PSID", [
      psidSlotLine({ weekday: 3, minute: 19 * 60 + 30, faction: "FIB", responsibleId: "3", note: "" }),
    ]).message,
  },
  {
    title: "Брифинг",
    where: "Канал брифингов с упоминанием ролей отделов: объявление (сразу или после согласования) и отмена.",
    setup: (
      <>
        Канал — вверху страницы; место по умолчанию и статью устава за неявку — на странице создания брифинга.
      </>
    ),
    example: briefingAnnouncement({
      startsAt: new Date("2026-12-09T14:55:00.000Z"),
      departments: ["PM", "IN"],
      roles: { PM: "1", IN: "2" },
      location: DEFAULT_BRIEFING_RULES.location,
      organizerId: "3",
    }),
  },
  {
    title: "Проверка на прогулы",
    where:
      "Канал «Проверка на прогулы»: бронь маршрута. Одно сообщение на проверку — бот правит его при начале, просрочке, отчёте, отмене и решении.",
    setup: (
      <>
        Канал и статья устава за прогул —{" "}
        <Link href="/ems/truancy" className={LINK}>
          настройки на странице раздела
        </Link>{" "}
        (куратор HAD и руководство).
      </>
    ),
    example: truancyPost({
      id: 7,
      phase: "review",
      authorId: "1",
      authorName: "Atario Shelby",
      authorStatic: "12345",
      routeNumber: 1,
      startsAt: new Date("2026-12-11T12:00:00.000Z"),
      endsAt: new Date("2026-12-11T12:24:00.000Z"),
      evidence: { files: ["forms/a.png"], links: ["https://imgur.com/example"] },
      verdicts: [{ staticId: "54321", outcome: "ok", discordId: "2", name: "Томас Шелби", detail: "" }],
      reviewerId: null,
      rejectReason: null,
    }),
  },
  {
    title: "Список изменений",
    where: "Канал списка изменений: что нового, один раз после обновления сайта.",
    setup: <>Канал — вверху страницы. Текст пишется вместе с обновлением; здесь — последняя запись.</>,
    example: changelogMessage(CHANGELOG.at(-1)!),
  },
];

/**
 * Ж5 «Discord», этап 4 — очередь доставки: всё, что сайт пишет в Discord, ставится в очередь, а бот EMS
 * отправляет. Здесь видно, что застряло, и недоставленное можно отправить ещё раз. Ниже — какие сообщения
 * сайт пишет (тексты в коде, решено 2026-12-05) и в какие каналы, с проверкой, что канал задан и есть.
 */
export default async function DiscordPage({ searchParams }: { searchParams: Promise<{ webhook?: string }> }) {
  const notice = WEBHOOK_OAUTH_MESSAGES[(await searchParams).webhook ?? ""] ?? null;
  const viewer = await getViewer();
  const page = pageByPath("/admin/discord");
  const admin = viewer.access.admin;
  const psidAllowed = (await psidRights(viewer)).configure;
  const common = canSetChannels(viewer);
  if (!canOpen(viewer.access, page.audience) || (!common && !psidAllowed)) {
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  }
  const db = getDb();
  const [stats, rows, channels, voice, forms, psid, changelog, briefing] = await Promise.all([
    outboxStats(db),
    listOutbox(db, ["failed", "pending", "sending"], 100),
    listEmsChannels(db),
    listEmsChannels(db, "voice"),
    listEmsForms(db),
    currentPsidRules(),
    getChangelogSettings(db),
    getBriefingRules(db),
  ]);
  const options = await textChannels();
  const channelName = new Map(channels.map((c) => [c.channelId, c.name]));
  const routes = forms
    .filter((f) => f.publishedVersion !== null && !f.archivedAt)
    .map((f) => ({
      key: `form-${f.id}`,
      what: f.title,
      dept: f.department || "—",
      link: `/admin/forms/${f.id}`,
      channelId: f.channelId,
    }));
  const names = await getEmsMemberNames(
    db,
    rows.filter((r) => r.kind !== "channel").map((r) => r.target),
  );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead={
          admin
            ? "Каналы и очередь сообщений: сайт ставит их сюда, бот EMS отправляет вебхуками каналов."
            : "В какие каналы сервера EMS пишет сайт."
        }
      />

      {admin ? (
        <section className="grid gap-3" aria-labelledby="server-channels-h">
          <h2 id="server-channels-h" className="m-0 font-display text-lg font-semibold">
            Каналы сервера EMS
          </h2>
          <p className="m-0 max-w-[75ch] text-sm text-muted-foreground">
            Бота на сервере EMS нет: сайт пишет в канал вебхуком этого канала и правит только свои сообщения.
            Подключите каналы, куда сайт должен писать («нет вебхука» — ещё не подключён), и добавьте
            голосовые каналы для экзаменов — потом их можно выбрать в настройках ниже и в формах.
          </p>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <section className="overflow-x-auto rounded-xl border bg-card">
              {[...channels, ...voice].length ? (
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {[...channels, ...voice].map((c) => (
                      <tr key={c.channelId} className="border-b last:border-0">
                        <td className="px-4 py-3">
                          {c.parentName ? `${c.parentName} / ` : ""}
                          {c.type === 2 ? "🔊 " : "#"}
                          {c.name}
                          <span className="block font-mono text-xs text-muted-foreground">{c.channelId}</span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {c.type === 2 ? "голосовой" : c.webhookId ? "вебхук" : "нет вебхука"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <form action={removeServerChannel}>
                            <input type="hidden" name="channelId" value={c.channelId} />
                            <SubmitButton size="sm" variant="secondary">
                              Убрать
                            </SubmitButton>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="m-0 px-4 py-3 text-sm text-muted-foreground">Каналов пока нет.</p>
              )}
            </section>
            <ServerChannelForm add={addServerChannel} connect={connectChannelViaDiscord} notice={notice} />
          </div>
        </section>
      ) : null}

      <section className="grid gap-3" aria-labelledby="channels-h">
        <h2 id="channels-h" className="m-0 font-display text-lg font-semibold">
          Каналы
        </h2>
        {!channels.length ? (
          <p className="m-0 text-sm text-muted-foreground">
            Каналов с вебхуком ещё нет — их добавляет техадминистратор на этой странице.
          </p>
        ) : null}
        <div className="grid gap-4 lg:grid-cols-2">
          {common ? (
            <ChannelForm
              title="Список изменений"
              hint="Что нового на сайте: бот публикует один раз после каждого обновления."
              current={changelog.channelId}
              channels={options}
              save={saveChannel.bind(null, "changelog")}
            />
          ) : null}
          {admin && changelog.channelId ? (
            <form
              action={republishChangelog}
              className="flex flex-wrap items-center gap-3 text-sm lg:col-span-2"
            >
              <SubmitButton size="sm" variant="secondary">
                Опубликовать последнюю запись ещё раз
              </SubmitButton>
              <span className="text-muted-foreground">
                Если канал подключили позже обновления: запись уйдёт в канал списка изменений.
              </span>
            </form>
          ) : null}
          {common ? (
            <ChannelForm
              title="Брифинги"
              hint="Объявление брифинга с упоминанием ролей отделов и его отмена."
              current={briefing.rules.channelId}
              channels={options}
              save={saveChannel.bind(null, "briefings")}
            />
          ) : null}
          {psidAllowed ? (
            <ChannelForm
              title="График проверок PSID"
              hint="Добавление, изменение и удаление проверки, напоминание."
              current={psid.rules.channelId}
              channels={options}
              save={saveChannel.bind(null, "psid")}
            />
          ) : null}
        </div>
      </section>

      {common ? (
        <section className="grid gap-3" aria-labelledby="forms-h">
          <h2 id="forms-h" className="m-0 font-display text-lg font-semibold">
            Каналы форм
          </h2>
          {!channels.length ? (
            <p className="m-0 text-sm text-muted-foreground">
              Каналов с вебхуком ещё нет — названия появятся, когда их добавят выше.
            </p>
          ) : null}
          <section className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="h-10 px-4 font-medium">Что</th>
                  <th className="h-10 px-4 font-medium">Отдел</th>
                  <th className="h-10 px-4 font-medium">Канал</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => {
                  const name = r.channelId ? channelName.get(r.channelId) : undefined;
                  return (
                    <tr key={r.key} className="border-b last:border-0">
                      <td className="px-4 py-3">
                        <Link href={r.link} className={LINK}>
                          {r.what}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-mono">{r.dept}</td>
                      <td className="px-4 py-3">
                        {!r.channelId ? (
                          <span className="text-ems-foreground">не задан — в Discord не уходит</span>
                        ) : name ? (
                          `#${name}`
                        ) : (
                          <span className="text-ems-foreground">
                            канала нет в списке <span className="font-mono text-xs">{r.channelId}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </section>
      ) : null}

      {admin ? (
        <>
          <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.keys(STATUS) as Status[]).map((s) => (
              <div key={s} className="grid gap-1 rounded-xl border bg-card px-5 py-4">
                <dt className="text-xs text-muted-foreground">{STATUS[s].label}</dt>
                <dd className={`m-0 font-mono text-2xl font-semibold ${stats[s] ? STATUS[s].tone : ""}`}>
                  {stats[s]}
                </dd>
              </div>
            ))}
          </dl>

          {rows.length ? (
            <section className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="h-10 px-4 font-medium">Создано</th>
                    <th className="h-10 px-4 font-medium">Кому</th>
                    <th className="h-10 px-4 font-medium">Сообщение</th>
                    <th className="h-10 px-4 font-medium">Состояние</th>
                    <th className="h-10 px-4" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const status = (r.status in STATUS ? r.status : "pending") as Status;
                    return (
                      <tr key={r.id} className="border-b align-top last:border-0">
                        <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                          {formatMsk(r.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          {r.kind === "channel" ? "Канал" : (names.get(r.target) ?? "Личные сообщения")}
                          <span className="block font-mono text-xs text-muted-foreground">{r.target}</span>
                        </td>
                        <td className="px-4 py-3">{subject(r.payload)}</td>
                        <td className="px-4 py-3">
                          <span className={STATUS[status].tone}>{STATUS[status].label}</span>
                          <span className="block text-xs text-muted-foreground">
                            Попыток: {r.attempts}
                            {status === "pending" && r.attempts
                              ? ` · следующая ${formatMsk(r.nextAttemptAt)}`
                              : ""}
                          </span>
                          {r.lastError ? (
                            <span className="block max-w-[48ch] font-mono text-xs break-words text-muted-foreground">
                              {r.lastError}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {status === "failed" ? (
                            <form action={retryDelivery}>
                              <input type="hidden" name="id" value={r.id} />
                              <SubmitButton size="sm" variant="secondary">
                                Повторить
                              </SubmitButton>
                            </form>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : (
            <EmptyState icon={<SendIcon strokeWidth={1.75} />} title="Очередь пуста">
              Всё доставлено. Если сообщения не уходят, проверьте, что бот EMS запущен и у канала есть вебхук.
            </EmptyState>
          )}

          <section className="grid gap-3" aria-labelledby="messages-h">
            <h2 id="messages-h" className="m-0 font-display text-lg font-semibold">
              Какие сообщения шлёт сайт
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              {MESSAGES.map((m) => (
                <article key={m.title} className="grid content-start gap-2 rounded-xl border bg-card p-4">
                  <h3 className="m-0 text-[15px] font-semibold">{m.title}</h3>
                  <p className="m-0 text-sm text-muted-foreground">{m.where}</p>
                  <p className="m-0 text-sm">{m.setup}</p>
                  <EmbedPreview message={m.example} />
                </article>
              ))}
            </div>
          </section>

          <section className="grid gap-3" aria-labelledby="panel-h">
            <h2 id="panel-h" className="m-0 font-display text-lg font-semibold">
              Панель сайта
            </h2>
            <p className="m-0 max-w-[75ch] text-sm text-muted-foreground">
              Сообщение с кнопками-ссылками на разделы сайта — например, в общий канал. Кнопки только
              открывают сайт. Каждая публикация — новое сообщение: старое удалите в Discord. Без адреса сайта
              у бота EMS (SITE_URL) кнопки не отправятся.
            </p>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <EmbedPreview message={emsPanelMessage()} />
              {channels.length ? (
                <form action={publishPanel} className="grid gap-3 rounded-xl border bg-card p-4">
                  <label className="grid gap-1.5">
                    <span className="text-sm font-medium">Канал</span>
                    <select
                      name="channelId"
                      required
                      className="h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground"
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Выберите канал
                      </option>
                      {channels.map((c) => (
                        <option key={c.channelId} value={c.channelId}>
                          {c.parentName ? `${c.parentName} / ` : ""}#{c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <SubmitButton className="justify-self-start">Опубликовать</SubmitButton>
                </form>
              ) : (
                <p className="m-0 text-sm text-muted-foreground">
                  Каналов с вебхуком ещё нет — публиковать некуда.
                </p>
              )}
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}
