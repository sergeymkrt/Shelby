import { canOpen, EMS_ENABLED, hasDepartmentConflict, isEmsPath, unmappedEmsRoles } from "@shelby/core/site";
import {
  countFeedbackByStatus,
  lastEmsServerSync,
  listPendingRoleChanges,
  listEmsChannels,
  listEmsForms,
  listEmsNickIssues,
  outboxStats,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { emsServerId } from "@/lib/env";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { currentPsidRules } from "@/lib/psid-checks";
import { staffActors } from "@/lib/punishments";
import { therapistRegistry } from "@/lib/qualifications";
import { getRoleMap, getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Администрирование" };

/** Разделы обзора (Ж1): админка и предметные страницы, которые техадминистратор тоже ведёт. */
const SECTIONS: { path: string; label?: string }[] = [
  { path: "/admin/roles" },
  { path: "/admin/forms" },
  { path: "/admin/norms" },
  { path: "/admin/discord", label: "Очередь, сообщения и каналы." },
  { path: "/admin/feedback" },
  { path: "/admin/audit" },
  { path: "/admin/cleanup" },
  { path: "/ems/documents" },
  { path: "/ems/licenses" },
  { path: "/ems/work/duty" },
  { path: "/ems/work/ratings" },
  { path: "/calendar" },
  { path: "/ems/work/management" },
];

interface Check {
  key: string;
  title: string;
  value: string;
  bad: boolean;
  link: string;
  hint?: string;
}

/**
 * Ж1 «Обзор» (решено 2026-12-05, этап 12): разделы администрирования и состояние — очередь Discord,
 * сверка ролей с сервером EMS, роли к выдаче руками, роли без Role ID, ники не по формату, два отдела, формы без канала,
 * расхождения роли «Терапевт», новые замечания.
 */
export default async function AdminPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const db = getDb();
  const [stats, synced, roleTasks, roleMap, nicks, staff, forms, channels, psid, therapists, feedback] =
    await Promise.all([
      outboxStats(db),
      lastEmsServerSync(db),
      listPendingRoleChanges(db),
      getRoleMap(),
      listEmsNickIssues(db),
      staffActors(),
      listEmsForms(db),
      listEmsChannels(db),
      currentPsidRules(),
      therapistRegistry(),
      countFeedbackByStatus(db),
    ]);
  const unmapped = unmappedEmsRoles(roleMap);
  const conflicts = staff.filter(({ actor }) => hasDepartmentConflict(actor)).length;
  const known = new Set(channels.map((c) => c.channelId));
  const live = forms.filter((f) => f.publishedVersion !== null && !f.archivedAt);
  const missing = (id: string | null) => !id || (channels.length > 0 && !known.has(id));
  const noChannel = live.filter((f) => missing(f.channelId)).length + (missing(psid.rules.channelId) ? 1 : 0);
  const therapistDiff = therapists.noRole.length + therapists.noRecord.length;
  const waiting = stats.pending + stats.sending;

  const allChecks: Check[] = [
    {
      key: "outbox",
      title: "Очередь Discord",
      value: stats.failed ? `не доставлено: ${stats.failed}` : waiting ? `ждут: ${waiting}` : "пусто",
      bad: stats.failed > 0,
      link: "/admin/discord",
    },
    {
      key: "sync",
      title: "Роли с сервера EMS",
      value: !emsServerId() ? "не задан EMS_SERVER_ID" : synced ? formatMsk(synced) : "ни разу",
      bad: !emsServerId(),
      link: "/admin/roles",
      hint: "Бота на сервере нет: ник и роли сайт узнаёт у Discord, когда человек входит на сайт, и раз в 15 минут, пока он на сайте.",
    },
    {
      key: "role-tasks",
      title: "Ждут ролей в Discord",
      value: roleTasks.length ? `${roleTasks.length}` : "нет",
      bad: roleTasks.length > 0,
      link: "/ems/work/members",
      hint: "Назначения и переводы, после которых роли в Discord нужно выдать руками.",
    },
    {
      key: "unmapped",
      title: "Роли сайта без роли Discord",
      value: unmapped.length ? `${unmapped.length}` : "нет",
      bad: unmapped.length > 0,
      link: "/admin/roles#unmapped",
    },
    {
      key: "conflicts",
      title: "Роли двух отделов",
      value: conflicts ? `${conflicts}` : "нет",
      bad: conflicts > 0,
      link: "/admin/roles#conflicts",
    },
    {
      key: "nicks",
      title: "Ники не по формату",
      value: nicks.length ? `${nicks.length}` : "нет",
      bad: nicks.length > 0,
      link: "/admin/roles#nicks",
    },
    {
      key: "channels",
      title: "Без канала Discord",
      value: noChannel ? `${noChannel}` : "нет",
      bad: noChannel > 0,
      link: "/admin/discord#channels-h",
      hint: "Опубликованные формы и график PSID, у которых канал не задан или удалён.",
    },
    {
      key: "therapist",
      title: "Роль «Терапевт» расходится с сайтом",
      value: therapistDiff ? `${therapistDiff}` : "нет",
      bad: therapistDiff > 0,
      link: "/ems/work/therapist",
    },
    {
      key: "feedback",
      title: "Новые замечания",
      value: feedback.new ? `${feedback.new}` : "нет",
      bad: (feedback.new ?? 0) > 0,
      link: "/admin/feedback",
      hint: "Ошибки, поправки и идеи тестеров, которые ещё не разобраны.",
    },
  ];
  // EMS выключен (`EMS_ENABLED`): ни состояния EMS, ни его разделов.
  const checks = EMS_ENABLED ? allChecks : allChecks.filter((c) => c.key === "feedback");
  const sections = SECTIONS.filter((s) => EMS_ENABLED || !isEmsPath(s.path)).map((s) => ({
    ...s,
    page: pageByPath(s.path),
  }));

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title="Администрирование"
        lead={
          EMS_ENABLED
            ? "Состояние сайта, бота EMS и очереди Discord; разделы администрирования."
            : "Состояние сайта и разделы администрирования."
        }
      />

      <section className="grid gap-3" aria-labelledby="state-h">
        <h2 id="state-h" className="m-0 font-display text-lg font-semibold">
          Состояние
        </h2>
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
          {checks.map((c) => (
            <li key={c.key}>
              <Link
                href={c.link}
                className="grid h-full content-start gap-1 rounded-xl border bg-card px-5 py-4 text-foreground no-underline hover:border-primary/50"
              >
                <span className="text-xs text-muted-foreground">{c.title}</span>
                <span className={`font-mono text-lg font-semibold ${c.bad ? "text-ems-foreground" : ""}`}>
                  {c.value}
                </span>
                {c.hint ? <span className="text-xs text-muted-foreground">{c.hint}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3" aria-labelledby="sections-h">
        <h2 id="sections-h" className="m-0 font-display text-lg font-semibold">
          Разделы
        </h2>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {sections.map((s) => (
            <li key={s.path}>
              <Link
                href={s.path}
                className="grid gap-0.5 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50"
              >
                <span className="text-[15px] font-medium">{s.page.nav ?? s.page.title}</span>
                <span className="text-xs text-muted-foreground">{s.label ?? s.page.lead}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="m-0 text-xs text-muted-foreground">
          Права на действия везде те же, что у роли техадминистратора: жёсткие запреты (например, решать по
          своему) не обходит никто. Тексты страниц — кнопка ✎ внизу любой страницы.
        </p>
      </section>
    </>
  );
}
