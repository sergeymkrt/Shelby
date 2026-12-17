import { BOT_TABS, type BotTab, canOpen, emsEntryPath, type SiteViewer } from "@shelby/core/site";
import {
  AlarmClockIcon,
  Gamepad2Icon,
  HandshakeIcon,
  PanelsTopLeftIcon,
  ScrollTextIcon,
  SettingsIcon,
  TerminalIcon,
  TrophyIcon,
  WrenchIcon,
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
  HistoryIcon,
  HouseIcon,
  InfoIcon,
  LayoutDashboardIcon,
  LifeBuoyIcon,
  type LucideIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  NotebookPenIcon,
  ReceiptIcon,
  RouteIcon,
  RulerIcon,
  ScaleIcon,
  ShieldIcon,
  SirenIcon,
  Trash2Icon,
  TrendingUpIcon,
  UserIcon,
  UsersIcon,
  FileTextIcon,
  WalletIcon,
} from "lucide-react";
import { navLabel, pageByPath, type SiteSection } from "@/lib/pages";

/** Иконки вкладок панели бота. */
const BOT_TAB_ICONS: Record<BotTab, LucideIcon> = {
  general: SettingsIcon,
  moderation: GavelIcon,
  audit: ScrollTextIcon,
  rating: TrophyIcon,
  notifications: MegaphoneIcon,
  commands: TerminalIcon,
  reminders: AlarmClockIcon,
  fun: Gamepad2Icon,
  contracts: HandshakeIcon,
  members: UsersIcon,
  tasks: ListChecksIcon,
  panels: PanelsTopLeftIcon,
  maintenance: WrenchIcon,
};

/** Пункт левой панели. Название и доступ берутся из каталога страниц. */
export interface NavItem {
  href: string;
  label: string;
  icon?: LucideIcon;
  /** Пункт-раздел («Карьера»): его страницы — вкладками над страницей (SectionTabs), сам ведёт на первую. */
  tabs?: NavItem[];
}

export interface NavSection {
  /** Надпись над разделом; у первого раздела может не быть. */
  label?: string;
  items: NavItem[];
}

export interface NavTree {
  /** Контекст панели: «Shelby», «EMS», «Кабинет EMS», «FAMQ», «Администрирование». */
  context: string;
  sections: NavSection[];
}

type Spec = [path: string, icon?: LucideIcon];
type HubSpec = { hub: string; icon: LucideIcon; items: Spec[] };

/** Пункты, которые человек не может открыть, не показываем (§1.2); разделы без страниц — тоже. */
function build(
  viewer: SiteViewer,
  context: string,
  sections: { label?: string; items: (Spec | HubSpec)[] }[],
): NavTree {
  const item = ([path, icon]: Spec): NavItem[] => {
    const p = pageByPath(path);
    return canOpen(viewer, p.audience) && !viewer.closed?.includes(path)
      ? [{ href: path, label: navLabel(p), icon }]
      : [];
  };
  const hub = (x: HubSpec): NavItem[] => {
    const tabs = x.items.flatMap(item);
    return tabs.length ? [{ href: tabs[0]!.href, label: x.hub, icon: x.icon, tabs }] : [];
  };
  return {
    context,
    sections: sections
      .map((s) => ({ label: s.label, items: s.items.flatMap((x) => (Array.isArray(x) ? item(x) : hub(x))) }))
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

const RATINGS: Spec = ["/ems/work/ratings", ChartColumnIcon];

/** Разделы админки, открытые и по правам EMS: у техадминистратора они — в панели админки. */
const ADMIN_PAGES: Spec[] = [
  ["/admin/forms", MessagesSquareIcon],
  ["/admin/norms", RulerIcon],
  ["/admin/discord", ClipboardCheckIcon],
  ["/admin/feedback", MessageSquareWarningIcon],
];

/** Личные разделы сотрудника. */
const PERSONAL_HUBS: HubSpec[] = [
  {
    hub: "Карьера",
    icon: TrendingUpIcon,
    items: [
      ["/ems/me/rank", TrendingUpIcon],
      ["/ems/me/exams", NotebookPenIcon],
      ["/ems/work/therapist", StethoscopeIcon],
      ["/ems/vacancies", BriefcaseIcon],
    ],
  },
  {
    hub: "Моя служба",
    icon: ClockIcon,
    items: [
      ["/ems/work/duty", ClockIcon],
      ["/ems/me/absences", CalendarOffIcon],
      ["/ems/me/discipline", ScaleIcon],
      ["/ems/me/work", ClipboardListIcon],
    ],
  },
];

const DEPTS = ["pm", "in", "di", "psid", "had"] as const;

/** «Мой отдел»: свои отделы первыми, остальные — следующими вкладками. */
function deptHub(viewer: SiteViewer): HubSpec {
  const own = DEPTS.filter((d) => viewer.departments?.includes(d.toUpperCase()));
  return {
    hub: own.length === 1 ? `Мой отдел · ${own[0]!.toUpperCase()}` : own.length ? "Мои отделы" : "Отделы",
    icon: Building2Icon,
    items: [...own, ...DEPTS.filter((d) => !own.includes(d))].flatMap((d): Spec[] => [
      [`/ems/${d}`, Building2Icon],
      ...(d === "psid" ? [["/ems/psid/checks", CalendarClockIcon] satisfies Spec] : []),
    ]),
  };
}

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

    case "account":
      // №120: профиль — не страница EMS. Руководству и техадминистратору — ещё админка и панель руководства.
      return build(viewer, "Профиль", [
        {
          items: [
            ["/profile", UserIcon],
            ["/notifications", BellIcon],
          ],
        },
        {
          label: "Разделы",
          items: [
            ["/", HouseIcon],
            [emsEntryPath(viewer), SirenIcon],
            ["/famq", ShieldIcon],
          ],
        },
        {
          label: "Управление",
          items: [
            ["/admin", LayoutDashboardIcon],
            ["/ems/work/management", LandmarkIcon],
          ],
        },
      ]);

    case "ems":
      if (!canOpen(viewer, "ems")) return build(viewer, "EMS", [{ items: EMS_PUBLIC }]);
      return build(viewer, "Кабинет EMS", [
        {
          items: [
            ["/ems/home", HouseIcon],
            {
              hub: "Заявления",
              icon: FilePenLineIcon,
              items: [
                ["/ems/forms", FilePenLineIcon],
                ["/ems/me/applications", FilesIcon],
              ],
            },
            // У CD и DCD личных отчётов и смен нет: страницы, которыми они управляют, — ниже.
            ...(viewer.chief ? [] : PERSONAL_HUBS),
            ["/calendar", CalendarDaysIcon],
            deptHub(viewer),
            ["/ems/kb", BookOpenIcon],
            {
              hub: "О EMS",
              icon: InfoIcon,
              items: [
                // Формы — в «Заявлениях», вакансии — в «Карьере».
                ...EMS_PUBLIC.filter(([path]) => path !== "/ems/forms" && path !== "/ems/vacancies"),
                // Тем, кто проверяет и управляет, — в нижнем разделе.
                ...(canOpen(viewer, "ems-staff") ? [] : [RATINGS]),
                ["/ems/honor", AwardIcon],
              ],
            },
          ],
        },
        {
          label: "Проверка и управление",
          items: [
            ["/ems/work/reports", ClipboardCheckIcon],
            ["/ems/work/exams", BookOpenCheckIcon],
            ["/ems/work/members", UsersIcon],
            ["/ems/work/personnel", UserCogIcon],
            ["/ems/work/discipline", GavelIcon],
            ["/ems/truancy", RouteIcon],
            ["/ems/work/absences", CalendarClockIcon],
            ["/ems/work/control", ListChecksIcon],
            {
              hub: "Брифинги",
              icon: MegaphoneIcon,
              items: [["/ems/briefings"], ["/ems/briefings/new"]],
            },
            ["/ems/work/actions", HistoryIcon],
            ["/ems/work/management", LandmarkIcon],
            ...(canOpen(viewer, "ems-staff") ? [RATINGS] : []),
            ...(viewer.chief
              ? ([
                  ["/ems/vacancies", BriefcaseIcon],
                  ["/ems/work/duty", ClockIcon],
                  ["/ems/work/therapist", StethoscopeIcon],
                ] satisfies Spec[])
              : []),
          ],
        },
        {
          label: "Администрирование",
          items: [["/admin", LayoutDashboardIcon], ...(viewer.admin ? [] : ADMIN_PAGES)],
        },
      ]);

    case "famq":
      return build(viewer, "FAMQ", [
        { items: [["/famq", ShieldIcon]] },
        // Е2–Е6 — участникам семьи (пункты без доступа `build` не показывает).
        {
          label: "Участнику",
          items: [
            ["/famq/home", HouseIcon],
            ["/famq/contracts", FileTextIcon],
            ["/famq/payouts", WalletIcon],
            ["/famq/events", CalendarDaysIcon],
            ["/famq/members", UsersIcon],
          ],
        },
        { label: "Руководство семьи", items: [["/famq/bot", BotIcon]] },
      ]);

    case "bot":
      return build(viewer, "Панель бота", [
        { items: [["/famq/bot", LayoutDashboardIcon]] },
        {
          label: "Настройки",
          items: BOT_TABS.map((t): Spec => [`/famq/bot/${t.key}`, BOT_TAB_ICONS[t.key]]),
        },
        { label: "Семья", items: [["/famq", ShieldIcon]] },
      ]);

    case "admin":
      return build(viewer, "Администрирование", [
        {
          items: [
            ["/admin", LayoutDashboardIcon],
            ["/admin/roles", UsersIcon],
            ...ADMIN_PAGES,
            ["/admin/audit", HistoryIcon],
            ["/admin/cleanup", Trash2Icon],
          ],
        },
      ]);
  }
}

/** Все страницы дерева подряд, вкладки разделов тоже: для закреплённого и поиска активного. */
export function flatItems(tree: NavTree): NavItem[] {
  return tree.sections.flatMap((s) => s.items.flatMap((x) => x.tabs ?? [x]));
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

/** Страница из списка, которая открыта, — самый длинный подходящий адрес. */
export const activeHref = (items: readonly { href: string }[], pathname: string): string | undefined =>
  items.filter((i) => isActive(i.href, pathname)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

/** Раздел с вкладками, которому принадлежит страница, и открытая вкладка; одна вкладка — не раздел. */
export function hubOf(tree: NavTree, pathname: string): { hub: NavItem; active: string } | null {
  const active = activeHref(flatItems(tree), pathname);
  const hub = tree.sections.flatMap((x) => x.items).find((i) => i.tabs?.some((t) => t.href === active));
  return hub && active && hub.tabs!.length > 1 ? { hub, active } : null;
}
