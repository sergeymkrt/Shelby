import { randomBytes } from "node:crypto";
import { type FormAnswers, POSITION_QUESTION, withOpenVacancies } from "@shelby/core/site";
import {
  getEmsFillDraft,
  getEmsFormBySlug,
  getEmsFormVersion,
  getEmsSubmissionByToken,
} from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { FilePenLineIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormFill } from "@/components/forms/form-fill";
import { FormPreview } from "@/components/forms/form-preview";
import { LoginButton } from "@/components/login-button";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditForm } from "@/lib/form-builder";
import {
  answersOf,
  authorIdentity,
  canSubmit,
  isPromotionForm,
  openVacancyOptions,
  schemaOf,
  staffKindOf,
} from "@/lib/forms";
import { seniorStaffOptions } from "@/lib/personnel";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ retry?: string | string[]; vacancy?: string | string[] }>;
};

async function load(slug: string) {
  const form = await getEmsFormBySlug(getDb(), slug);
  if (!form?.publishedVersion) return null;
  const version = await getEmsFormVersion(getDb(), form.id, form.publishedVersion);
  return version ? { form, version } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load((await params).slug);
  return { title: found?.version.title ?? "Форма" };
}

/**
 * Заполнение формы (§8.1). Последняя опубликованная версия; черновик сохраняется сам. `?retry=<ссылка>` —
 * новая попытка после отказа: ответы берутся из прошлой заявки, заявки связываются (§8.2).
 */
export default async function FillPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const found = await load(slug);
  if (!found) notFound();
  const { form, version } = found;
  const viewer = await getViewer();
  const path = `/ems/forms/${slug}`;
  const crumbs = [
    { href: "/ems", label: "EMS" },
    { href: "/ems/forms", label: "Заявления и услуги" },
    { label: version.title },
  ];
  const head = (
    <PageHead
      crumbs={crumbs}
      overline={form.department ? `Форма · ${form.department}` : "Форма"}
      title={version.title}
      lead={form.description ? <RichText text={form.description} /> : undefined}
      actions={
        (await canEditForm(viewer, form)) ? (
          <Button asChild size="sm" variant="secondary">
            <Link href={`/admin/forms/${form.id}`}>Изменить вопросы</Link>
          </Button>
        ) : null
      }
    />
  );

  const allowed = await canSubmit(viewer, form);
  if (!allowed.ok) {
    // Техадминистратор без должности смотрит вопросы отчётов на повышение, но не подаёт их.
    if (viewer.access.admin && isPromotionForm(form) && !form.archivedAt)
      return (
        <>
          {head}
          <FormPreview schema={schemaOf(version.schema)} />
        </>
      );
    return (
      <>
        {head}
        <EmptyState
          icon={<FilePenLineIcon strokeWidth={1.75} />}
          title={viewer.discordId ? "Подать нельзя" : "Нужно войти"}
          actions={viewer.discordId ? null : <LoginButton next={path} />}
        >
          {allowed.reason}
        </EmptyState>
      </>
    );
  }

  const me = viewer.discordId!;
  const draft = await getEmsFillDraft(getDb(), form.id, me);
  let initial: FormAnswers = draft ? answersOf(draft.answers) : {};
  let parentId = draft?.parentId ?? null;
  const retry = (await searchParams).retry;
  if (typeof retry === "string") {
    const parent = await getEmsSubmissionByToken(getDb(), retry);
    if (parent && parent.authorId === me && parent.formId === form.id && parent.status === "rejected") {
      parentId = parent.id;
      if (!draft || draft.parentId !== parent.id) initial = answersOf(parent.answers);
    }
  }

  let schema = schemaOf(version.schema);
  if (staffKindOf(form) === "position") {
    const open = await openVacancyOptions();
    schema = withOpenVacancies(schema, open);
    const vacancy = (await searchParams).vacancy;
    if (typeof vacancy === "string" && open.includes(vacancy))
      initial = { ...initial, [POSITION_QUESTION]: vacancy };
  }

  return (
    <>
      {head}
      {allowed.rank ? (
        <p
          role="note"
          className="m-0 flex max-w-[760px] flex-wrap items-baseline gap-x-3 rounded-md border bg-card px-4 py-3 text-sm"
        >
          <span className="eyebrow text-[11px] text-primary">Повышение</span>
          <span className="font-mono text-[15px] font-semibold">
            {allowed.rank.from} → {allowed.rank.to} ранг
          </span>
          <span className="text-muted-foreground">Ранги подставлены по вашему профилю.</span>
        </p>
      ) : null}
      {allowed.staff ? (
        <p
          role="note"
          className="m-0 flex max-w-[760px] flex-wrap items-baseline gap-x-3 rounded-md border bg-card px-4 py-3 text-sm"
        >
          <span className="eyebrow text-[11px] text-primary">Сейчас</span>
          <span className="font-mono text-[15px] font-semibold">
            {allowed.staff.department ?? "без отдела"} ·{" "}
            {allowed.staff.rank === null ? "ранг не выдан" : `${allowed.staff.rank} ранг`}
          </span>
          <span className="text-muted-foreground">Отдел и ранг подставлены по вашему профилю.</span>
        </p>
      ) : null}
      {parentId ? (
        <p
          role="note"
          className="m-0 max-w-[760px] rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm"
        >
          Новая попытка после отказа по заявлению №{parentId}: ответы перенесены, поправьте и отправьте.
        </p>
      ) : null}
      <FormFill
        formId={form.id}
        schema={schema}
        initial={initial}
        identity={authorIdentity(viewer)}
        mode={{ kind: "new", parentId, submitKey: randomBytes(18).toString("base64url") }}
        helpers={
          staffKindOf(form) === "hs_help"
            ? (await seniorStaffOptions()).filter((p) => p.discordId !== me)
            : undefined
        }
      />
    </>
  );
}
