import {
  EMS_DEPARTMENTS,
  FORM_RIGHTS_OBJECT_TITLE,
  type FormRightsObject,
  richToPlain,
} from "@shelby/core/site";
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

/**
 * Б6 «Заявления и услуги»: опубликованные формы. Формы для всех видны всем (подать — после входа),
 * формы сотрудников — сотрудникам EMS: общие и своего отдела (`canSeeForm`).
 */
export default async function FormsPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/forms");
  const rank = viewer.discordId ? await getEmsRank(getDb(), viewer.discordId) : null;
  const rows = (await listPublishedEmsForms(getDb())).filter((r) => isFormListed(viewer, r.form, rank));
  const groups = [
    { title: "Для всех", rows: rows.filter((r) => r.form.audience === "signed-in") },
    { title: "Для тех, кто не в EMS", rows: rows.filter((r) => r.form.audience === "outside") },
    { title: "Общие EMS", rows: rows.filter((r) => r.form.audience === "ems" && !r.form.department) },
    ...EMS_DEPARTMENTS.map((d) => ({
      title: d,
      rows: rows.filter((r) => r.form.audience === "ems" && r.form.department === d),
    })),
  ].filter((g) => g.rows.length);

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
                <li key={form.id}>
                  <Link
                    href={`/ems/forms/${form.slug}`}
                    className="group grid min-h-24 content-start gap-1.5 rounded-xl border bg-card p-5 text-foreground no-underline transition-colors hover:border-primary/50 hover:bg-accent"
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">
                        {version.title}
                      </span>
                      <ArrowUpRightIcon
                        className="ml-auto size-4 text-muted-foreground group-hover:text-primary"
                        strokeWidth={1.75}
                      />
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {richToPlain(form.description) ||
                        FORM_RIGHTS_OBJECT_TITLE[form.rightsObject as FormRightsObject] ||
                        "Заявление"}
                    </span>
                  </Link>
                </li>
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
