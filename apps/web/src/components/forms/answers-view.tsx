import {
  answerText,
  FORM_ARCHIVE_KEY,
  type FormAnswers,
  type FormSchema,
  isEmptyAnswer,
  isQuestionVisible,
} from "@shelby/core/site";
import { FileArchiveIcon, LinkIcon } from "lucide-react";
import { RichLine, RichText } from "@/components/content/rich-text";

/** Ответы заявки по её версии формы: пустые и скрытые условием вопросы не показываются. */
export function AnswersView({ schema, answers }: { schema: FormSchema; answers: FormAnswers }) {
  const shown = schema.questions.filter(
    (q) => !isEmptyAnswer(answers[q.id]) && isQuestionVisible(schema, q, answers),
  );
  if (!shown.length) return <p className="m-0 text-sm text-muted-foreground">Ответов нет.</p>;
  return (
    <dl className="m-0 grid gap-4">
      {shown.map((q) => {
        const a = answers[q.id]!;
        return (
          <div key={q.id} className="grid gap-1.5">
            <dt className="text-sm text-muted-foreground">
              <RichLine text={q.title} />
            </dt>
            <dd className="m-0">
              {typeof a === "object" && !Array.isArray(a) ? (
                <div className="grid gap-2">
                  {a.files.length ? (
                    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 p-0">
                      {a.files.map((key) => (
                        <li key={key} className="aspect-square overflow-hidden rounded-md border bg-muted">
                          {FORM_ARCHIVE_KEY.test(key) ? (
                            <a
                              href={`/media/${key}?download=arhiv.${key.split(".").pop()}`}
                              className="grid size-full content-center justify-items-center gap-1 text-sm text-amber-300 no-underline"
                            >
                              <FileArchiveIcon aria-hidden className="size-7" strokeWidth={1.5} />
                              Скачать архив
                            </a>
                          ) : q.type === "video" ? (
                            <video
                              src={`/media/${key}`}
                              controls
                              preload="none"
                              className="size-full object-cover"
                            />
                          ) : (
                            <a href={`/media/${key}`} target="_blank" rel="noopener noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/media/${key}`}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover"
                              />
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {a.links.map((l) => (
                    <a
                      key={l}
                      href={l}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="flex items-center gap-2 font-mono text-sm break-all text-amber-300"
                    >
                      <LinkIcon className="size-4 shrink-0" />
                      {l}
                    </a>
                  ))}
                </div>
              ) : q.type === "url" && typeof a === "string" ? (
                <a
                  href={a}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="font-mono text-sm break-all text-amber-300"
                >
                  {a}
                </a>
              ) : (
                <RichText text={answerText(q, a)} />
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
