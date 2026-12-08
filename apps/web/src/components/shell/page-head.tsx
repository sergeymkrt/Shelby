import Link from "next/link";
import type * as React from "react";

/** Шапка страницы кабинета: хлебные крошки, надзаголовок, заголовок 28px, пояснение, действия. */
export function PageHead({
  crumbs,
  overline,
  title,
  lead,
  actions,
}: {
  crumbs?: { href?: string; label: string }[];
  overline?: string;
  title: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="grid gap-3">
      {crumbs?.length ? (
        <nav aria-label="Путь">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[13px] text-muted-foreground">
            {crumbs.map((c, i) => (
              <li
                key={i}
                className="flex items-center gap-1.5 [&+&]:before:text-ink-500 [&+&]:before:content-['/']"
              >
                {c.href ? (
                  <Link href={c.href} className="text-inherit no-underline hover:text-foreground">
                    {c.label}
                  </Link>
                ) : (
                  <span
                    aria-current={i === crumbs.length - 1 ? "page" : undefined}
                    className={i === crumbs.length - 1 ? "text-foreground" : undefined}
                  >
                    {c.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          {overline ? <p className="eyebrow m-0 text-primary">{overline}</p> : null}
          <h1 className="m-0 font-display text-2xl leading-[1.15] font-bold tracking-[-0.025em] text-balance md:text-[28px]">
            {title}
          </h1>
          {lead ? <div className="max-w-[65ch] text-[15px] text-muted-foreground">{lead}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
