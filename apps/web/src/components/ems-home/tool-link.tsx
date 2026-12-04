"use client";

import { cn } from "@shelby/ui/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useBlock } from "@/components/content/edit-provider";
import { ELink } from "@/components/content/editable";

const row =
  "group flex items-center gap-3 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50";

function Body({ label, hint, arrow = true }: { label: string; hint?: string; arrow?: boolean }) {
  return (
    <>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint ? <span className="text-sm text-muted-foreground">{hint}</span> : null}
      </span>
      {arrow ? (
        <ArrowRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
        />
      ) : null}
    </>
  );
}

/** Форма в инструментах: ссылка ✎; без адреса — «Форма появится позже». */
export function ToolForm({ k }: { k: string }) {
  const { value, editing } = useBlock(k, "link");
  if (editing) return <ELink k={k} />;
  if (!value.href)
    return (
      <div className={cn(row, "hover:border-border")} aria-disabled="true">
        <Body label={value.label} hint="Форма появится позже" arrow={false} />
      </div>
    );
  return (
    <ELink k={k} className={row}>
      {(label) => <Body label={label} />}
    </ELink>
  );
}

/** Страница сайта в инструментах: постоянная ссылка. */
export function ToolPage({ href, label, hint }: { href: string; label: string; hint?: string }) {
  return (
    <Link href={href} className={row}>
      <Body label={label} hint={hint} />
    </Link>
  );
}
