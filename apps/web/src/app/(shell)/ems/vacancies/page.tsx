import { canOpen, EMS_DEPARTMENTS, positionOption } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { openPositionForm } from "@/app/(shell)/admin/forms/actions";
import { Denied } from "@/components/denied";
import { CloseVacancyButton, VacancyForm } from "@/components/personnel/personnel-forms";
import { PageHead } from "@/components/shell/page-head";
import { canConfigureForms } from "@/lib/form-builder";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getPositionForm, openVacancies, positionApplications, vacancyOptions } from "@/lib/personnel";
import { closeVacancy, openVacancy } from "@/lib/personnel-actions";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Вакансии" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

/**
 * Вакансии (В2 «Заявление на должность»): открытые должности по отделам. Открывают и закрывают
 * по должности (№89, `managesVacancy`); сами по сроку не закрываются. Заявление — одна анкета на все
 * вакансии, вопросы правят CD/DCD в конструкторе (№86).
 */
export default async function VacanciesPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/vacancies");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const [vacancies, options, form, editsForm, groups] = await Promise.all([
    openVacancies(),
    vacancyOptions(viewer),
    getPositionForm(),
    canConfigureForms(viewer, ""),
    positionApplications(viewer),
  ]);
  const applied = new Map(groups.map((g) => [g.vacancy, g.list.length]));
  const manages = (v: { department: string; title: string }) =>
    options.some((x) => x.department === v.department && x.titles.includes(v.title));
  const ready = form?.publishedVersion ? form : null;
  const byDept = EMS_DEPARTMENTS.map((d) => ({
    d,
    list: vacancies.filter((v) => v.department === d),
  })).filter((x) => x.list.length);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead="Открытые должности отделов. Выберите вакансию и подайте заявление."
        actions={
          editsForm ? (
            <form action={openPositionForm}>
              <SubmitButton size="sm" variant="secondary">
                {form ? "Вопросы анкеты" : "Создать анкету"}
              </SubmitButton>
            </form>
          ) : null
        }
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
                {v.description ? <RichText text={v.description} className="text-muted-foreground" /> : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-3">
                    {ready ? (
                      <Button asChild size="sm">
                        <Link
                          href={`/ems/forms/${ready.slug}?vacancy=${encodeURIComponent(positionOption(v))}`}
                        >
                          Подать заявление
                        </Link>
                      </Button>
                    ) : (
                      <>
                        <Button type="button" size="sm" disabled>
                          Подать заявление
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          {editsForm
                            ? "Анкета не опубликована: допишите вопросы кнопкой вверху страницы."
                            : "Форма заявления ещё готовится."}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-3">
                    {applied.get(positionOption(v)) ? (
                      <Link
                        href={`/ems/work/personnel?tab=positions#${encodeURIComponent(positionOption(v))}`}
                        className="text-sm text-amber-300 no-underline hover:underline"
                      >
                        Заявления: {applied.get(positionOption(v))}
                      </Link>
                    ) : null}
                    {manages(v) ? <CloseVacancyButton close={closeVacancy.bind(null, v.id)} /> : null}
                  </span>
                </div>
              </details>
            ))}
          </section>
        ))
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Открытых вакансий сейчас нет.</p>
      )}
      {options.length ? (
        <section className={card}>
          <h2 className={h2}>Открыть вакансию</h2>
          <VacancyForm options={options} submit={openVacancy} />
        </section>
      ) : null}
    </>
  );
}
