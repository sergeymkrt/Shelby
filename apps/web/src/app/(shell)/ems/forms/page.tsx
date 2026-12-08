import { FORM_RIGHTS_OBJECT_TITLE, type FormRightsObject, richToPlain } from "@shelby/core/site";
import { getEmsRank, listPublishedEmsForms } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { ArrowUpRightIcon, FilePenLineIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { isFormListed } from "@/lib/forms";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Заявления и услуги" };

type Row = Awaited<ReturnType<typeof listPublishedEmsForms>>[number];
interface Group {
  title: string;
  rows: Row[];
  links?: { href: string; label: string; hint: string }[];
}
const filled = (groups: Group[]) => groups.filter((g) => g.rows.length || g.links?.length);

const guestGroups = (rows: Row[]): Group[] =>
  filled([
    { title: "Для тех, кто не в EMS", rows: rows.filter((r) => r.form.audience === "outside") },
    { title: "Для всех", rows: rows.filter((r) => r.form.audience === "signed-in") },
  ]);

/** Сотруднику — по делу, а не по отделам: отчёты, кадры, рабочее время (группы прежних «Инструментов», В2). */
function staffGroups(rows: Row[]): Group[] {
  const kind = ({ form }: Row) => {
    if (form.audience !== "ems") return form.audience;
    if (form.reportKind || form.staffKind === "hs_help") return "report";
    if (form.slug === "therapist-application") return "staff";
    if (form.slug.startsWith("therapist-")) return "report";
    return form.staffKind ? "staff" : "other";
  };
  const of = (k: string) => rows.filter((r) => kind(r) === k);
  return filled([
    { title: "Отчёты", rows: of("report") },
    {
      title: "Отпуск и рабочее время",
      rows: [],
      links: [
        { href: "/ems/me/absences?kind=break", label: "Перерыв / обед", hint: "Отойти во время смены" },
        { href: "/ems/me/absences?kind=ic", label: "IC-отпуск", hint: "Заявка на отпуск" },
        { href: "/ems/me/absences?kind=ooc", label: "OOC-отпуск", hint: "Заявка на отпуск" },
      ],
    },
    {
      title: "Кадровые заявления",
      rows: of("staff"),
      links: [{ href: "/ems/vacancies", label: "Вакансии", hint: "Открытые должности отделов" }],
    },
    { title: "Другие заявления EMS", rows: of("other") },
    { title: "Для всех", rows: of("signed-in") },
    { title: "Для тех, кто не в EMS", rows: of("outside") },
  ]);
}

function Card({ href, title, hint }: { href: string; title: string; hint: string }) {
  return (
    <li>
      <Link
        href={href}
        className="group grid h-full min-h-24 content-start gap-1.5 rounded-xl border bg-card p-5 text-foreground no-underline transition-colors hover:border-primary/50 hover:bg-accent"
      >
        <span className="flex items-center gap-3">
          <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">{title}</span>
          <ArrowUpRightIcon
            className="ml-auto size-4 text-muted-foreground group-hover:text-primary"
            strokeWidth={1.75}
          />
        </span>
        <span className="text-sm text-muted-foreground">{hint}</span>
      </Link>
    </li>
  );
}

/**
 * Б6 «Заявления и услуги»: опубликованные формы. Формы для всех видны всем (подать — после входа),
 * формы сотрудников — сотрудникам EMS: общие и своего отдела (`canSeeForm`).
 */
export default async function FormsPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/forms");
  const rank = viewer.discordId ? await getEmsRank(getDb(), viewer.discordId) : null;
  const rows = (await listPublishedEmsForms(getDb())).filter((r) => isFormListed(viewer, r.form, rank));
  const groups = viewer.access.ems || viewer.access.admin ? staffGroups(rows) : guestGroups(rows);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead={
          viewer.access.signedIn
            ? "Выберите форму."
            : "Выберите форму. Подать можно после входа через Discord."
        }
      />
      {groups.length ? (
        groups.map((g) => (
          <section key={g.title} className="grid gap-3">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{g.title}</h2>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              {g.rows.map(({ form, version }) => (
                <Card
                  key={form.id}
                  href={`/ems/forms/${form.slug}`}
                  title={version.title}
                  hint={
                    richToPlain(form.description) ||
                    FORM_RIGHTS_OBJECT_TITLE[form.rightsObject as FormRightsObject] ||
                    "Заявление"
                  }
                />
              ))}
              {g.links?.map((l) => (
                <Card key={l.href} href={l.href} title={l.label} hint={l.hint} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <EmptyState icon={<FilePenLineIcon strokeWidth={1.75} />} title="Форм пока нет">
          Формы появятся здесь, когда их опубликуют в конструкторе.
        </EmptyState>
      )}
    </>
  );
}
