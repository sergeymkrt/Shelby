import { toMskLocal } from "@shelby/core/site";
import type { Metadata } from "next";
import { BriefingCreateForm, BriefingRulesForm } from "@/components/briefings/briefing-forms";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { createBriefing, saveBriefingRules } from "@/lib/briefing-actions";
import { briefingRights, currentBriefingRules } from "@/lib/briefings";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Создать брифинг" };

/**
 * №119 «Создать брифинг»: руководство и старший состав HAD — для всех отделов, средний состав HAD — для
 * одного (несколько — с согласованием), старший состав отдела — для своего, DI — для IN.
 */
export default async function NewBriefingPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/briefings/new");
  const rights = briefingRights(viewer);
  if (!rights.scope.departments.length)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const { rules } = await currentBriefingRules();
  // По умолчанию — через 20 минут, на ближайшие 5 минут вверх.
  const now = new Date();
  const at = new Date(Math.ceil((now.getTime() + 20 * 60_000) / 300_000) * 300_000);

  return (
    <>
      <PageHead
        crumbs={[
          { label: "EMS" },
          { href: "/ems/briefings", label: "История брифингов" },
          { label: page.title },
        ]}
        title={page.title}
        lead={page.lead}
      />
      {rules.channelId ? null : (
        <p className="m-0 text-sm text-amber-300">
          Канал брифингов не задан: объявление в Discord не уйдёт. Его выбирают CD/DCD в администрировании,
          раздел «Discord».
        </p>
      )}
      <BriefingCreateForm
        departments={rights.scope.departments}
        approvalForMany={rights.scope.approvalForMany}
        defaultLocation={rules.location}
        defaultStart={toMskLocal(at)}
        create={createBriefing}
      />
      {rights.configure ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Настройки</h2>
          <BriefingRulesForm article={rules.article} location={rules.location} save={saveBriefingRules} />
        </section>
      ) : null}
    </>
  );
}
