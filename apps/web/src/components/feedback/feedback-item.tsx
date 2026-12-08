import {
  FEEDBACK_KIND_TITLE,
  FEEDBACK_STATUS_TITLE,
  isFeedbackKind,
  isFeedbackStatus,
} from "@shelby/core/site";
import type { FeedbackRow } from "@shelby/db/site";
import Link from "next/link";
import type * as React from "react";
import { formatMsk } from "@/lib/format";
import { RichText } from "@/components/content/rich-text";

const STATUS_TONE: Record<string, string> = {
  new: "border-primary/60 text-amber-300",
  in_progress: "border-info/60 text-info",
  done: "border-success/60 text-success",
  wontfix: "text-muted-foreground",
};

/** Замечание: вид, номер, статус, автор, страница, текст, скриншоты, ответ. `children` — разбор (админка). */
export function FeedbackItem({
  item,
  showAuthor = false,
  children,
}: {
  item: FeedbackRow;
  showAuthor?: boolean;
  children?: React.ReactNode;
}) {
  const kind = isFeedbackKind(item.kind) ? FEEDBACK_KIND_TITLE[item.kind].title : item.kind;
  const status = isFeedbackStatus(item.status) ? FEEDBACK_STATUS_TITLE[item.status] : item.status;
  return (
    <article id={`f${item.id}`} className="grid scroll-mt-20 gap-3 rounded-xl border bg-card p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">
          {kind} №{item.id}
        </span>
        <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_TONE[item.status] ?? ""}`}>
          {status}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{formatMsk(item.createdAt)}</span>
        {showAuthor ? <span className="text-xs text-muted-foreground">{item.authorName}</span> : null}
        {item.page ? (
          <Link href={item.page} className="font-mono text-xs text-amber-300 no-underline hover:underline">
            {item.page}
          </Link>
        ) : null}
      </header>
      <RichText text={item.text} className="text-sm" />
      {item.files.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {item.files.map((key) => (
            <li key={key}>
              <a href={`/media/${key}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- картинка из бакета через /media */}
                <img
                  src={`/media/${key}`}
                  alt="Скриншот"
                  className="h-24 w-40 rounded-md border object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {item.reply ? (
        <div className="rounded-lg border-l-4 border-primary/60 bg-muted px-3 py-2 text-sm">
          <span className="block text-xs text-muted-foreground">Ответ</span>
          <RichText text={item.reply} className="text-sm" />
        </div>
      ) : null}
      {children}
    </article>
  );
}
