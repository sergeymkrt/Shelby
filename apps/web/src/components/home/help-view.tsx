"use client";

import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { useBlock } from "@/components/content/edit-provider";
import { EFaq, ELink, ERich, EText, useFaqCount } from "@/components/content/editable";

const SECTIONS = ["section.site", "section.forms", "section.status"] as const;

function HelpSection({ id, filter }: { id: (typeof SECTIONS)[number]; filter: string }) {
  const { editing } = useBlock(`${id}.title`, "text");
  const matches = useFaqCount([`${id}.items`], filter);
  if (!editing && !matches) return null;
  return (
    <section className="grid gap-3">
      <EText
        k={`${id}.title`}
        as="h2"
        className="m-0 font-display text-lg font-semibold tracking-[-0.015em]"
      />
      <EFaq k={`${id}.items`} filter={filter} />
    </section>
  );
}

/** А3 «Помощь»: поиск по вопросам, разделы из ТЗ и контакты. Содержание — через ✎. */
export function HelpView() {
  const [filter, setFilter] = useState("");
  const { editing } = useBlock("lead", "rich");
  const keys = SECTIONS.map((s) => `${s}.items`);
  const total = useFaqCount(keys, "");
  const found = useFaqCount(keys, filter);

  return (
    <>
      <ERich k="lead" className="max-w-[65ch] text-muted-foreground" />

      {total || editing ? (
        <label className="relative block max-w-[520px]">
          <span className="sr-only">Поиск по помощи</span>
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Например: как подать отчёт"
            className="h-11 w-full rounded-md border border-input bg-muted pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground"
          />
        </label>
      ) : null}

      {SECTIONS.map((s) => (
        <HelpSection key={s} id={s} filter={filter} />
      ))}

      {!editing && !total ? (
        <p className="m-0 text-sm text-muted-foreground">Ответы на частые вопросы появятся здесь.</p>
      ) : !editing && filter && !found ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          Ничего не нашлось. Попробуйте другие слова или напишите в поддержку.
        </p>
      ) : null}

      <section className="grid gap-3 rounded-xl border bg-card p-6">
        <EText
          k="contacts.title"
          as="h2"
          className="m-0 font-display text-lg font-semibold tracking-[-0.015em]"
        />
        <ERich k="contacts.body" className="text-muted-foreground" />
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <ELink k="contacts.discordEms" className="text-amber-300 no-underline hover:underline" />
          <ELink k="contacts.discordShelby" className="text-amber-300 no-underline hover:underline" />
          <ELink k="contacts.support" className="text-amber-300 no-underline hover:underline" />
        </div>
      </section>
    </>
  );
}
