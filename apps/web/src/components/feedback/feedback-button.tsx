"use client";

import { Dialog, DialogContent, DialogTrigger } from "@shelby/ui/dialog";
import { MessageSquareWarningIcon } from "lucide-react";
import { useState } from "react";
import { FeedbackForm } from "./feedback-form";

/** Кнопка в Header «Сообщить о проблеме»: форма замечания поверх страницы, адрес страницы — сам. */
export function FeedbackButton({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Адрес — в момент открытия: страница с запросом, без адреса сайта.
        if (next) setPage(`${window.location.pathname}${window.location.search}`);
        setOpen(next);
      }}
    >
      <DialogTrigger className={className} aria-label="Сообщить о проблеме" title="Сообщить о проблеме">
        <MessageSquareWarningIcon strokeWidth={1.75} />
      </DialogTrigger>
      <DialogContent
        title="Сообщить о проблеме"
        description="Ошибка, поправка или идея — увидит техадминистратор, ответ придёт в уведомления."
        className="w-[min(94vw,640px)]"
      >
        {/* Ключ — страница: на другой странице форма начинается заново с её адресом. */}
        <FeedbackForm key={page} page={page} onSent={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
