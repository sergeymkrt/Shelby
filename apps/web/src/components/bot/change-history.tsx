import type { BotChange } from "@/lib/bot-panel";

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "ждёт бота", tone: "text-muted-foreground" },
  done: { label: "бот применил", tone: "text-success" },
  failed: { label: "бот не смог применить", tone: "text-ems-foreground" },
};

/** Упоминания Discord в строке лога — читаемым текстом: роли и каналы по именам знает только бот. */
const plain = (line: string, names: ReadonlyMap<string, string>) =>
  line
    .replace(/<@&(\d+)>/g, (_, id: string) => `@${names.get(id) ?? id}`)
    .replace(/<#(\d+)>/g, (_, id: string) => `#${names.get(id) ?? id}`)
    .replace(/<@(\d+)>/g, (_, id: string) => `@${names.get(id) ?? id}`);

/** История правок настроек бота с сайта: время МСК, автор, что изменилось и применил ли бот. */
export function ChangeHistory({
  changes,
  names,
  empty = "Правок с сайта ещё не было.",
}: {
  changes: BotChange[];
  names: ReadonlyMap<string, string>;
  empty?: string;
}) {
  if (!changes.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="m-0 grid list-none gap-3 p-0">
      {changes.map((c) => {
        const status = STATUS[c.status] ?? { label: c.status, tone: "text-muted-foreground" };
        return (
          <li key={c.id} className="grid gap-1 rounded-lg border bg-card px-4 py-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {dateTime.format(c.at)} МСК
              </span>
              <span className="font-medium">{c.actorName ?? c.actorId ?? "—"}</span>
              <span className={status.tone}>{status.label}</span>
            </div>
            {c.changes.length ? (
              <ul className="m-0 grid gap-0.5 pl-4 text-muted-foreground">
                {c.changes.map((line, i) => (
                  <li key={i}>{plain(line, names)}</li>
                ))}
              </ul>
            ) : null}
            {c.error ? <p className="m-0 text-ems-foreground">{c.error}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
