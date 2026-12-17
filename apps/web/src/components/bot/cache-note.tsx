const dateTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** Откуда роли, каналы и участники в полях: кэш сервера семьи, который ведёт бот. */
export function BotCacheNote({ synced, empty }: { synced: Date | null; empty: boolean }) {
  if (empty)
    return (
      <p role="alert" className="m-0 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
        Бот семьи ещё не прислал роли и каналы сервера. Они появятся после его запуска.
      </p>
    );
  return (
    <p className="m-0 text-sm text-muted-foreground">
      Роли, каналы и участники — с сервера семьи
      {synced ? `, данные на ${dateTime.format(synced)} МСК` : ""}. Правку видно боту сразу, он пишет её в лог
      настроек.
    </p>
  );
}
