import { faq, image, link, type PageContentDef, rich, text } from "./types";

/**
 * Тексты страниц по умолчанию. Настоящие тексты вписывает техадминистратор через ✎ (§13): здесь —
 * короткие заглушки, а не придуманное содержание (решено 2026-12-04, тексты не выдумываем).
 */

/** А1 «Главная Shelby». Порядок быстрых действий закреплён ТЗ и в коде страницы. */
export const HOME: PageContentDef = {
  page: "/",
  blocks: {
    "hero.overline": text("Shelby Company Limited"),
    "hero.title": text("Добро пожаловать"),
    "hero.lead": rich("Сайт фракции EMS и семьи Shelby. Текст приветствия появится здесь."),
    "hero.image": image("Баннер Shelby"),
    "intro.title": text("Что за сайт"),
    "intro.body": rich("Коротко о сайте, EMS и семье Shelby. Текст добавит редактор."),
    "card.ems.title": text("EMS"),
    "card.ems.body": rich("О фракции EMS."),
    "card.famq.title": text("Shelby FAMQ"),
    "card.famq.body": rich("О семье Shelby."),
    "actions.title": text("Быстрые действия"),
    "action.joinEms": text("Вступить в EMS"),
    "action.joinEms.hint": text("Форма трудоустройства"),
    "action.joinFamily": link("Вступить в семью", ""),
    "action.joinFamily.hint": text("Заявка через Discord Shelby"),
    "action.charter": text("Устав EMS"),
    "action.charter.hint": text("Правила фракции"),
    "action.calendar": text("Общий календарь"),
    "action.calendar.hint": text("События EMS и семьи"),
    "about.title": text("О проекте"),
    "about.body": rich("Текст «О проекте» добавит редактор."),
    "contacts.title": text("Помощь и контакты"),
    "contacts.body": rich("Вопросы по сайту — в разделе [Помощь](/help)."),
    "contacts.discordEms": link("Discord EMS", ""),
    "contacts.discordShelby": link("Discord Shelby", ""),
  },
};

/** А3 «Помощь»: разделы из ТЗ, содержание — через ✎. */
export const HELP: PageContentDef = {
  page: "/help",
  blocks: {
    lead: rich("Ответы на частые вопросы. Не нашли ответ — напишите в поддержку."),
    "section.site.title": text("Как пользоваться сайтом"),
    "section.site.items": faq(),
    "section.forms.title": text("Как подать форму"),
    "section.forms.items": faq(),
    "section.status.title": text("Как проверить статус"),
    "section.status.items": faq(),
    "contacts.title": text("Контакты и поддержка"),
    "contacts.body": rich("Каналы поддержки появятся здесь."),
    "contacts.discordEms": link("Discord EMS", ""),
    "contacts.discordShelby": link("Discord Shelby", ""),
    "contacts.support": link("Написать в поддержку", ""),
  },
};

/**
 * Б1 «Информация EMS». Порядок блоков закреплён ТЗ и в коде страницы. Карточки форм — ссылки: адрес
 * формы техадминистратор вписывает, когда форма готова; пока адреса нет, карточка без перехода.
 * Устав, документы, главные цены и Chief Doctor берутся из живых данных, не из блоков.
 */
export const EMS_INFO: PageContentDef = {
  page: "/ems/info",
  blocks: {
    "banner.image": image("Баннер EMS"),
    "about.title": text("О фракции EMS"),
    "about.image": image("Фото EMS"),
    "about.body": rich("Описание EMS. Текст добавит редактор."),
    "hr.title": text("Кадровые заявления"),
    "hr.blacklist": link("Вынесение из ЧС", ""),
    "hr.blacklist.hint": text("Заявление на вынесение из чёрного списка"),
    "hr.restore": link("Восстановление", ""),
    "hr.restore.hint": text("Заявление на восстановление"),
    "hr.transfer": link("Перевод в EMS", ""),
    "hr.transfer.hint": text("Из другой фракции"),
    "hr.join": link("Трудоустройство", ""),
    "hr.join.hint": text("Заявление на трудоустройство"),
    "services.title": text("Публичные сервисы"),
    "services.feedback": link("Жалобы и предложения", ""),
    "services.feedback.hint": text("Жалоба или идея"),
    "services.appointment": link("Запись на приём", ""),
    "services.appointment.hint": text("К специалистам EMS"),
    "services.pass": link("Пропуск EMS", ""),
    "services.pass.hint": text("На территорию EMS"),
    "charter.title": text("Устав EMS"),
    "docs.title": text("Официальные документы"),
    "licenses.title": text("Лицензии парамедика"),
    "licenses.image": image("Лицензия парамедика"),
    "licenses.body": rich("Что даёт лицензия и как её получить. Текст добавит редактор."),
    "licenses.apply": link("Заявление на лицензию", ""),
    "prices.title": text("Прейскурант"),
  },
};

/**
 * В2 «Инструменты EMS»: группы из ТЗ. Формы — ссылки ✎: адрес вписывает техадминистратор, когда форма
 * готова (как на Б1); пока адреса нет — «Форма появится позже». Страницы сайта — постоянные ссылки в коде.
 */
export const EMS_TOOLS: PageContentDef = {
  page: "/ems/tools",
  blocks: {
    "info.ideas": link("Идеи и предложения", ""),
    "hr.position": link("Заявление на должность", ""),
    "hr.transfer": link("Перевод в другой отдел", ""),
    "hr.leave": link("Одобрение перевода из EMS", ""),
    "hr.qualification": link("Квалификация «Терапевт»", ""),
    "hr.reattestation": link("Запись на переаттестацию", ""),
    "hr.blat": link("Запрос на блат", ""),
    "time.break": link("Перерыв / обед", ""),
    "time.ic": link("IC-отпуск", ""),
    "time.ooc": link("OOC-отпуск", ""),
    "reports.help": link("Отчёт о помощи старшего состава", ""),
    "reports.briefing": link("Отчёт после брифинга", ""),
    "reports.work": link("Отчёт о проделанной работе", ""),
    "discipline.workoff": link("Отработка", ""),
    "discipline.appeal": link("Обжалование", ""),
  },
};

/**
 * Ссылки на формы отдела с главной отдела (Г1–Г5), кроме отчёта на повышение — он из конструктора.
 * Запись на экзамен и лекцию — свой сервис (/ems/me/exams), не ссылка.
 */
const DEPT_FORMS: Record<string, Record<string, string>> = {
  PM: { weekly: "Еженедельный отчёт PM" },
  IN: {},
  DI: { weekly: "Недельный отчёт DI" },
  PSID: { weekly: "Недельник PSID" },
  HAD: {},
};

/** Г1–Г5: об отделе (✎) и ссылки на его формы. */
export const EMS_DEPT_PAGES: Record<string, PageContentDef> = Object.fromEntries(
  Object.entries(DEPT_FORMS).map(([dept, forms]) => [
    dept,
    {
      page: `/ems/${dept.toLowerCase()}`,
      blocks: {
        "about.title": text(`Об отделе ${dept}`),
        "about.body": rich(
          `Чем занимается отдел ${dept}, кого принимают и к кому обращаться. Текст добавит редактор.`,
        ),
        ...Object.fromEntries(Object.entries(forms).map(([k, label]) => [`form.${k}`, link(label, "")])),
      },
    } satisfies PageContentDef,
  ]),
);

/** Б5 «Лицензии парамедика»: о лицензии и ссылка на заявление; реестр — живые данные. */
export const EMS_LICENSES: PageContentDef = {
  page: "/ems/licenses",
  blocks: {
    "about.title": text("О лицензии"),
    "about.image": image("Образец лицензии"),
    "about.body": rich(
      "Кому нужна лицензия, что для неё нужно и сколько она действует. Текст добавит редактор.",
    ),
    apply: link("Заявление на лицензию", ""),
  },
};

/** Д10 «Терапевт»: о квалификации и регламент (✎ — куратор PSID); формы, экзамен и реестр — живые данные. */
export const EMS_THERAPIST: PageContentDef = {
  page: "/ems/work/therapist",
  blocks: {
    "about.title": text("О квалификации «Терапевт»"),
    "about.body": rich(
      "Кто такой терапевт, что он делает и как получить квалификацию. Текст добавит куратор PSID.",
    ),
    "rules.title": text("Регламент и памятки"),
    "rules.body": rich(
      "Регламент выдачи медицинских справок и памятки терапевта. Текст добавит куратор PSID.",
    ),
  },
};

/** Все страницы с ✎: по адресу сервер узнаёт, какие ключи и какого вида можно сохранить. */
export const CONTENT_PAGES: Record<string, PageContentDef> = Object.fromEntries(
  [HOME, HELP, EMS_INFO, EMS_LICENSES, EMS_TOOLS, EMS_THERAPIST, ...Object.values(EMS_DEPT_PAGES)].map(
    (p) => [p.page, p],
  ),
);
