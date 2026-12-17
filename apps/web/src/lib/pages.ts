import { BOT_TABS, canOpen, EMS_ENABLED, type SiteAudience, type SiteViewer } from "@shelby/core/site";

/**
 * Каталог страниц сайта: адрес, код ТЗ (§1.1), название, кому открыта, на каком этапе появится.
 * Буквы ТЗ — не адреса; адреса согласованы 2026-12-04. Из каталога строятся заглушки, левая панель,
 * хлебные крошки и проверка доступа. Готовая страница получает свой page.tsx, запись в каталоге остаётся.
 */
/** account — личные страницы (профиль, уведомления): своё меню, не кабинет EMS (№120). */
export type SiteSection = "general" | "ems" | "famq" | "bot" | "admin" | "account";

/** Личные страницы: профиль и уведомления — у всех в своём меню (№120). */
const ACCOUNT_PATHS: readonly string[] = ["/profile", "/notifications"];

export interface SitePage {
  /** Адрес. `[id]` — один сегмент с любым значением. */
  path: string;
  /** Код из ТЗ: «Б1», «Д4». */
  code: string;
  title: string;
  /** Короткое название для левой панели, если отличается. */
  nav?: string;
  /** Что здесь будет — строка под заголовком заглушки. */
  lead: string;
  audience: SiteAudience;
  section: SiteSection;
  /** Этап плана docs/site-plan.md, на котором страница появится. */
  stage: number;
}

export const SECTION_TITLE: Record<SiteSection, string> = {
  general: "Shelby",
  ems: "EMS",
  famq: "FAMQ",
  bot: "Панель бота",
  admin: "Администрирование",
  account: "Профиль",
};

export const PAGES: SitePage[] = [
  // А. Общее
  {
    path: "/",
    code: "А1",
    title: "Главная Shelby",
    nav: "Главная",
    lead: "Быстрые действия, ближайшие события и новости.",
    audience: "public",
    section: "general",
    stage: 4,
  },
  {
    path: "/calendar",
    code: "А2",
    title: "Календарь",
    lead: "Общий календарь с фильтрами видимости, личные события и напоминания.",
    audience: "public",
    section: "general",
    stage: 11,
  },
  {
    path: "/help",
    code: "А3",
    title: "Помощь",
    lead: "Частые вопросы, инструкции и контакты.",
    audience: "public",
    section: "general",
    stage: 4,
  },
  {
    path: "/profile",
    code: "А4",
    title: "Профиль",
    lead: "Ник с сервера EMS, аватар, отдел и должность, настройки уведомлений.",
    audience: "signed-in",
    section: "general",
    stage: 4,
  },
  {
    path: "/notifications",
    code: "А5",
    title: "Уведомления",
    lead: "Все уведомления с фильтрами: обязательные и те, что можно отключить.",
    audience: "signed-in",
    section: "general",
    stage: 4,
  },
  {
    path: "/login",
    code: "—",
    title: "Вход",
    lead: "Вход через Discord.",
    audience: "public",
    section: "general",
    stage: 2,
  },
  {
    path: "/r/[token]",
    code: "Б6",
    title: "Результат заявления",
    lead: "Результат конкретной формы по прямой ссылке, только чтение.",
    audience: "public",
    section: "general",
    stage: 5,
  },

  // Б. EMS, публичная часть
  {
    path: "/ems/info",
    code: "Б1",
    title: "Информация EMS",
    nav: "Информация EMS",
    lead: "О EMS, руководство, устав, документы, цены и лицензии на одной странице.",
    audience: "public",
    section: "ems",
    stage: 6,
  },
  {
    path: "/ems/charter",
    code: "Б2",
    title: "Устав EMS",
    lead: "Устав с поиском и личными шпаргалками.",
    audience: "public",
    section: "ems",
    stage: 6,
  },
  {
    path: "/ems/documents",
    code: "Б3",
    title: "Официальные документы",
    nav: "Документы",
    lead: "Реестр документов, загрузка и черновики.",
    audience: "public",
    section: "ems",
    stage: 6,
  },
  {
    path: "/ems/prices",
    code: "Б4",
    title: "Прейскурант",
    lead: "Цены на услуги EMS.",
    audience: "public",
    section: "ems",
    stage: 6,
  },
  {
    path: "/ems/licenses",
    code: "Б5",
    title: "Лицензии парамедика",
    nav: "Лицензии",
    lead: "Как получить лицензию и реестр выданных.",
    audience: "public",
    section: "ems",
    stage: 6,
  },
  {
    path: "/ems/forms",
    code: "Б6",
    title: "Заявления и услуги",
    nav: "Подать заявление",
    lead: "Формы, которые можно подать: заявления, отчёты, жалобы, услуги.",
    audience: "public",
    section: "ems",
    stage: 5,
  },
  {
    path: "/ems/forms/[slug]",
    code: "Б6",
    title: "Форма",
    lead: "Заполнение формы.",
    audience: "public",
    section: "ems",
    stage: 5,
  },
  {
    path: "/ems/leadership",
    code: "Б7",
    title: "Руководство и старший состав",
    nav: "Руководство",
    lead: "Кто руководит EMS и как связаться.",
    audience: "public",
    section: "ems",
    stage: 6,
  },

  // В. EMS, личный кабинет
  {
    path: "/ems/home",
    code: "В1",
    title: "Главная EMS",
    lead: "Личные виджеты и рабочие блоки по роли.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/vacancies",
    code: "В2",
    title: "Вакансии",
    lead: "Открытые должности отделов и заявление на должность.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },
  {
    path: "/ems/me/applications",
    code: "В3",
    title: "Мои заявления",
    lead: "Поданные заявления, черновики и их статусы.",
    audience: "ems",
    section: "ems",
    stage: 5,
  },
  {
    path: "/ems/me/rank",
    code: "В4",
    title: "Ранг и недельник",
    lead: "Личные нормативы, отчёты и путь к повышению.",
    audience: "ems",
    section: "ems",
    stage: 8,
  },
  {
    path: "/ems/kb",
    code: "В5",
    title: "База знаний EMS",
    nav: "База знаний",
    lead: "Общая база знаний.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/kb/highstaff",
    code: "В5",
    title: "База знаний HighStaff",
    lead: "Материалы для старшего состава.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/kb/instructors",
    code: "В5",
    title: "База знаний инструкторов",
    lead: "Материалы для инструкторов.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/kb/[id]",
    code: "В5",
    title: "Статья базы знаний",
    lead: "Статья базы знаний EMS.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/kb/new",
    code: "В5",
    title: "Новая статья",
    lead: "Новая статья базы знаний.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/kb/[id]/edit",
    code: "В5",
    title: "Правка статьи",
    lead: "Правка статьи базы знаний.",
    audience: "ems",
    section: "ems",
    stage: 7,
  },
  {
    path: "/ems/honor",
    code: "В6",
    title: "Доска почёта",
    lead: "Лучшие сотрудники и архив.",
    audience: "ems",
    section: "ems",
    stage: 11,
  },
  {
    path: "/ems/me/discipline",
    code: "В7",
    title: "Моя дисциплина",
    lead: "Взыскания, отработка и обжалование.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/me/absences",
    code: "В8",
    title: "Мои отпуска и перерывы",
    nav: "Мои отпуска",
    lead: "Перерывы, IC- и OOC-отпуска.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/me/work",
    code: "В2",
    title: "Отчёты о работе",
    lead: "Отчёты после брифингов и по запросам HAD.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/me/exams",
    code: "Г2",
    title: "Мои экзамены",
    lead: "Запись на экзамены PM, PSID, IN и лекции IN, назначенное время и результаты.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },
  {
    path: "/ems/exams/[id]",
    code: "Г3",
    title: "Экзамен",
    lead: "Карточка экзамена или лекции: время, канал, результат.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },
  {
    path: "/ems/work/exams",
    code: "Г3",
    title: "Приём экзаменов",
    lead: "Сервис экзаменаторов: записи, назначение, результаты.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },

  // Г. Отделы
  ...(
    [
      ["pm", "Г1", "PM", "Paramedic"],
      ["in", "Г2", "IN", "Internship"],
      ["di", "Г3", "DI", "Department of Internship"],
      ["psid", "Г4", "PSID", "PSID"],
      ["had", "Г5", "HAD", "HAD"],
    ] as const
  ).flatMap(([slug, code, short, name]): SitePage[] => [
    {
      path: `/ems/${slug}`,
      code,
      title: short === name ? `Отдел ${short}` : `${short} · ${name}`,
      nav: short,
      lead: "Главная отдела: формы, сервисы и база знаний.",
      audience: "ems",
      section: "ems",
      stage: 7,
    },
    {
      path: `/ems/${slug}/kb`,
      code: "Г6",
      title: `База знаний ${short}`,
      lead: "База знаний отдела.",
      audience: "ems",
      section: "ems",
      stage: 7,
    },
  ]),
  {
    path: "/ems/psid/checks",
    code: "Г4",
    title: "График проверок PSID",
    nav: "Проверки PSID",
    lead: "Недельный график проверок фракций и их результаты.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },

  // Д. Служебные инструменты
  {
    path: "/ems/work/reports",
    code: "Д3",
    title: "Отчёты",
    lead: "Отчёты на проверку и история решений.",
    audience: "ems",
    section: "ems",
    stage: 8,
  },
  {
    path: "/ems/work/reports/[id]",
    code: "Д4",
    title: "Проверка отчёта",
    lead: "Альбом доказательств, оценки и решение.",
    audience: "ems",
    section: "ems",
    stage: 8,
  },
  {
    path: "/ems/work/actions",
    code: "Д2а",
    title: "Мои служебные действия",
    nav: "Мои действия",
    lead: "Журнал служебных действий для недельника.",
    audience: "ems-staff",
    section: "ems",
    stage: 8,
  },
  {
    path: "/ems/work/members",
    code: "Д11",
    title: "Сотрудники",
    lead: "Все на сервере EMS: отдел, должность, ранг и история.",
    audience: "ems-had",
    section: "ems",
    stage: 12,
  },
  {
    path: "/ems/work/personnel",
    code: "Д5",
    title: "Кадровые действия",
    lead: "Кадровые заявления, переводы, назначения, ранги и кадровый аудит.",
    audience: "ems-staff",
    section: "ems",
    stage: 10,
  },
  {
    path: "/ems/work/discipline",
    code: "Г5а",
    title: "Дисциплина",
    lead: "Взыскания: выдача, одобрение, отработка, обжалование и реестр.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/discipline/[id]",
    code: "Г5а",
    title: "Взыскание",
    lead: "Карточка взыскания: решение, отработка, обжалование, история.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/absences",
    code: "Г5б",
    title: "Отпуска и перерывы",
    lead: "Заявки на отпуск, перерывы и реестр отсутствий.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/absences/[id]",
    code: "Г5б",
    title: "Отсутствие",
    lead: "Карточка отсутствия: решение, согласования, продление, история.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/control",
    code: "Д6",
    title: "Контроль работы",
    lead: "Отчёты после брифингов и запросы проделанной работы.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/truancy",
    code: "HAD",
    title: "Проверка на прогулы",
    nav: "Проверка на прогулы",
    lead: "Бронь маршрута, проверка, отчёт о прогульщиках и его рассмотрение.",
    audience: "ems",
    section: "ems",
    stage: 13,
  },
  {
    path: "/ems/truancy/[id]",
    code: "HAD",
    title: "Проверка маршрута",
    lead: "Карточка проверки: сверка, доказательства, решение, выговоры и история.",
    audience: "ems",
    section: "ems",
    stage: 13,
  },
  {
    path: "/ems/briefings",
    code: "№119",
    title: "История брифингов",
    lead: "Брифинги отделов: объявленные, идущие и прошедшие, согласование и взыскания за неявку.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/briefings/new",
    code: "№119",
    title: "Создать брифинг",
    lead: "Объявить брифинг за 15–40 минут до начала: отделы, время, с отчётом или без.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/briefings/[id]",
    code: "№119",
    title: "Брифинг",
    lead: "Скриншоты планшета и строя, кто был и кто в онлайне, завершение.",
    audience: "ems",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/control/[id]",
    code: "Д6",
    title: "Отчёт о работе",
    lead: "Карточка отчёта после брифинга или о проделанной работе.",
    audience: "ems-had",
    section: "ems",
    stage: 9,
  },
  {
    path: "/ems/work/ratings",
    code: "Д7",
    title: "Рейтинги и премии",
    lead: "Рейтинги отделов, премии и экспорт.",
    audience: "ems",
    section: "ems",
    stage: 11,
  },
  {
    path: "/ems/work/management",
    code: "Д8",
    title: "Панель руководства",
    lead: "Панель руководства.",
    audience: "ems-staff",
    section: "ems",
    stage: 11,
  },
  {
    path: "/ems/work/duty",
    code: "Д9",
    title: "Дежурства",
    lead: "Начать и завершить дежурство, кто сейчас на дежурстве, часы за неделю.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },
  {
    path: "/ems/work/therapist",
    code: "Д10",
    title: "Терапевт",
    lead: "Квалификация «Терапевт»: заявление, экзамен, отчёт, кто терапевт.",
    audience: "ems",
    section: "ems",
    stage: 10,
  },

  // Е. FAMQ
  {
    path: "/famq",
    code: "Е1",
    title: "Семья Shelby",
    nav: "О семье",
    lead: "Публичная страница семьи.",
    audience: "public",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/home",
    code: "Е2",
    title: "Кабинет участника",
    nav: "Кабинет",
    lead: "Ник, ранг, мои контракты и выплаты, игры, рейтинг и объявления семьи.",
    audience: "family",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/contracts",
    code: "Е3",
    title: "Контракты",
    lead: "Мои отчёты о контрактах и прайс.",
    audience: "family",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/payouts",
    code: "Е4",
    title: "Выплаты и рейтинги",
    lead: "Мои выплаты и рейтинг семьи по контрактам.",
    audience: "family",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/events",
    code: "Е5",
    title: "Мероприятия",
    lead: "Игры семьи: запись, кто записан, прошедшие.",
    audience: "family",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/members",
    code: "Е6",
    title: "Состав семьи",
    nav: "Состав",
    lead: "Участники по рангам, движение и карточка участника.",
    audience: "family",
    section: "famq",
    stage: 13,
  },
  {
    path: "/famq/bot",
    code: "Е7",
    title: "Панель бота",
    nav: "Главная",
    lead: "Состояние бота Shelby и работа модулей.",
    audience: "bot-admin",
    section: "bot",
    stage: 14,
  },
  ...BOT_TABS.map((t): SitePage => ({
    path: `/famq/bot/${t.key}`,
    code: "Е7",
    title: t.title,
    lead: t.lead,
    audience: "bot-admin",
    section: "bot",
    stage: 14,
  })),

  // Ж. Администрирование
  {
    path: "/admin",
    code: "Ж1",
    title: "Обзор",
    lead: "Состояние сайта, бота и очередей.",
    audience: "admin",
    section: "admin",
    stage: 12,
  },
  {
    path: "/admin/roles",
    code: "Ж2",
    title: "Роли и права",
    lead: "Роли сайта, роли Discord, точечные права.",
    audience: "admin",
    section: "admin",
    stage: 3,
  },
  {
    path: "/admin/forms",
    code: "Ж3",
    title: "Конструктор форм",
    lead: "Формы, вопросы и маршруты в Discord.",
    audience: "admin-forms",
    section: "admin",
    stage: 5,
  },
  {
    path: "/admin/forms/[id]",
    code: "Ж3",
    title: "Форма",
    lead: "Вопросы, настройки и заявки формы.",
    audience: "admin-forms",
    section: "admin",
    stage: 5,
  },
  {
    path: "/admin/norms",
    code: "Ж4",
    title: "Нормативы и правила",
    lead: "Нормативы, сроки и баллы отделов.",
    audience: "admin-norms",
    section: "admin",
    stage: 8,
  },
  {
    path: "/admin/discord",
    code: "Ж5",
    title: "Discord",
    lead: "Каналы, шаблоны embed и очереди доставки.",
    audience: "admin-discord",
    section: "admin",
    stage: 4,
  },
  {
    path: "/admin/feedback",
    code: "Ж7",
    title: "Замечания",
    lead: "Ошибки, поправки и идеи тестеров и пользователей.",
    audience: "admin-feedback",
    section: "admin",
    stage: 12,
  },
  {
    path: "/admin/audit",
    code: "Ж6",
    title: "Журнал действий",
    lead: "Кто, что и когда изменил.",
    audience: "admin",
    section: "admin",
    stage: 3,
  },
  {
    path: "/admin/cleanup",
    code: "Ж8",
    title: "Очистка данных",
    lead: "Удалить накопленное: отчёты, взыскания, отпуска и другое.",
    audience: "admin",
    section: "admin",
    stage: 12,
  },
];

const byPath = new Map(PAGES.map((p) => [p.path, p]));

/** Страница каталога по адресу, с учётом `[id]`. */
export function findPage(pathname: string): SitePage | undefined {
  const exact = byPath.get(pathname);
  if (exact) return exact;
  const parts = pathname.split("/");
  return PAGES.find((p) => {
    if (!p.path.includes("[")) return false;
    const pp = p.path.split("/");
    return (
      pp.length === parts.length &&
      pp.every((seg, i) => (seg.startsWith("[") ? parts[i] !== "" : seg === parts[i]))
    );
  });
}

export function pageByPath(path: string): SitePage {
  const p = byPath.get(path);
  if (!p) throw new Error(`Нет страницы ${path} в каталоге`);
  return p;
}

/**
 * Раздел по адресу и человеку: от него зависят левая панель и пункт Header. У сотрудника EMS общие страницы
 * (календарь, уведомления, заявление по ссылке…) и открытые ему разделы админки остаются в кабинете EMS.
 */
export function sectionOf(pathname: string, viewer: SiteViewer): SiteSection {
  if (ACCOUNT_PATHS.includes(pathname)) return "account";
  const section = addressSection(pathname);
  if (!EMS_ENABLED || !canOpen(viewer, "ems")) return section;
  if (section === "general" && pathname !== "/") return "ems";
  if (section === "admin" && !viewer.admin) return "ems";
  return section;
}

function addressSection(pathname: string): SiteSection {
  if (pathname === "/ems" || pathname.startsWith("/ems/")) return "ems";
  if (pathname === "/famq/bot" || pathname.startsWith("/famq/bot/")) return "bot";
  if (pathname === "/famq" || pathname.startsWith("/famq/")) return "famq";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  return "general";
}

export const navLabel = (p: SitePage) => p.nav ?? p.title;
