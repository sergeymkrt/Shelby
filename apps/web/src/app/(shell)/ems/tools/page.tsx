import { canOpen, canSeeForm } from "@shelby/core/site";
import { getEmsRank, listPublishedEmsForms } from "@shelby/db/site";
import type { Metadata } from "next";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { ToolPage } from "@/components/ems-home/tool-link";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Инструменты EMS" };

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-5">
      <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
      <div className="grid gap-2">{children}</div>
    </section>
  );
}

/**
 * В2 «Инструменты EMS» — группы из ТЗ. Формы — опубликованные в конструкторе, только те, что человек может
 * подать (`canSeeForm`: отдел, ранг, должность); остальное — разделы сайта.
 */
export default async function ToolsPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/tools");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const { actor, discordId } = viewer;
  const [published, rank] = await Promise.all([
    actor ? listPublishedEmsForms(getDb()) : [],
    discordId ? getEmsRank(getDb(), discordId) : null,
  ]);
  const forms = published
    .filter(({ form }) => form.audience !== "ems" || (actor && canSeeForm(actor, form, rank)))
    .map(({ form, version }) => ({ form, title: version.title }));
  const link = ({ form, title }: (typeof forms)[number]) => (
    <ToolPage key={form.id} href={`/ems/forms/${form.slug}`} label={title} />
  );
  const therapist = (slug: string) => slug.startsWith("therapist-");
  const duty = pageByPath("/ems/work/duty");
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems/home", label: "EMS" }, { label: "Инструменты" }]}
        title="Инструменты EMS"
        lead="Кадровые заявления, рабочее время, отчётность и дисциплина."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Group title="Информация">
          <ToolPage href="/ems/kb" label="База знаний" hint="Статьи EMS и отделов" />
          <ToolPage href="/ems/honor" label="Доска почёта" hint="Лучшие сотрудники отделов" />
        </Group>
        <Group title="Кадровые">
          <ToolPage href="/ems/vacancies" label="Вакансии" hint="Открытые должности отделов" />
          {forms
            .filter(
              ({ form }) =>
                (form.staffKind && form.staffKind !== "hs_help") || form.slug === "therapist-application",
            )
            .map(link)}
        </Group>
        <Group title="Рабочее время">
          <ToolPage href="/ems/me/absences?kind=break" label="Перерыв / обед" />
          <ToolPage href="/ems/me/absences?kind=ic" label="IC-отпуск" />
          <ToolPage href="/ems/me/absences?kind=ooc" label="OOC-отпуск" />
          {canOpen(viewer.access, duty.audience) ? (
            <ToolPage href={duty.path} label="Дежурства" hint="Начать и завершить смену" />
          ) : null}
        </Group>
        <Group title="Отчётность">
          <ToolPage href="/ems/me/rank" label="Отчётность и мой ранг" hint="Отчёт на повышение" />
          {forms
            .filter(
              ({ form }) =>
                form.reportKind === "weekly" ||
                form.staffKind === "hs_help" ||
                (therapist(form.slug) && form.slug !== "therapist-application"),
            )
            .map(link)}
          <ToolPage
            href="/ems/me/work"
            label="Отчёты о работе"
            hint="После брифинга и по запросу проделанной работы"
          />
        </Group>
        <Group title="Дисциплина">
          <ToolPage href="/ems/me/discipline" label="Мои взыскания" hint="Отработка и обжалование" />
        </Group>
        <Group title="Все заявления">
          <ToolPage href="/ems/me/applications" label="Мои заявления" hint="Черновики и поданные" />
          <ToolPage href="/ems/forms" label="Заявления и услуги" hint="Все формы, которые вам доступны" />
        </Group>
      </div>
    </>
  );
}
