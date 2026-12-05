import { canOpen, FEEDBACK_STATUS_TITLE, FEEDBACK_STATUSES, type FeedbackStatus } from "@shelby/core/site";
import { countFeedbackByStatus, listFeedback } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { MessageSquareWarningIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { FeedbackItem } from "@/components/feedback/feedback-item";
import { FeedbackReview } from "@/components/feedback/feedback-review";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Замечания" };

const PAGE_SIZE = 30;
/** Вкладки: открытые (новые и в работе) — по умолчанию; дальше по статусам и все. */
const TABS = ["open", ...FEEDBACK_STATUSES, "all"] as const;
type Tab = (typeof TABS)[number];
const TAB_TITLE: Record<Tab, string> = { open: "Открытые", ...FEEDBACK_STATUS_TITLE, all: "Все" };
const statusesOf = (t: Tab): FeedbackStatus[] =>
  t === "open" ? ["new", "in_progress"] : t === "all" ? [] : [t];

/**
 * Ж7 «Замечания»: ошибки, поправки и идеи тестеров и пользователей (кнопка в Header и «Помощь»).
 * Статус и ответ автору — автор получает уведомление.
 */
export default async function FeedbackAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; before?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/admin/feedback");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "open";
  const before = Number(sp.before) || undefined;
  const db = getDb();
  const [rows, counts] = await Promise.all([
    listFeedback(db, { statuses: statusesOf(tab), before, limit: PAGE_SIZE + 1 }),
    countFeedbackByStatus(db),
  ]);
  const shown = rows.slice(0, PAGE_SIZE);
  const count = (t: Tab) =>
    t === "all"
      ? Object.values(counts).reduce((a, b) => a + b, 0)
      : statusesOf(t).reduce((n, s) => n + (counts[s] ?? 0), 0);
  const href = (t: Tab, b?: number) => {
    const q = new URLSearchParams();
    if (t !== "open") q.set("tab", t);
    if (b) q.set("before", String(b));
    const s = q.toString();
    return `/admin/feedback${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        overline={page.code}
        title={page.title}
        lead="Ошибки, поправки и идеи от тестеров и пользователей. Статус и ответ увидит автор — придёт уведомление."
      />
      <nav aria-label="Статус" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t}
            href={href(t)}
            aria-current={t === tab ? "page" : undefined}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] no-underline ${
              t === tab ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {TAB_TITLE[t]}
            <span className="font-mono text-xs">{count(t)}</span>
          </Link>
        ))}
      </nav>
      {shown.length ? (
        <div className="grid gap-3">
          {shown.map((f) => (
            <FeedbackItem key={f.id} item={f} showAuthor>
              <FeedbackReview id={f.id} status={f.status} reply={f.reply} />
            </FeedbackItem>
          ))}
        </div>
      ) : (
        <EmptyState icon={<MessageSquareWarningIcon strokeWidth={1.75} />} title="Замечаний нет">
          Здесь появится то, что отправят через кнопку в шапке сайта или страницу «Помощь».
        </EmptyState>
      )}
      <div className="flex gap-3">
        {before ? (
          <Link href={href(tab)} className="text-sm text-amber-300">
            К новым
          </Link>
        ) : null}
        {rows.length > PAGE_SIZE ? (
          <Link href={href(tab, shown.at(-1)!.id)} className="text-sm text-amber-300">
            Раньше
          </Link>
        ) : null}
      </div>
    </>
  );
}
