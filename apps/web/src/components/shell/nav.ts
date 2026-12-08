import { canOpen, emsEntryPath, type SiteViewer } from "@shelby/core/site";
import {
  AwardIcon,
  BadgeCheckIcon,
  BellIcon,
  BookOpenCheckIcon,
  BookOpenIcon,
  BookTextIcon,
  BotIcon,
  BriefcaseIcon,
  ChartColumnIcon,
  ClockIcon,
  LandmarkIcon,
  ListChecksIcon,
  MessageSquareWarningIcon,
  StethoscopeIcon,
  UserCogIcon,
  Building2Icon,
  CalendarDaysIcon,
  CalendarClockIcon,
  CalendarOffIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  FilePenLineIcon,
  FilesIcon,
  GavelIcon,
  FolderOpenIcon,
  HandCoinsIcon,
  HistoryIcon,
  HouseIcon,
  InfoIcon,
  LayoutDashboardIcon,
  LifeBuoyIcon,
  type LucideIcon,
  MessagesSquareIcon,
  NotebookPenIcon,
  PartyPopperIcon,
  ReceiptIcon,
  RulerIcon,
  ScaleIcon,
  ScrollTextIcon,
  ShieldHalfIcon,
  ShieldIcon,
  SirenIcon,
  TrendingUpIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from "lucide-react";
import { navLabel, pageByPath, type SiteSection } from "@/lib/pages";

/** Пункт левой панели. Название и доступ берутся из каталога страниц. Иконку пункта внутри группы
 * панель не рисует, она нужна, когда пункт закреплён. */
export interface NavItem {
  href: string;
  label: string;
  icon?: LucideIcon;
}

export interface NavGroup {
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

export interface NavSection {
  /** Надпись над разделом; у первого раздела может не быть. */
  label?: string;
  items: (NavItem | NavGroup)[];
}

export interface NavTree {
  /** Контекст панели: «Shelby», «EMS», «Кабинет EMS», «FAMQ», «Администрирование». */
  context: string;
  sections: NavSection[];
}

export const isGroup = (x: NavItem | NavGroup): x is NavGroup => "items" in x;

type Spec = [path: string, icon?: LucideIcon];

/** Пункты, которые человек не может открыть, не показываем (§1.2); группы без пунктов — тоже. */
function build(
  viewer: SiteViewer,
  context: string,
  sections: { label?: string; items: (Spec | { group: string; icon: LucideIcon; items: Spec[] })[] }[],
): NavTree {
  const item = ([path, icon]: Spec): NavItem | null => {
    const p = pageByPath(path);
    return canOpen(viewer, p.audience) && !viewer.closed?.includes(path)
      ? { href: path, label: navLabel(p), icon }
      : null;
  };
  return {
    context,
    sections: sections
      .map((s) => ({
        label: s.label,
        items: s.items
          .map((x): NavItem | NavGroup | null => {
            if (Array.isArray(x)) return item(x);
            const items = x.items.map(item).filter((i): i is NavItem => i !== null);
            return items.length ? { label: x.group, icon: x.icon, items } : null;
          })
          .filter((x): x is NavItem | NavGroup => x !== null),
      }))
      .filter((s) => s.items.length > 0),
  };
}

const EMS_PUBLIC: Spec[] = [
  ["/ems/info", InfoIcon],
  ["/ems/forms", FilePenLineIcon],
  ["/ems/charter", BookTextIcon],
  ["/ems/documents", FolderOpenIcon],
  ["/ems/prices", ReceiptIcon],
  ["/ems/licenses", BadgeCheckIcon],
  ["/ems/leadership", UsersIcon],
  ["/ems/vacancies", BriefcaseIcon],
];

/** Разделы админки, открытые и по правам EMS: у техадминистратора они — в панели админки. */
const ADMIN_PAGES: Spec[] = [
  ["/admin/forms", MessagesSquareIcon],
  ["/admin/norms", RulerIcon],
  ["/admin/discord", ClipboardCheckIcon],
  ["/admin/feedback", MessageSquareWarningIcon],
];

const DEPTS = ["pm", "in", "di", "psid", "had"] as const;

export function navTree(section: SiteSection, viewer: SiteViewer): NavTree {
  switch (section) {
    case "general":
      return build(viewer, "Shelby", [
        {
          items: [
            ["/", HouseIcon],
            ["/calendar", CalendarDaysIcon],
            ["/notifications", BellIcon],
            ["/profile", UserIcon],
            ["/help", LifeBuoyIcon],
          ],
        },
        {
          label: "Разделы",
          items: [
            [emsEntryPath(viewer), SirenIcon],
            ["/famq", ShieldIcon],
          ],
        },
        {
          label: "Администрирование",
          items: [["/admin", LayoutDashboardIcon], ...(viewer.admin ? [] : ADMIN_PAGES)],
        },
      ]);

    case "ems":
      if (!canOpen(viewer, "ems")) return build(viewer, "EMS", [{ items: EMS_PUBLIC }]);
      return build(viewer, "Кабинет EMS", [
        {
          items: [
            ["/ems/home", HouseIcon],
            ["/calendar", CalendarDaysIcon],
            ["/ems/tools", WrenchIcon],
            ["/ems/kb", BookOpenIcon],
            ["/ems/honor", AwardIcon],
            ["/ems/work/ratings", ChartColumnIcon],
          ],
        },
        {
          label: "Моё",
          items: [
            ["/ems/me/rank", TrendingUpIcon],
            ["/ems/me/applications", FilesIcon],
            ["/ems/forms", FilePenLineIcon],
            ["/ems/me/exams", NotebookPenIcon],
            ["/ems/work/duty", ClockIcon],
            ["/ems/me/absences", CalendarOffIcon],
            ["/ems/me/discipline", ScaleIcon],
            ["/ems/me/work", ClipboardListIcon],
            ["/ems/work/therapist", StethoscopeIcon],
          ],
        },
        {
          label: "Разделы",
          items: [
            {
              group: "Служебное",
              icon: ShieldHalfIcon,
              items: [
                ["/ems/work/reports", ClipboardCheckIcon],
                ["/ems/work/exams", BookOpenCheckIcon],
                ["/ems/work/personnel", UserCogIcon],
                ["/ems/work/discipline", GavelIcon],
                ["/ems/work/absences", CalendarClockIcon],
                ["/ems/work/control", ListChecksIcon],
                ["/ems/work/actions", HistoryIcon],
                ["/ems/work/management", LandmarkIcon],
              ],
            },
            {
              group: "Отделы",
              icon: Building2Icon,
              items: DEPTS.flatMap((d): Spec[] => [
                [`/ems/${d}`, Building2Icon],
                ...(d === "psid" ? [["/ems/psid/checks", CalendarClockIcon] satisfies Spec] : []),
              ]),
            },
            {
              group: "Об EMS",
              icon: InfoIcon,
              // Формы сотрудника — в «Моё».
              items: EMS_PUBLIC.filter(([path]) => path !== "/ems/forms"),
            },
          ],
        },
        {
          label: "Администрирование",
          items: [["/admin", LayoutDashboardIcon], ...(viewer.admin ? [] : ADMIN_PAGES)],
        },
        {
          label: "Общее",
          items: [
            ["/notifications", BellIcon],
            ["/profile", UserIcon],
            ["/help", LifeBuoyIcon],
          ],
        },
      ]);

    case "famq":
      return build(viewer, "FAMQ", [
        { items: [["/famq", ShieldIcon]] },
        {
          label: "Семья",
          items: [
            ["/famq/home", HouseIcon],
            ["/famq/contracts", ScrollTextIcon],
            ["/famq/payouts", HandCoinsIcon],
            ["/famq/events", PartyPopperIcon],
            ["/famq/members", UsersIcon],
            ["/famq/bot", BotIcon],
          ],
        },
      ]);

    case "admin":
      return build(viewer, "Администрирование", [
        {
          items: [
            ["/admin", LayoutDashboardIcon],
            ["/admin/roles", UsersIcon],
            ...ADMIN_PAGES,
            ["/admin/audit", HistoryIcon],
          ],
        },
      ]);
  }
}

/** Все пункты дерева подряд: для закреплённого и поиска активного. */
export function flatItems(tree: NavTree): NavItem[] {
  return tree.sections.flatMap((s) => s.items.flatMap((x) => (isGroup(x) ? x.items : [x])));
}

/** Пункт активен на своей странице и на вложенных (реестр — и на проверке отчёта). */
export function isActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

/** Страницы без своего пункта: какой пункт подсветить. Базы знаний отделов — «База знаний». */
const NAV_PARENT: [RegExp, string][] = [
  [/^\/ems\/(pm|in|di|psid|had)\/kb(\/|$)/, "/ems/kb"],
  [/^\/ems\/exams(\/|$)/, "/ems/me/exams"],
];

/** Адрес, по которому искать активный пункт. */
export const navPath = (pathname: string): string =>
  NAV_PARENT.find(([re]) => re.test(pathname))?.[1] ?? pathname;
