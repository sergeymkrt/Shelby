import type { OutboxMessage } from "./notifications";

/**
 * Список изменений сайта: запись добавляется в конец вместе с правками, пост в канал Discord делает бот EMS
 * после выкладки (`publishChangelog`), один раз. Пишем простым языком для игроков; внутренние правки — без
 * записи. Опубликованную запись не правим: исправление — новой записью.
 */
export interface ChangelogEntry {
  /** Уникальный, не меняется: дата, у второй записи дня — с номером (2026-12-08-2). */
  id: string;
  added?: readonly string[];
  improved?: readonly string[];
  fixed?: readonly string[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: "2026-12-08",
    added: [
      "Блок «Ждёт вас» на главной EMS: всё, что нужно сделать или рассмотреть, в одном месте",
      "Старший состав отдела сам создаёт категории в базе знаний отдела, руководство — во всех разделах",
      "Head и Dep Head правят формы своего отдела: раздел «Администрирование» в меню EMS",
    ],
    improved: [
      "Уведомления гаснут сами, когда дело решено",
      "Отчёт о помощи старшего состава не нужно одобрять: руководство видит его сразу",
      "Должность в вакансии выбирается из списка",
      "В команде /перевод роли отделов вставляются тегами",
    ],
    fixed: ["На экзамен можно записаться только в свой отдел"],
  },
  {
    id: "2026-12-08-2",
    added: [
      "Группы в боковой панели сворачиваются, сайт запоминает выбор",
      "Экзамены и лекции IN — на отдельных вкладках",
    ],
    improved: ["Интерна на 3 ранге переводят в PM сразу, заявление подавать не нужно"],
    fixed: ["В заявлении на перевод из EMS выбирается только одна фракция"],
  },
  {
    id: "2026-12-08-3",
    improved: [
      "«Кадровые действия» разложены по вкладкам",
      "В отчётах на виду только главные фильтры, остальные — в «Ещё фильтры»",
      "На главной EMS, в дисциплине и дежурствах больше нет пустых и повторяющихся блоков",
      "Сайт переспрашивает об удалении и уходе без сохранения в своём окне, а не в окне браузера",
    ],
  },
  {
    id: "2026-12-08-4",
    improved: [
      "У IN больше нет рейтинга: недельников у интернов нет. Лучшего интерна недели куратор выбирает сам",
    ],
    fixed: ["В меню больше нет разделов, которые вам закрыты"],
  },
  {
    id: "2026-12-08-5",
    added: [
      "Сроки повышения: в «Отчётности и ранге» и календаре видно, до какого дня нужно повыситься",
      "Отработка выговора своя у каждого отдела и старшего состава, как в уставе",
    ],
    improved: [
      "Повысить сотрудника можно один раз в сутки, следующее повышение — после 00:00 МСК",
      "Баллы на повышение у каждого отдела свои: их ставит куратор, старшему составу — руководство",
      "Список лекций IN отделён от списка экзаменов",
      "Адрес новой формы составляется сам из отдела и названия",
      "Личные события в календаре теперь видит и может править технический администратор",
    ],
    fixed: ["Нижние пункты бокового меню больше не перекрываются"],
  },
];

/** Настройка в ems_norms (область не длиннее 8 знаков). */
export const CHANGELOG_SCOPE = "CHANGES";

export interface ChangelogSettings {
  channelId: string | null;
  /** Последняя опубликованная запись. */
  posted: string | null;
}

export function parseChangelogSettings(data: string | null | undefined): ChangelogSettings {
  try {
    const v = JSON.parse(data ?? "{}") as Partial<Record<keyof ChangelogSettings, unknown>> | null;
    const str = (x: unknown) => (typeof x === "string" && x ? x : null);
    return { channelId: str(v?.channelId), posted: str(v?.posted) };
  } catch {
    return { channelId: null, posted: null };
  }
}

/** Что ещё не опубликовано, по порядку. Ещё ничего не публиковали — только последняя запись. */
export function pendingChangelog(
  posted: string | null,
  entries: readonly ChangelogEntry[] = CHANGELOG,
): readonly ChangelogEntry[] {
  const i = entries.findIndex((e) => e.id === posted);
  return i < 0 ? entries.slice(-1) : entries.slice(i + 1);
}

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

/** Пост в Discord: дата, разделы со значками, кнопка на сайт. */
export function changelogMessage(e: ChangelogEntry): OutboxMessage {
  const [, month, day] = e.id.split("-");
  const part = (title: string, items: readonly string[] | undefined) =>
    items?.length ? [`**${title}**\n${items.map((x) => `• ${x}`).join("\n")}`] : [];
  return {
    embeds: [
      {
        title: `Обновление сайта EMS · ${Number(day)} ${MONTHS[Number(month) - 1]}`,
        description: [
          ...part("✨ Новое", e.added),
          ...part("🔧 Улучшено", e.improved),
          ...part("🐞 Исправлено", e.fixed),
        ]
          .join("\n\n")
          .slice(0, 4000),
        color: 0xe8a33d,
        footer: { text: "Сайт EMS" },
      },
    ],
    buttons: [{ label: "Открыть сайт", url: "/ems/home" }],
  };
}
