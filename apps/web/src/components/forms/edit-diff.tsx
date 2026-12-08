import {
  type AnswerChange,
  answerChanges,
  answerText,
  type FormAnswer,
  type FormAnswers,
  type FormQuestion,
  type FormSchema,
} from "@shelby/core/site";
import { answersOf } from "@/lib/forms";

const media = (a: FormAnswer | undefined): string[] =>
  typeof a === "object" && !Array.isArray(a) ? [...a.files.map((f) => `/media/${f}`), ...a.links] : [];

const isMedia = (q: FormQuestion) => q.type === "photo" || q.type === "video";

function MediaLinks({ label, hrefs, q }: { label: string; hrefs: string[]; q: FormQuestion }) {
  if (!hrefs.length) return null;
  return (
    <span className="flex flex-wrap gap-x-2">
      <span className="text-muted-foreground">{label}:</span>
      {hrefs.map((h, i) => (
        <a
          key={h}
          href={h}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="break-all text-amber-300"
        >
          {h.startsWith("/media/") ? `${q.type === "video" ? "видео" : "фото"} ${i + 1}` : h}
        </a>
      ))}
    </span>
  );
}

function Change({ c }: { c: AnswerChange }) {
  const q = c.question;
  const before = media(c.before);
  const after = media(c.after);
  return (
    <li className="grid gap-0.5">
      <span className="text-muted-foreground">{q.title}</span>
      {isMedia(q) ? (
        <>
          <MediaLinks label="Убрано" hrefs={before.filter((x) => !after.includes(x))} q={q} />
          <MediaLinks label="Добавлено" hrefs={after.filter((x) => !before.includes(x))} q={q} />
        </>
      ) : (
        <>
          <span className="break-words whitespace-pre-line">
            <span className="text-muted-foreground">Было: </span>
            {c.before === undefined ? "пусто" : answerText(q, c.before)}
          </span>
          <span className="break-words whitespace-pre-line">
            <span className="text-muted-foreground">Стало: </span>
            {c.after === undefined ? "пусто" : answerText(q, c.after)}
          </span>
        </>
      )}
    </li>
  );
}

/**
 * Что изменил автор этой правкой (№81): ответы до неё хранит событие, после — следующая правка или сама
 * заявка. Не правка — ничего.
 */
export function EditDiff({
  events,
  id,
  schema,
  current,
}: {
  events: readonly { id: number; previous: string | null }[];
  /** Событие, под которым показываем. */
  id: number;
  schema: FormSchema;
  current: FormAnswers;
}) {
  const i = events.findIndex((e) => e.id === id);
  const previous = events[i]?.previous;
  if (!previous) return null;
  const next = events.slice(i + 1).find((e) => e.previous)?.previous;
  const changes = answerChanges(schema, answersOf(previous), next ? answersOf(next) : current);
  if (!changes.length) return <span className="text-sm text-muted-foreground">Ответы не изменились.</span>;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-amber-300">Что изменено ({changes.length})</summary>
      <ul className="m-0 mt-2 grid list-none gap-2 rounded-lg border bg-muted p-3">
        {changes.map((c) => (
          <Change key={c.question.id} c={c} />
        ))}
      </ul>
    </details>
  );
}
