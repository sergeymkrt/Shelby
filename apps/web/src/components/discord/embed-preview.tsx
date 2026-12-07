import type { OutboxMessage } from "@shelby/core/site";

/** Упоминания Discord в примере: роль, участник, канал — без ID. */
const mentions = (s: string) =>
  s
    .replace(/<@&\d+>/g, "@роль")
    .replace(/<@!?\d+>/g, "@участник")
    .replace(/<#\d+>/g, "#канал")
    .replace(/\*\*(.+?)\*\*/g, "$1");

/**
 * Пример сообщения, как его покажет Discord: текст, полоса цвета embed, заголовок, описание, поля.
 * Цвет полосы — тот, что уйдёт в Discord (константа сообщения), а не цвет сайта. Кнопки-ссылки — под
 * сообщением, как в Discord.
 */
export function EmbedPreview({ message }: { message: OutboxMessage }) {
  return (
    <div className="grid gap-2 rounded-lg border bg-background p-3 text-sm">
      {message.content ? <p className="m-0 text-info">{mentions(message.content)}</p> : null}
      {(message.embeds ?? []).map((e, i) => (
        <div
          key={i}
          className="grid gap-1.5 rounded-md border-l-4 bg-muted px-3 py-2"
          style={e.color ? { borderLeftColor: `#${e.color.toString(16).padStart(6, "0")}` } : undefined}
        >
          {e.author ? <span className="text-xs font-semibold">{e.author.name}</span> : null}
          {e.title ? (
            <span className={e.url ? "font-semibold text-info" : "font-semibold"}>{mentions(e.title)}</span>
          ) : null}
          {e.description ? <p className="m-0 whitespace-pre-line">{mentions(e.description)}</p> : null}
          {e.fields?.length ? (
            <dl className="m-0 grid gap-1.5">
              {e.fields.map((f, j) => (
                <div key={j}>
                  <dt className="text-xs font-semibold">{mentions(f.name)}</dt>
                  <dd className="m-0 whitespace-pre-line text-muted-foreground">{mentions(f.value)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {e.footer ? <span className="text-xs text-muted-foreground">{e.footer.text}</span> : null}
        </div>
      ))}
      {message.buttons?.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {message.buttons.map((b) => (
            <li key={b.url} className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium">
              {b.emoji ? `${b.emoji} ` : ""}
              {b.label} ↗
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
