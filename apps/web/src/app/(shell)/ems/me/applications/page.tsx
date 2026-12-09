import {
  canOpen,
  SUBMISSION_STATUS_TITLE,
  SUBMISSION_STATUSES,
  type SubmissionStatus,
} from "@shelby/core/site";
import { listEmsFillDrafts, listMyEmsSubmissions } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { FilesIcon, Trash2Icon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { StatusBadge } from "@/components/forms/status-badge";
import { LateBadge } from "@/components/reports/late-badge";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { deleteFillDraft } from "@/lib/form-actions";
import { SubmitButton } from "@/components/submit-button";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Мои заявления" };

const PAGE_SIZE = 30;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const chip = (active: boolean) =>
  `inline-flex h-8 items-center rounded-full border px-3 text-[13px] no-underline ${
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground"
  }`;

/** В3 «Мои заявления»: черновики, поданные с фильтрами по статусу и вся история. */
export default async function MyApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; before?: string | string[] }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/applications");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const params = await searchParams;
  const raw = first(params.status);
  const status = (SUBMISSION_STATUSES as readonly string[]).includes(raw ?? "")
    ? (raw as SubmissionStatus)
    : null;
  const before = Number(first(params.before)) || undefined;
  const db = getDb();
  const [drafts, rows] = await Promise.all([
    status || before ? Promise.resolve([]) : listEmsFillDrafts(db, viewer.discordId),
    listMyEmsSubmissions(db, viewer.discordId, {
      statuses: status ? [status] : undefined,
      before,
      limit: PAGE_SIZE + 1,
    }),
  ]);
  const shown = rows.slice(0, PAGE_SIZE);
  const href = (s: SubmissionStatus | null, b?: number) => {
    const q = new URLSearchParams();
    if (s) q.set("status", s);
    if (b) q.set("before", String(b));
    const str = q.toString();
    return str ? `${page.path}?${str}` : page.path;
  };

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Заявления" }, { label: page.title }]}
        title={page.title}
        lead="Пока заявление не взяли на рассмотрение, его можно изменить или отозвать."
        actions={
          <Link href="/ems/forms" className="text-sm text-amber-300">
            Подать заявление
          </Link>
        }
      />

      {drafts.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Черновики</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {drafts.map(({ draft, form }) => (
              <li key={form.id} className="flex items-stretch gap-2">
                <Link
                  href={`/ems/forms/${form.slug}`}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-xl border bg-card px-5 py-4 text-foreground no-underline hover:bg-accent"
                >
                  <StatusBadge status="draft" />
                  <span className="font-medium">{form.title}</span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    сохранён {formatMsk(draft.updatedAt)}
                  </span>
                </Link>
                <form action={deleteFillDraft.bind(null, form.id)} className="contents">
                  <SubmitButton
                    variant="ghost"
                    aria-label={`Удалить черновик «${form.title}»`}
                    title="Удалить черновик"
                    className="h-auto w-12 shrink-0 rounded-xl border bg-card text-muted-foreground hover:bg-accent hover:text-destructive"
                  >
                    <Trash2Icon className="size-4" />
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <nav aria-label="Фильтр по статусу" className="flex flex-wrap gap-2">
        <Link href={href(null)} aria-current={!status ? "page" : undefined} className={chip(!status)}>
          Все
        </Link>
        {SUBMISSION_STATUSES.map((s) => (
          <Link
            key={s}
            href={href(s)}
            aria-current={s === status ? "page" : undefined}
            className={chip(s === status)}
          >
            {SUBMISSION_STATUS_TITLE[s]}
          </Link>
        ))}
      </nav>

      {shown.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {shown.map(({ submission: s, form }) => (
            <li key={s.id}>
              <Link
                href={`/r/${s.token}`}
                className="grid gap-1 rounded-xl border bg-card px-5 py-4 text-foreground no-underline hover:bg-accent"
              >
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-sm text-muted-foreground">№{s.id}</span>
                  <span className="font-medium">{form.title}</span>
                  <StatusBadge
                    status={s.status as SubmissionStatus}
                    label={form.staffKind === "hs_help" && s.status === "approved" ? "Отправлено" : undefined}
                  />
                  {s.late ? <LateBadge /> : null}
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {formatMsk(s.createdAt)}
                  </span>
                </span>
                {s.decisionComment && (s.status === "rejected" || s.status === "revision") ? (
                  <span className="text-sm text-muted-foreground">
                    <RichLine text={s.decisionComment} />
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<FilesIcon strokeWidth={1.75} />} title="Заявлений нет">
          {status ? "С этим статусом заявлений нет." : "Поданные заявления появятся здесь."}
        </EmptyState>
      )}

      <div className="flex gap-3">
        {before ? (
          <Link href={href(status)} className="text-sm text-amber-300">
            К новым
          </Link>
        ) : null}
        {rows.length > PAGE_SIZE ? (
          <Link href={href(status, shown.at(-1)!.submission.id)} className="text-sm text-amber-300">
            Раньше
          </Link>
        ) : null}
      </div>
    </>
  );
}
