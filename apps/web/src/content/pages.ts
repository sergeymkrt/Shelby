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

/** Все страницы с ✎: по адресу сервер узнаёт, какие ключи и какого вида можно сохранить. */
export const CONTENT_PAGES: Record<string, PageContentDef> = Object.fromEntries(
  [HOME, HELP].map((p) => [p.page, p]),
);
