import { FORM_QUESTION_TYPE_TITLE, type FormSchema } from "@shelby/core/site";
import { RichLine, RichText } from "@/components/content/rich-text";

/** Вопросы формы только для просмотра: без полей и отправки. */
export function FormPreview({ schema }: { schema: FormSchema }) {
  const titles = new Map(schema.questions.map((q) => [q.id, q.title]));
  return (
    <div className="grid max-w-[760px] gap-3">
      <p role="note" className="m-0 rounded-md border bg-card px-4 py-3 text-sm">
        Только просмотр: этот отчёт подают сотрудники отдела.
      </p>
      <ol className="m-0 grid list-none gap-3 p-0">
        {schema.questions.map((q, i) => (
          <li key={q.id} className="grid gap-1.5 rounded-xl border bg-card p-5">
            <span className="text-[15px] font-medium">
              {i + 1}. <RichLine text={q.title} />
              {q.required ? <span className="text-ems-foreground"> *</span> : null}
            </span>
            {q.hint ? <RichText text={q.hint} className="text-sm text-muted-foreground" /> : null}
            {q.type === "select" || q.type === "checkboxes" ? (
              <ul className="m-0 pl-5 text-sm">
                {q.options.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {FORM_QUESTION_TYPE_TITLE[q.type]}
              {(q.type === "photo" || q.type === "video") && q.links ? " или ссылки" : ""}
              {q.required ? "" : " · необязательно"}
              {q.showIf
                ? ` · если в «${titles.get(q.showIf.questionId) ?? ""}» выбрано: ${q.showIf.anyOf.join(", ")}`
                : ""}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
