import { EMS_DEPARTMENTS } from "@shelby/core/site";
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
    "hero.lead": rich("Сайт семьи Shelby. Текст приветствия появится здесь."),
    "hero.image": image("Баннер Shelby"),
    "intro.title": text("Что за сайт"),
    "intro.body": rich("Коротко о сайте и семье Shelby. Текст добавит редактор."),
    "card.ems.title": text("EMS"),
    "card.ems.body": rich("О фракции EMS."),
    "card.famq.title": text("Shelby FAMQ"),
    "card.famq.body": rich("О семье Shelby."),
    "actions.title": text("Быстрые действия"),
    "action.joinEms": text("Вступить в EMS"),
    "action.joinEms.hint": text("Форма трудоустройства"),
    "action.joinFamily": link("Вступить в семью", ""),
    "action.joinFamily.hint": text("Заявка через Discord Shelby"),
    "action.service": text("Нужна услуга врача"),
    "action.service.hint": text("Запись на приём, пропуск, жалобы и предложения"),
    "action.rules": text("Устав и цены"),
    "action.rules.hint": text("Устав, документы, лицензии и прейскурант"),
    "action.calendar": text("Общий календарь"),
    "action.calendar.hint": text("События семьи"),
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

/** Г1–Г5: об отделе (✎) (формы отдела — из конструктора). */
export const EMS_DEPT_PAGES: Record<string, PageContentDef> = Object.fromEntries(
  EMS_DEPARTMENTS.map((dept) => [
    dept,
    {
      page: `/ems/${dept.toLowerCase()}`,
      blocks: {
        "about.title": text(`Об отделе ${dept}`),
        "about.body": rich(
          `Чем занимается отдел ${dept}, кого принимают и к кому обращаться. Текст добавит редактор.`,
        ),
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

/**
 * Е1 «Семья Shelby» (публичная): тексты и фото правят техадминистратор и руководство семьи. Руководство,
 * численность по рангам и автопарк — живые данные бота семьи, не блоки.
 */
export const FAMQ_INFO: PageContentDef = {
  page: "/famq",
  blocks: {
    "hero.overline": text("Shelby FAMQ"),
    "hero.title": text("Семья Shelby"),
    "hero.lead": rich("Приветствие семьи. Текст добавит руководство."),
    "hero.image": image("Баннер семьи"),
    "about.title": text("Кто мы"),
    "about.body": rich("История семьи и чем мы живём. Текст добавит руководство."),
    "leaders.title": text("Руководство"),
    "roster.title": text("Состав"),
    "property.title": text("Имущество и автопарк"),
    "property.body": rich("Имущество семьи. Текст добавит руководство."),
    "life.title": text("Мероприятия и достижения"),
    "life.body": rich("Совместные мероприятия, достижения и примеры жизни семьи. Текст добавит руководство."),
    "life.photo1": image("Фото семьи"),
    "life.photo2": image("Фото семьи"),
    "life.photo3": image("Фото семьи"),
    "join.title": text("Вступить в семью"),
    "join.body": rich("Заявка подаётся в Discord семьи: канал верификации, кнопка «Пройти верификацию»."),
    "join.link": link("Discord Shelby", ""),
  },
};

/** Е2 «Кабинет участника»: семейные объявления — правит руководство семьи. */
export const FAMQ_HOME: PageContentDef = {
  page: "/famq/home",
  blocks: {
    "news.title": text("Семейные объявления"),
    "news.body": rich("Объявлений пока нет. Их добавит руководство семьи."),
  },
};

/** Все страницы с ✎: по адресу сервер узнаёт, какие ключи и какого вида можно сохранить. */
export const CONTENT_PAGES: Record<string, PageContentDef> = Object.fromEntries(
  [
    HOME,
    HELP,
    EMS_INFO,
    EMS_LICENSES,
    EMS_THERAPIST,
    FAMQ_INFO,
    FAMQ_HOME,
    ...Object.values(EMS_DEPT_PAGES),
  ].map((p) => [p.page, p]),
);
