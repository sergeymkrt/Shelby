/**
 * Ж8 «Очистка данных»: накопленное за время работы или теста удаляется группами. Настройки не трогаются
 * никогда: устав, база знаний, прейскурант, документы и шаблоны, формы, нормативы, роли, права, каналы,
 * тексты страниц, участники, журнал действий — кроме группы «Сервер EMS» для переезда на другой сервер Discord.
 * Таблицы бота семьи не трогаются. Какие таблицы в группе —
 * `packages/db/src/repos/cleanup.ts`.
 */
export interface CleanupGroup {
  title: string;
  hint: string;
  /** Основное: отмечается кнопкой «Выбрать основное». */
  main: boolean;
}

export const CLEANUP_GROUPS = {
  reports: { title: "Отчёты", hint: "На повышение и недельные, с оценками и историей.", main: true },
  applications: {
    title: "Заявления и кадровые записи",
    hint: "Поданные заявления, переводы и назначения, недописанные черновики форм.",
    main: true,
  },
  punishments: { title: "Взыскания", hint: "Выговоры, отработки и обжалования.", main: true },
  absences: { title: "Отпуска и перерывы", hint: "Заявки, согласования и действующие.", main: true },
  work: {
    title: "Контроль работы",
    hint: "Брифинги, запросы и отчёты о работе, проверки на прогулы (маршруты остаются).",
    main: true,
  },
  exams: { title: "Экзамены и лекции", hint: "Записи и результаты.", main: true },
  checks: { title: "Результаты проверок PSID", hint: "Сам график остаётся.", main: true },
  duties: { title: "Дежурства", hint: "Часы и открытые дежурства.", main: true },
  actions: { title: "Служебные действия", hint: "Раздел «Мои действия».", main: true },
  ratings: { title: "Премии и доска почёта", hint: "Недели премий и победители.", main: true },
  calendar: { title: "Календарь", hint: "События, «Пойду» и напоминания.", main: true },
  notifications: {
    title: "Уведомления",
    hint: "У всех на сайте; отправленное в Discord остаётся.",
    main: true,
  },
  vacancies: { title: "Вакансии", hint: "Открытые и закрытые.", main: false },
  ranks: { title: "Ранги и их история", hint: "Ранги всем придётся выдать заново.", main: false },
  licenses: { title: "Лицензии", hint: "Выданные лицензии с историей.", main: false },
  qualifications: {
    title: "Квалификация «Терапевт»",
    hint: "Записи на сайте; роль в Discord остаётся.",
    main: false,
  },
  feedback: { title: "Замечания тестеров", hint: "Все, включая открытые.", main: false },
  server: {
    title: "Сервер EMS в Discord",
    hint: "Для перехода на другой сервер: кто входил и их роли, роли Discord и их сопоставление ролям сайта, каналы с вебхуками, очередь и сообщения в Discord. Потом всё заводится заново.",
    main: false,
  },
} as const satisfies Record<string, CleanupGroup>;

export type CleanupKey = keyof typeof CLEANUP_GROUPS;
export const CLEANUP_KEYS = Object.keys(CLEANUP_GROUPS) as CleanupKey[];

/** Слово, которое нужно набрать: случайно не очистить. */
export const CLEANUP_PHRASE = "ОЧИСТИТЬ";

/** Что очистить: проверенный список групп или ошибка текстом. */
export function checkCleanup(raw: unknown, phrase: unknown): CleanupKey[] | string {
  if (!Array.isArray(raw) || !raw.length) return "Выберите, что очистить.";
  if (raw.some((k) => !(CLEANUP_KEYS as unknown[]).includes(k))) return "Обновите страницу.";
  if (typeof phrase !== "string" || phrase.trim() !== CLEANUP_PHRASE) return `Наберите ${CLEANUP_PHRASE}.`;
  return CLEANUP_KEYS.filter((k) => raw.includes(k));
}
