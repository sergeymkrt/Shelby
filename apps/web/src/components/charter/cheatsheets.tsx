"use client";

import { CHARTER_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { confirmAction } from "@/components/confirm";
import { LoginButton } from "@/components/login-button";
import { cn } from "@shelby/ui/utils";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  articleVersion,
  type CharterResult,
  createSheet,
  deleteSheet,
  markSeen,
  orderSheetItems,
  orderSheets,
  removeFromSheet,
  renameSheet,
  saveNote,
} from "@/lib/charter-actions";
import { articleAnchor, field, type SheetItemView, type SheetView } from "./types";
import { CharterBody } from "./charter-body";

const move = <T,>(list: T[], i: number, d: -1 | 1): T[] => {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
};

/**
 * Личные шпаргалки (Б2): несколько именованных, свой порядок, свои заметки к статьям. Оригинал устава
 * не меняют; если статью изменили после того, как её видели, пункт помечен и можно сравнить.
 */
export function Cheatsheets({ sheets }: { sheets: SheetView[] | null }) {
  const [activeId, setActiveId] = useState<number | null>(sheets?.[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!sheets)
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-5 py-4">
        <p className="m-0 text-sm text-muted-foreground">
          Личные шпаргалки по уставу: соберите нужные статьи и допишите свои заметки.
        </p>
        <LoginButton next="/ems/charter" size="sm" variant="secondary" className="ml-auto">
          Войти
        </LoginButton>
      </section>
    );

  const active = sheets.find((s) => s.id === activeId) ?? sheets[0] ?? null;
  const run = (fn: () => Promise<CharterResult>, onOk?: (r: CharterResult & { ok: true }) => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) onOk?.(r);
      else setError(r.message);
    });

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="sheets-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="sheets-title" className="m-0 mr-2 font-display text-lg font-semibold tracking-[-0.015em]">
          Мои шпаргалки
        </h2>
        <div role="tablist" aria-label="Шпаргалки" className="flex flex-wrap gap-1">
          {sheets.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active?.id === s.id}
              onClick={() => setActiveId(s.id)}
              className="inline-flex h-8 cursor-pointer items-center rounded-md border-0 bg-transparent px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground aria-selected:bg-secondary aria-selected:text-foreground"
            >
              {s.title}
              <span className="ml-1.5 font-mono text-xs text-muted-foreground">{s.items.length}</span>
            </button>
          ))}
        </div>
        {creating ? (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => createSheet(title),
                (r) => {
                  setCreating(false);
                  setTitle("");
                  if (r.id) setActiveId(r.id);
                },
              );
            }}
          >
            <input
              autoFocus
              value={title}
              maxLength={CHARTER_LIMITS.sheetTitle}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Название"
              aria-label="Название шпаргалки"
              className={cn(field, "h-8 w-44 text-sm")}
            />
            <Button type="submit" size="sm" disabled={pending}>
              Создать
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setCreating(false)}>
              Отмена
            </Button>
          </form>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
            <PlusIcon />
            Создать
          </Button>
        )}
      </div>

      {error ? (
        <span role="alert" className="text-sm text-ems-foreground">
          {error}
        </span>
      ) : null}

      {!active ? (
        <p className="m-0 text-sm text-muted-foreground">
          Шпаргалок пока нет. Создайте шпаргалку и добавляйте статьи кнопкой «В шпаргалку».
        </p>
      ) : (
        <Sheet
          key={active.id}
          sheet={active}
          index={sheets.indexOf(active)}
          total={sheets.length}
          pending={pending}
          run={run}
          onMove={(d) => run(() => orderSheets(move(sheets, sheets.indexOf(active), d).map((s) => s.id)))}
          onDeleted={() => setActiveId(null)}
        />
      )}
    </section>
  );
}

function Sheet({
  sheet,
  index,
  total,
  pending,
  run,
  onMove,
  onDeleted,
}: {
  sheet: SheetView;
  index: number;
  total: number;
  pending: boolean;
  run: (fn: () => Promise<CharterResult>, onOk?: () => void) => void;
  onMove: (d: -1 | 1) => void;
  onDeleted: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(sheet.title);
  const ids = sheet.items.map((i) => i.articleId);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-1">
        {renaming ? (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => renameSheet(sheet.id, title),
                () => setRenaming(false),
              );
            }}
          >
            <input
              value={title}
              maxLength={CHARTER_LIMITS.sheetTitle}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Название шпаргалки"
              className={cn(field, "h-8 w-52 text-sm")}
            />
            <Button type="submit" size="sm" disabled={pending}>
              Сохранить
            </Button>
          </form>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
            Переименовать
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Шпаргалку левее"
          disabled={index === 0 || pending}
          onClick={() => onMove(-1)}
        >
          <ArrowLeftIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Шпаргалку правее"
          disabled={index === total - 1 || pending}
          onClick={() => onMove(1)}
        >
          <ArrowRightIcon />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={pending}
          onClick={async () => {
            if (
              await confirmAction(`Удалить шпаргалку «${sheet.title}»? Устав это не затронет.`, {
                action: "Удалить",
                danger: true,
              })
            )
              run(() => deleteSheet(sheet.id), onDeleted);
          }}
        >
          Удалить шпаргалку
        </Button>
      </div>

      {sheet.items.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          Пусто. Добавляйте статьи кнопкой «В шпаргалку» у статьи.
        </p>
      ) : (
        <ol className="m-0 grid list-none gap-2 p-0">
          {sheet.items.map((item, i) => (
            <Item
              key={item.articleId}
              sheetId={sheet.id}
              item={item}
              first={i === 0}
              last={i === sheet.items.length - 1}
              pending={pending}
              run={run}
              onMove={(d) => run(() => orderSheetItems(sheet.id, move(ids, i, d)))}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function Item({
  sheetId,
  item,
  first,
  last,
  pending,
  run,
  onMove,
}: {
  sheetId: number;
  item: SheetItemView;
  first: boolean;
  last: boolean;
  pending: boolean;
  run: (fn: () => Promise<CharterResult>, onOk?: () => void) => void;
  onMove: (d: -1 | 1) => void;
}) {
  const [note, setNote] = useState(item.note);
  const [saved, setSaved] = useState(item.note);
  const [noteState, setNoteState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [old, setOld] = useState<{ number: string; title: string; body: string } | null>(null);
  const changed = !item.deleted && item.version > item.seenVersion;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Заметка сохраняется сама через секунду после последней правки.
  useEffect(() => {
    if (note === saved) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setNoteState("saving");
      const r = await saveNote(sheetId, item.articleId, note);
      if (r.ok) {
        setSaved(note);
        setNoteState("saved");
      } else setNoteState("error");
    }, 1000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [note, saved, sheetId, item.articleId]);

  return (
    <li className={cn("grid gap-2 rounded-lg border p-4", changed && "border-primary/50")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {item.deleted ? (
          <span className="font-mono text-sm font-semibold text-muted-foreground line-through">
            {item.number}
          </span>
        ) : (
          <a href={`#${articleAnchor(item.number)}`} className="font-mono text-sm font-semibold text-primary">
            {item.number}
          </a>
        )}
        {item.title ? <span className="text-[15px] font-semibold">{item.title}</span> : null}
        {item.deleted ? <span className="text-xs text-ems-foreground">Статья убрана из устава</span> : null}
        {changed ? <span className="text-xs text-primary">Статья изменилась</span> : null}
        <span className="ml-auto flex gap-0.5">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Выше"
            disabled={first || pending}
            onClick={() => onMove(-1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Ниже"
            disabled={last || pending}
            onClick={() => onMove(1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Убрать ${item.number} из шпаргалки`}
            disabled={pending}
            onClick={() => run(() => removeFromSheet(sheetId, item.articleId))}
          >
            <XIcon />
          </Button>
        </span>
      </div>

      <CharterBody text={item.body} className="text-sm text-muted-foreground" />

      {changed ? (
        <div className="grid gap-2 rounded-md bg-muted p-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={async () =>
                setOld(old ? null : await articleVersion(item.articleId, item.seenVersion))
              }
            >
              {old ? "Скрыть прежний текст" : "Что было раньше"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => run(() => markSeen(sheetId, item.articleId))}
            >
              Ознакомился
            </Button>
          </div>
          {old ? (
            <div className="grid gap-1">
              <span className="text-xs text-muted-foreground">Так статья выглядела, когда вы её видели:</span>
              <CharterBody text={old.body} className="text-sm" />
            </div>
          ) : null}
        </div>
      ) : null}

      <label className="grid gap-1">
        <span className="sr-only">Заметка к {item.number}</span>
        <textarea
          value={note}
          rows={2}
          maxLength={CHARTER_LIMITS.note}
          placeholder="Своя заметка"
          onChange={(e) => {
            setNote(e.target.value);
            setNoteState("idle");
          }}
          className={cn(field, "py-2 text-sm")}
        />
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {noteState === "saving"
            ? "Сохраняем…"
            : noteState === "saved"
              ? "Заметка сохранена"
              : noteState === "error"
                ? "Не удалось сохранить заметку"
                : ""}
        </span>
      </label>
    </li>
  );
}
