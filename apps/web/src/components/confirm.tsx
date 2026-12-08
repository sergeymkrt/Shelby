"use client";

import { Button } from "@shelby/ui/button";
import { Dialog, DialogContent } from "@shelby/ui/dialog";
import { useEffect, useState } from "react";

interface ConfirmOptions {
  /** Надпись на кнопке — само действие: «Удалить», «Выдать». */
  action: string;
  /** Кнопка отказа, если «Отмена» сбивает с толку. */
  cancel?: string;
  /** Удаление и то, что не вернуть: красная кнопка, фокус на отказе. */
  danger?: boolean;
}

interface Request extends ConfirmOptions {
  question: string;
  resolve: (ok: boolean) => void;
}

let show: ((r: Request) => void) | null = null;

/** Спросить в окне сайта вместо `window.confirm`. Вопрос до «? » — заголовок, остальное — пояснение. */
export function confirmAction(question: string, options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ question, resolve, ...options });
    else resolve(false);
  });
}

/** Окно подтверждения, одно на сайт (корневой layout). */
export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);
  useEffect(() => {
    show = setRequest;
    return () => {
      show = null;
    };
  }, []);
  if (!request) return null;
  const answer = (ok: boolean) => {
    setRequest(null);
    request.resolve(ok);
  };
  const split = request.question.lastIndexOf("? ");
  const title = split < 0 ? request.question : request.question.slice(0, split + 1);
  const text = split < 0 ? undefined : request.question.slice(split + 2);
  return (
    <Dialog open onOpenChange={(open) => !open && answer(false)}>
      <DialogContent
        role="alertdialog"
        title={title}
        description={text}
        className="w-[min(94vw,460px)] [&_h2]:py-3 [&_h2]:wrap-anywhere"
      >
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" autoFocus={request.danger} onClick={() => answer(false)}>
            {request.cancel ?? "Отмена"}
          </Button>
          <Button
            type="button"
            variant={request.danger ? "destructive" : "default"}
            autoFocus={!request.danger}
            onClick={() => answer(true)}
          >
            {request.action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Несохранённые правки: переход по ссылке — с вопросом в окне сайта, закрытие вкладки — с окном браузера
 * (его заменить нельзя).
 */
export function useUnsavedGuard(dirty: boolean, question: string) {
  useEffect(() => {
    if (!dirty) return;
    // Человек согласился уйти: повторный клик и сама навигация идут без вопросов.
    let leaving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!leaving) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (leaving || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      if (a.getAttribute("href")?.startsWith("#")) return;
      // Спросить раньше, чем ссылку обработает Next.
      e.preventDefault();
      e.stopPropagation();
      void confirmAction(question, { action: "Уйти без сохранения", cancel: "Остаться", danger: true }).then(
        (ok) => {
          if (!ok) return;
          leaving = true;
          timer = setTimeout(() => {
            leaving = false;
          }, 2000);
          a.click();
        },
      );
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, question]);
}
