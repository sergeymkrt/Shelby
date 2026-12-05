/** Дата и время по Москве — так их видят все на сервере EMS. В базе время в UTC. */
const msk = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

export const formatMsk = (date: Date): string => msk.format(date).replace(",", "");

const mskDay = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Moscow",
});

/** Только дата по Москве. */
export const formatMskDay = (date: Date): string => mskDay.format(date);

const mskTime = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/** Только время по Москве: «18:30». */
export const formatMskTime = (date: Date): string => mskTime.format(date);
