import {
  PROMOTION_FORM_PRESETS,
  QUALIFICATION_FORM_PRESETS,
  STAFF_FORM_PRESETS,
  trackDepartment,
  WEEKLY_FORM_PRESETS,
} from "@shelby/core/site";
import { listEmsForms } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { FilePenLineIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { configurableDepartments } from "@/lib/form-builder";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { CreateForm, PromotionPresets } from "./create-form";

export const metadata: Metadata = { title: "Конструктор форм" };

/**
 * Ж3 «Конструктор форм»: список форм и создание. Техадминистратор видит все формы; куратор, Head
 * и Dep Head — формы своего отдела (публикуют сразу, §13); общие — CD/DCD.
 */
export default async function FormsAdminPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin/forms");
  const departments = await configurableDepartments(viewer);
  if (!departments.length) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const all = await listEmsForms(getDb());
  const forms = all.filter((f) => departments.includes(f.department));
  const slugs = new Set(all.map((f) => f.slug));
  const missingPresets = PROMOTION_FORM_PRESETS.filter(
    (p) => departments.includes(trackDepartment(p.track)) && !slugs.has(p.slug),
  ).map((p) => p.title.replace("Отчёт на повышение | ", ""));
  const missingWeekly = WEEKLY_FORM_PRESETS.filter(
    (p) => departments.includes(p.department) && !slugs.has(p.slug),
  ).map((p) => p.title);
  const missingQualification = QUALIFICATION_FORM_PRESETS.filter(
    (p) => departments.includes(p.department) && !slugs.has(p.slug),
  ).map((p) => p.title);
  const missingStaff = departments.includes("")
    ? STAFF_FORM_PRESETS.filter((p) => !slugs.has(p.slug)).map((p) => p.title)
    : [];
  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead="Вопросы формы, кто подаёт и кто рассматривает, канал Discord. Новая версия не меняет поданные заявки."
      />
      <CreateForm departments={departments} />
      {missingPresets.length ? <PromotionPresets kind="promotion" missing={missingPresets} /> : null}
      {missingWeekly.length ? <PromotionPresets kind="weekly" missing={missingWeekly} /> : null}
      {missingQualification.length ? (
        <PromotionPresets kind="qualification" missing={missingQualification} />
      ) : null}
      {missingStaff.length ? <PromotionPresets kind="staff" missing={missingStaff} /> : null}
      {forms.length ? (
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="h-10 px-4 font-medium">Форма</th>
                <th className="h-10 px-4 font-medium">Отдел</th>
                <th className="h-10 px-4 font-medium">Состояние</th>
                <th className="h-10 px-4 font-medium">Изменена</th>
              </tr>
            </thead>
            <tbody>
              {forms.map((f) => (
                <tr key={f.id} className="row-link border-b last:border-0 hover:bg-accent/40">
                  <td className="px-4 py-3">
                    <Link href={`/admin/forms/${f.id}`} className="row-link-main font-medium text-foreground">
                      {f.title}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">/ems/forms/{f.slug}</span>
                  </td>
                  <td className="px-4 py-3">{f.department || "Общая"}</td>
                  <td className="px-4 py-3">
                    {f.archivedAt
                      ? "Снята с подачи"
                      : f.publishedVersion
                        ? `Опубликована, версия ${f.publishedVersion}`
                        : "Черновик"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                    {formatMsk(f.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <EmptyState icon={<FilePenLineIcon strokeWidth={1.75} />} title="Форм пока нет">
          Создайте форму: тексты вопросов берём из оригинальных Google Форм.
        </EmptyState>
      )}
    </>
  );
}
