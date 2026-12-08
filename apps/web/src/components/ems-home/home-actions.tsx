import { canOpen, type PersonalTools, type SiteViewer } from "@shelby/core/site";
import {
  CalendarOffIcon,
  ChartColumnIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  ClockIcon,
  LandmarkIcon,
  type LucideIcon,
  NotebookPenIcon,
  TrendingUpIcon,
  UserCogIcon,
} from "lucide-react";
import Link from "next/link";
import { pageByPath } from "@/lib/pages";

interface HomeAction {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Частые действия по роли: CD и DCD — управление, проверяющим — отчёты, остальным — их личные дела. */
export function homeActions(
  tools: PersonalTools | null,
  access: SiteViewer,
  closed: readonly string[],
): HomeAction[] {
  if (!tools) return [];
  const review = { href: "/ems/work/reports", label: "Проверить отчёты", icon: ClipboardCheckIcon };
  const list: (HomeAction | false)[] = tools.chief
    ? [
        { href: "/ems/work/management", label: "Панель руководства", icon: LandmarkIcon },
        review,
        { href: "/ems/work/personnel", label: "Кадровые действия", icon: UserCogIcon },
        { href: "/ems/work/ratings", label: "Рейтинги и премии", icon: ChartColumnIcon },
      ]
    : [
        access.emsStaff && review,
        tools.weekly && { href: "/ems/me/rank", label: "Сдать недельник", icon: ClipboardListIcon },
        tools.promotion && { href: "/ems/me/rank", label: "Повыситься", icon: TrendingUpIcon },
        tools.exams && { href: "/ems/me/exams", label: "Записаться на экзамен", icon: NotebookPenIcon },
        tools.absences && { href: "/ems/me/absences", label: "Взять отпуск", icon: CalendarOffIcon },
        tools.duty && { href: "/ems/work/duty", label: "Начать дежурство", icon: ClockIcon },
      ];
  return list.filter(
    (x): x is HomeAction =>
      x !== false && canOpen(access, pageByPath(x.href).audience) && !closed.includes(x.href),
  );
}

export function HomeActions({ actions }: { actions: readonly HomeAction[] }) {
  if (!actions.length) return null;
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
