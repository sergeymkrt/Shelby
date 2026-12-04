"use client";

import { cn } from "@shelby/ui/utils";
import { ArrowUpRightIcon, BookOpenIcon, CalendarDaysIcon, HeartPulseIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import type * as React from "react";
import { useBlock } from "@/components/content/edit-provider";
import { ELink, EText } from "@/components/content/editable";

const card =
  "group grid min-h-24 content-start gap-1.5 rounded-xl border bg-card p-5 text-foreground no-underline transition-colors duration-160 hover:border-primary/50 hover:bg-accent";

function Body({
  icon,
  title,
  hint,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  hint: React.ReactNode;
}) {
  return (
    <>
      <span className="flex items-center gap-3">
        <span className="text-primary [&_svg]:size-5">{icon}</span>
        <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">{title}</span>
        <ArrowUpRightIcon
          className="ml-auto size-4 text-muted-foreground transition-colors group-hover:text-primary"
          strokeWidth={1.75}
        />
      </span>
      <span className="text-sm text-muted-foreground">{hint}</span>
    </>
  );
}

/** Карточка-ссылка на свою страницу; в режиме ✎ — подписи редактируются, ссылка неактивна. */
function InternalAction({
  href,
  icon,
  title,
  hint,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  const { editing } = useBlock(title, "text");
  const body = <Body icon={icon} title={<EText k={title} />} hint={<EText k={hint} />} />;
  return editing ? (
    <div className={card}>{body}</div>
  ) : (
    <Link href={href} className={card}>
      {body}
    </Link>
  );
}

/** «Вступить в семью» — ссылка на процедуру в Discord Shelby; пока ссылки нет, карточка без перехода. */
function JoinFamily() {
  const { value, editing } = useBlock("action.joinFamily", "link");
  const icon = <UsersIcon strokeWidth={1.75} />;
  if (editing)
    return (
      <div className={card}>
        <Body icon={icon} title="Вступить в семью" hint={<EText k="action.joinFamily.hint" />} />
        <ELink k="action.joinFamily" />
      </div>
    );
  if (!value.href)
    return (
      <div className={cn(card, "hover:border-border hover:bg-card")} aria-disabled="true">
        <Body icon={icon} title={value.label} hint="Ссылка на заявку появится позже" />
      </div>
    );
  return (
    <ELink k="action.joinFamily" className={card}>
      {(label) => <Body icon={icon} title={label} hint={<EText k="action.joinFamily.hint" />} />}
    </ELink>
  );
}

/**
 * Быстрые действия А1. Порядок закреплён ТЗ (приёмка 2): «Вступить в EMS | Вступить в семью»,
 * «Устав EMS | Общий календарь». Сетка 2×2, на телефоне — столбец в том же порядке.
 */
export function QuickActions() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="quick-actions">
      <InternalAction
        href="/ems/forms"
        icon={<HeartPulseIcon strokeWidth={1.75} />}
        title="action.joinEms"
        hint="action.joinEms.hint"
      />
      <JoinFamily />
      <InternalAction
        href="/ems/charter"
        icon={<BookOpenIcon strokeWidth={1.75} />}
        title="action.charter"
        hint="action.charter.hint"
      />
      <InternalAction
        href="/calendar"
        icon={<CalendarDaysIcon strokeWidth={1.75} />}
        title="action.calendar"
        hint="action.calendar.hint"
      />
    </div>
  );
}
