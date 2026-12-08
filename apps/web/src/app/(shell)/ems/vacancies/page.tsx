import { canOpen, EMS_DEPARTMENTS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { CloseVacancyButton, VacancyForm } from "@/components/personnel/personnel-forms";
import { PageHead } from "@/components/shell/page-head";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { openVacancies, vacancyDepartments } from "@/lib/personnel";
import { closeVacancy, openVacancy } from "@/lib/personnel-actions";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Вакансии" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

/**
 * Вакансии (В2 «Заявление на должность»): открытые должности по отделам. Открывают и закрывают HighStaff
 * и куратор отдела и ACD; сами по сроку не закрываются. Заявление на должность — когда будут его вопросы.
 */
export default async function VacanciesPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/vacancies");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const [vacancies, departments] = await Promise.all([openVacancies(), vacancyDepartments(viewer)]);
  const byDept = EMS_DEPARTMENTS.map((d) => ({
    d,
    list: vacancies.filter((v) => v.department === d),
  })).filter((x) => x.list.length);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead="Открытые должности отделов. Заявление на должность откроется, когда будут готовы его вопросы."
      />
      {byDept.length ? (
        byDept.map(({ d, list }) => (
          <section key={d} className="grid gap-3">
            <h2 className={h2}>{d}</h2>
            {list.map((v) => (
              <details key={v.id} className={card}>
                <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 text-[15px] font-semibold">
                  {v.title}
                  <span className="text-sm font-normal text-muted-foreground">
                    с {formatMskDay(v.createdAt)}
                  </span>
                </summary>
                {v.description ? (
                  <p className="m-0 text-[15px] whitespace-pre-line text-muted-foreground">{v.description}</p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-3">
                    <Button type="button" size="sm" disabled>
                      Подать заявление
                    </Button>
                    <span className="text-xs text-muted-foreground">Форма заявления ещё готовится.</span>
                  </span>
                  {(departments as string[]).includes(v.department) ? (
                    <CloseVacancyButton close={closeVacancy.bind(null, v.id)} />
                  ) : null}
                </div>
              </details>
            ))}
          </section>
        ))
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Открытых вакансий сейчас нет.</p>
      )}
      {departments.length ? (
        <section className={card}>
          <h2 className={h2}>Открыть вакансию</h2>
          <VacancyForm departments={departments} submit={openVacancy} />
        </section>
      ) : null}
    </>
  );
}
