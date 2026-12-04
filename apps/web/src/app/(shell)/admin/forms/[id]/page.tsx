import { type FormAudience, type SubmissionStatus } from "@shelby/core/site";
import {
  countEmsFormSubmissions,
  getEmsForm,
  getEmsMemberNames,
  listEmsChannels,
  listEmsFormSubmissions,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/denied";
import { FormBuilder } from "@/components/forms/form-builder";
import { StatusBadge } from "@/components/forms/status-badge";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditForm, configurableDepartments } from "@/lib/form-builder";
import { formatMsk } from "@/lib/format";
import { schemaOf } from "@/lib/forms";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { CloneForm, DeleteForm } from "./form-manage";

export const metadata: Metadata = { title: "Форма" };

/** Ж3: редактор одной формы и её заявки (ссылки на карточки /r/…). */
export default async function FormAdminPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const form = await getEmsForm(db, id);
  if (!form) notFound();
  const viewer = await getViewer();
  const page = pageByPath("/admin/forms/[id]");
  if (!(await canEditForm(viewer, form)))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/admin/forms/${id}`} />;

  const [departments, channels, submissions, submissionCount] = await Promise.all([
    configurableDepartments(viewer),
    listEmsChannels(db),
    listEmsFormSubmissions(db, id),
    countEmsFormSubmissions(db, id),
  ]);
  const names = form.anonymous
    ? new Map<string, string>()
    : await getEmsMemberNames(
        db,
        submissions.map((s) => s.authorId),
      );

  return (
    <>
      <PageHead
        crumbs={[
          { label: "Администрирование" },
          { href: "/admin/forms", label: "Конструктор форм" },
          { label: form.title },
        ]}
        overline={form.publishedVersion ? `Ж3 · версия ${form.publishedVersion}` : "Ж3 · черновик"}
        title={form.title}
        lead={
          <>
            Адрес формы:{" "}
            <Link href={`/ems/forms/${form.slug}`} className="font-mono text-amber-300">
              /ems/forms/{form.slug}
            </Link>
            {form.archivedAt
              ? " · снята с подачи"
              : form.publishedVersion
                ? ""
                : " · появится после публикации"}
          </>
        }
      />
      <FormBuilder
        formId={form.id}
        revision={form.draftRevision}
        settings={{
          title: form.title,
          description: form.description,
          department: form.department,
          audience: form.audience as FormAudience,
          rightsObject: form.rightsObject,
          reportKind: form.reportKind,
          anonymous: form.anonymous,
          channelId: form.channelId,
        }}
        schema={schemaOf(form.draft)}
        departments={departments}
        channels={channels.map((c) => ({
          id: c.channelId,
          label: `${c.parentName ? `${c.parentName} / ` : ""}#${c.name}`,
        }))}
        published={form.publishedVersion}
        archived={!!form.archivedAt}
      />

      <section className="grid gap-3">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Заявки формы</h2>
        {submissions.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {submissions.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/r/${s.token}`}
                  className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-5 py-3 text-foreground no-underline hover:bg-accent"
                >
                  <span className="font-mono text-sm text-muted-foreground">№{s.id}</span>
                  <span>
                    {form.anonymous ? "Анонимно" : (s.authorName ?? names.get(s.authorId) ?? s.authorId)}
                  </span>
                  <StatusBadge status={s.status as SubmissionStatus} />
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {formatMsk(s.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Заявок пока нет.</p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <CloneForm
          formId={form.id}
          title={form.title}
          slug={form.slug}
          department={form.department}
          departments={departments}
        />
        <DeleteForm
          formId={form.id}
          title={form.title}
          submissions={submissionCount}
          admin={viewer.access.admin}
        />
      </div>
    </>
  );
}
