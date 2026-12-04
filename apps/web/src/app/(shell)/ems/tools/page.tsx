import { canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { Denied } from "@/components/denied";
import { ToolForm, ToolPage } from "@/components/ems-home/tool-link";
import { PageHead } from "@/components/shell/page-head";
import { EMS_TOOLS } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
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
 * В2 «Инструменты EMS» — пять групп из ТЗ. Формы — ссылки ✎ на конструктор (адрес вписывает
 * техадминистратор), разделы сайта — постоянные ссылки.
 */
export default async function ToolsPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/tools");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const content = await loadPageContent(EMS_TOOLS);
  return (
    <EditProvider {...content}>
      <PageHead
        crumbs={[{ href: "/ems/home", label: "EMS" }, { label: "Инструменты" }]}
        overline="В2"
        title="Инструменты EMS"
        lead="Кадровые заявления, рабочее время, отчётность и дисциплина."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Group title="Информация">
          <ToolPage href="/ems/kb" label="База знаний" hint="Статьи EMS и отделов" />
          <ToolPage href="/ems/honor" label="Доска почёта" hint="Лучшие сотрудники отделов" />
          <ToolForm k="info.ideas" />
        </Group>
        <Group title="Кадровые">
          <ToolForm k="hr.position" />
          <ToolForm k="hr.transfer" />
          <ToolForm k="hr.leave" />
          <ToolForm k="hr.qualification" />
          <ToolForm k="hr.reattestation" />
          <ToolForm k="hr.blat" />
        </Group>
        <Group title="Рабочее время">
          <ToolForm k="time.break" />
          <ToolForm k="time.ic" />
          <ToolForm k="time.ooc" />
          <ToolPage href="/ems/me/absences" label="Мои отпуска и перерывы" />
        </Group>
        <Group title="Отчётность">
          <ToolPage href="/ems/me/rank" label="Отчётность и мой ранг" hint="Отчёт на повышение" />
          <ToolForm k="reports.help" />
          <ToolForm k="reports.briefing" />
          <ToolForm k="reports.work" />
        </Group>
        <Group title="Дисциплина">
          <ToolPage href="/ems/me/discipline" label="Мои взыскания" hint="И информация о переаттестации" />
          <ToolForm k="discipline.workoff" />
          <ToolForm k="discipline.appeal" />
        </Group>
        <Group title="Все заявления">
          <ToolPage href="/ems/me/applications" label="Мои заявления" hint="Черновики и поданные" />
          <ToolPage href="/ems/forms" label="Заявления и услуги" hint="Все опубликованные формы" />
        </Group>
      </div>
    </EditProvider>
  );
}
