"use client";

import { Button } from "@shelby/ui/button";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { type SubmissionCommand, submissionCommand } from "@/lib/form-actions";
import type { SubmissionAccess } from "@/lib/forms";

const area =
  "w-full resize-y rounded-md border border-input bg-card px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground";

/** Кнопки заявки по правам того, кто её открыл (§8.3): проверяющему, автору, старшему. */
export function SubmissionActions({
  token,
  access,
  retryHref,
  decided,
  approveBlocked = null,
  next = null,
  id,
}: {
  token: string;
  access: SubmissionAccess;
  retryHref: string | null;
  /** Текущее решение — для «Изменить решение». */
  decided: "approved" | "rejected" | null;
  /** Почему одобрить пока нельзя (не все доказательства оценены): кнопка неактивна, причина — рядом. */
  approveBlocked?: string | null;
  /** Следующая заявка в очереди проверяющего: ссылка после решения, чтобы не возвращаться к списку. */
  next?: { href: string; label: string } | null;
  /** Якорь блока: альбом доказательств прокручивает к решению, когда оценено всё. */
  id?: string;
}) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const run = async (cmd: SubmissionCommand, ask?: () => Promise<boolean>) => {
    // Отказ, возврат и смена решения — с комментарием: подсказать сразу, не дожидаясь ответа сервера.
    if (
      (cmd.action === "reject" || cmd.action === "return" || cmd.action === "override") &&
      !comment.trim()
    ) {
      setResult({ ok: false, message: "Напишите комментарий: без него отказать или вернуть нельзя." });
      return;
    }
    if (ask && !(await ask())) return;
    start(async () => {
      const r = await submissionCommand(token, cmd);
      setResult(r);
      if (r.ok) {
        setComment("");
        router.refresh();
      }
    });
  };

  const decide = access.approve || access.reject || access.return;
  const any =
    access.ownReview ||
    access.take ||
    access.takeover ||
    access.release ||
    decide ||
    access.override ||
    access.edit ||
    access.withdraw ||
    access.resubmit ||
    retryHref;
  if (!any && !next) return null;

  return (
    <section
      id={id}
      className="grid scroll-mt-20 gap-3 rounded-xl border bg-card p-5"
      aria-label="Действия с заявкой"
    >
      {access.ownReview ? (
        <p className="m-0 text-sm text-muted-foreground">Это подали вы, решение принимает другой человек.</p>
      ) : null}
      {access.take ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => run({ action: "take" })} disabled={pending}>
            Взять на рассмотрение
          </Button>
          <span className="text-sm text-muted-foreground">
            Пока заявка у вас, другой проверяющий её не возьмёт.
          </span>
        </div>
      ) : null}

      {access.takeover ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={() =>
              run({ action: "takeover" }, () =>
                confirmAction("Забрать заявку у другого проверяющего?", { action: "Забрать" }),
              )
            }
            disabled={pending}
          >
            Перехватить
          </Button>
          <span className="text-sm text-muted-foreground">
            Решения нет больше 30 минут — заявку можно забрать себе.
          </span>
        </div>
      ) : null}

      {decide || access.override ? (
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">
            Комментарий {access.override && !decide ? "(обязателен)" : "(обязателен для отказа и возврата)"}
          </span>
          <textarea
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Что не так или что поправить"
            className={area}
          />
        </label>
      ) : null}

      {decide ? (
        <div className="flex flex-wrap gap-2">
          {access.approve ? (
            <Button
              onClick={() => run({ action: "approve", comment })}
              disabled={pending || !!approveBlocked}
              title={approveBlocked ?? undefined}
            >
              Одобрить
            </Button>
          ) : null}
          {access.return ? (
            <Button variant="secondary" onClick={() => run({ action: "return", comment })} disabled={pending}>
              Вернуть на доработку
            </Button>
          ) : null}
          {access.reject ? (
            <Button variant="ems" onClick={() => run({ action: "reject", comment })} disabled={pending}>
              Отклонить
            </Button>
          ) : null}
        </div>
      ) : null}

      {decide && approveBlocked ? (
        <p className="m-0 text-sm text-muted-foreground">{approveBlocked}</p>
      ) : null}

      {access.release ? (
        <div>
          <Button variant="ghost" onClick={() => run({ action: "release" })} disabled={pending}>
            Снять бронь
          </Button>
        </div>
      ) : null}

      {access.override && decided ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              run({ action: "override", to: decided === "approved" ? "rejected" : "approved", comment }, () =>
                confirmAction("Изменить решение другого проверяющего? Это попадёт в журнал.", {
                  action: "Изменить решение",
                }),
              )
            }
            disabled={pending}
          >
            {decided === "approved" ? "Изменить решение: отклонить" : "Изменить решение: одобрить"}
          </Button>
        </div>
      ) : null}

      {access.edit || access.withdraw || access.resubmit || retryHref ? (
        <div className="flex flex-wrap gap-2">
          {access.edit ? (
            <Button asChild variant="secondary">
              <Link href={`/r/${token}?edit=1`}>Изменить ответы</Link>
            </Button>
          ) : null}
          {access.resubmit ? (
            <Button asChild>
              <Link href={`/r/${token}?edit=1`}>Доработать</Link>
            </Button>
          ) : null}
          {access.withdraw ? (
            <Button
              variant="ghost"
              onClick={() =>
                run({ action: "withdraw" }, () =>
                  confirmAction("Отозвать заявление? Вернуть его будет нельзя.", {
                    action: "Отозвать",
                    danger: true,
                  }),
                )
              }
              disabled={pending}
            >
              Отозвать
            </Button>
          ) : null}
          {retryHref ? (
            <Button asChild>
              <Link href={retryHref}>Подать снова</Link>
            </Button>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}

      {next && !decide && !access.take && !access.takeover ? (
        <div>
          <Button asChild variant={result?.ok ? "default" : "secondary"}>
            <Link href={next.href}>
              {next.label}
              <ArrowRightIcon />
            </Link>
          </Button>
        </div>
      ) : null}
    </section>
  );
}
