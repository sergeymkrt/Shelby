import { CalendarOffIcon, ClipboardListIcon, ClockIcon, NotebookPenIcon, TrendingUpIcon } from "lucide-react";
import Link from "next/link";

/** Частые действия на главной EMS: недельник — у кого он есть, экзамен — у кого есть куда записаться. */
export function HomeActions({ weekly, exams }: { weekly: boolean; exams: boolean }) {
  const actions = [
    ...(weekly ? [{ href: "/ems/me/rank", label: "Сдать недельник", icon: ClipboardListIcon }] : []),
    { href: "/ems/me/rank", label: "Повыситься", icon: TrendingUpIcon },
    ...(exams ? [{ href: "/ems/me/exams", label: "Записаться на экзамен", icon: NotebookPenIcon }] : []),
    { href: "/ems/me/absences", label: "Взять отпуск", icon: CalendarOffIcon },
    { href: "/ems/work/duty", label: "Начать дежурство", icon: ClockIcon },
  ];
  return (
    <nav aria-label="Частые действия" className="flex flex-wrap gap-3">
      {actions.map((a) => (
        <Link
          key={a.label}
          href={a.href}
          className="group flex min-h-14 min-w-[150px] flex-1 items-center gap-3 rounded-xl border bg-card px-4 py-3 text-[15px] font-semibold text-foreground no-underline transition-colors duration-160 hover:border-primary/50 hover:bg-accent"
        >
          <a.icon aria-hidden className="size-5 shrink-0 text-primary" strokeWidth={1.75} />
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
