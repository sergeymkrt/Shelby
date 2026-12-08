"use client";

import {
  CHARTER_LIMITS,
  CHARTER_MARK_TITLE,
  CHARTER_MARKS,
  splitCharterBody,
  richToPlain,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@shelby/ui/dropdown-menu";
import { cn } from "@shelby/ui/utils";
import {
  CheckIcon,
  UnfoldVerticalIcon,
  FoldVerticalIcon,
  LinkIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import {
  addToSheet,
  type CharterPreview,
  type CharterResult,
  createSheet,
  deleteArticle,
  deleteChapter,
  loadCharter,
  previewCharter,
  saveArticle,
  saveChapter,
} from "@/lib/charter-actions";
import { CharterBody } from "./charter-body";
import { Cheatsheets } from "./cheatsheets";
import { ToTop } from "./to-top";
import { type ArticleView, articleAnchor, type ChapterView, field, type SheetView } from "./types";

function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <span role="alert" className="text-sm text-ems-foreground">
      {message}
    </span>
  ) : null;
}

/** Найти статьи: номер с начала («2.4»), текст или название главы. */
function matches(q: string, a: ArticleView, chapter: ChapterView | undefined): boolean {
  if (!q) return true;
  if (/^\d+(\.\d*)*$/.test(q)) return a.number === q || a.number.startsWith(q.endsWith(".") ? q : `${q}.`);
  const t = q.toLowerCase();
  return (
    a.title.toLowerCase().includes(t) ||
    a.body.toLowerCase().includes(t) ||
    richToPlain(a.body).toLowerCase().includes(t) ||
    (chapter?.title.toLowerCase().includes(t) ?? false)
  );
}

/**
 * Б2 «Устав EMS»: поиск по номеру, тексту и главе, содержание, личные шпаргалки, ссылка на статью.
 * Редакторы (CD/DCD, техадминистратор) правят главы и статьи здесь же; прошлые редакции сохраняются.
 */
export function CharterView({
  chapters,
  articles,
  sheets,
  canEdit,
}: {
  chapters: ChapterView[];
  articles: ArticleView[];
  /** null — не вошёл: шпаргалки недоступны. */
  sheets: SheetView[] | null;
  canEdit: boolean;
}) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDetailsElement>(null);
  // Примечания, пояснения и исключения — свернуть или развернуть все разом; по одному — нажатием на блок.
  const foldMarks = (fold: boolean) =>
    root.current?.querySelectorAll<HTMLDetailsElement>("details[data-charter-mark]").forEach((d) => {
      d.open = !fold;
    });
  const [hideMarks, setHideMarks] = useState(false);
  const hasMarks = useMemo(
    () => articles.some((a) => splitCharterBody(a.body).some((p) => p.mark)),
    [articles],
  );
  const q = query.trim();
  // Статьи, появившиеся после поиска или правки, — тоже свёрнутыми.
  useEffect(() => {
    if (hideMarks) foldMarks(true);
  }, [hideMarks, q, articles]);
  const byChapter = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);
  const found = useMemo(
    () => articles.filter((a) => matches(q, a, byChapter.get(a.chapterId))),
    [articles, q, byChapter],
  );
  const shown = chapters.filter((c) => !q || found.some((a) => a.chapterId === c.id));

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Главы устава" className="hidden lg:block">
        <div className="sticky top-20 grid gap-0.5">
          <p className="eyebrow m-0 px-2 pb-1 text-[11px] text-muted-foreground">Содержание</p>
          {chapters.map((c) => (
            <a
              key={c.id}
              href={`#ch-${c.number}`}
              className="rounded-md px-2 py-1.5 text-sm text-muted-foreground no-underline hover:bg-accent hover:text-foreground"
            >
              <span className="font-mono text-xs text-primary">{c.number}.</span> {c.title}
            </a>
          ))}
        </div>
      </nav>

      <div ref={root} className="grid min-w-0 content-start gap-6">
        <Cheatsheets sheets={sheets} />

        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[240px] flex-1">
            <span className="sr-only">Поиск по уставу</span>
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Номер статьи, слово или глава"
              className={cn(field, "h-10 pl-9")}
            />
          </label>
          {hasMarks ? (
            <Button
              variant="secondary"
              aria-pressed={hideMarks}
              onClick={() => {
                setHideMarks(!hideMarks);
                foldMarks(!hideMarks);
              }}
            >
              {hideMarks ? <UnfoldVerticalIcon /> : <FoldVerticalIcon />}
              {hideMarks ? "Развернуть примечания" : "Свернуть примечания"}
            </Button>
          ) : null}
          {canEdit ? (
            <Button variant={editing ? "default" : "secondary"} onClick={() => setEditing((e) => !e)}>
              <PencilIcon />
              {editing ? "Готово" : "Править устав"}
            </Button>
          ) : null}
        </div>
        {chapters.length > 1 ? (
          <details ref={contents} className="rounded-xl border bg-card lg:hidden">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
              Содержание: глав — {chapters.length}
            </summary>
            <nav aria-label="Содержание устава" className="grid px-2 pb-2">
              {chapters.map((c) => (
                <a
                  key={c.id}
                  href={`#ch-${c.number}`}
                  onClick={() => {
                    setQuery("");
                    if (contents.current) contents.current.open = false;
                  }}
                  className="rounded-md px-2 py-2.5 text-sm text-foreground no-underline hover:bg-accent"
                >
                  <span className="font-mono text-xs text-primary">{c.number}.</span> {c.title}
                </a>
              ))}
            </nav>
          </details>
        ) : null}
        {editing ? <LoadText /> : null}
        {q ? (
          <p className="m-0 text-sm text-muted-foreground" role="status">
            {found.length ? `Найдено статей: ${found.length}` : "Ничего не найдено."}
          </p>
        ) : null}

        {chapters.length === 0 && !editing ? (
          <div className="grid place-items-center gap-2 rounded-xl border border-dashed p-10 text-center">
            <p className="m-0 font-display text-lg font-semibold">Устав пока не загружен</p>
            <p className="m-0 text-sm text-muted-foreground">Текст устава появится здесь.</p>
          </div>
        ) : null}

        {shown.map((c) => (
          <Chapter
            key={c.id}
            chapter={c}
            articles={found.filter((a) => a.chapterId === c.id)}
            sheets={sheets}
            editing={editing}
          />
        ))}

        {editing ? <NewChapter next={(chapters.at(-1)?.number ?? 0) + 1} /> : null}
      </div>
      <ToTop />
    </div>
  );
}

function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<CharterResult>, onOk?: (r: CharterResult & { ok: true }) => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) onOk?.(r);
      else setError(r.message);
    });
  return { pending, error, run };
}

function Chapter({
  chapter,
  articles,
  sheets,
  editing,
}: {
  chapter: ChapterView;
  articles: ArticleView[];
  sheets: SheetView[] | null;
  editing: boolean;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(chapter.title);
  const [adding, setAdding] = useState(false);
  const { pending, error, run } = useAction();
  const lastPart = articles.reduce((m, a) => Math.max(m, Number(a.number.split(".")[1] ?? 0)), 0);

  return (
    <section id={`ch-${chapter.number}`} className="grid scroll-mt-20 gap-3">
      {renaming ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => saveChapter(chapter.id, { number: chapter.number, title }),
              () => setRenaming(false),
            );
          }}
        >
          <span className="font-display text-xl font-semibold">Глава {chapter.number}.</span>
          <input
            value={title}
            maxLength={CHARTER_LIMITS.chapterTitle}
            onChange={(e) => setTitle(e.target.value)}
            className={cn(field, "h-10 max-w-md flex-1")}
            aria-label="Название главы"
          />
          <Button type="submit" size="sm" disabled={pending}>
            Сохранить
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(false)}>
            Отмена
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
            <span className="text-primary">Глава {chapter.number}.</span> {chapter.title}
          </h2>
          {editing ? (
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
                Переименовать
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={async () => {
                  if (
                    await confirmAction(
                      `Удалить главу ${chapter.number} со всеми статьями (${articles.length})? В чужих шпаргалках они останутся с пометкой «убрана».`,
                      { action: "Удалить", danger: true },
                    )
                  )
                    run(() => deleteChapter(chapter.id));
                }}
              >
                <Trash2Icon />
                Удалить главу
              </Button>
            </span>
          ) : null}
        </div>
      )}
      <ErrorLine message={error} />

      <div className="grid gap-3">
        {articles.map((a) => (
          <Article key={a.id} article={a} chapterNumber={chapter.number} sheets={sheets} editing={editing} />
        ))}
      </div>

      {editing ? (
        adding ? (
          <ArticleForm
            chapterId={chapter.id}
            initial={{
              id: null,
              number: `${chapter.number}.${lastPart + 1}`,
              title: "",
              body: "",
              version: 0,
            }}
            onDone={() => setAdding(false)}
          />
        ) : (
          <Button
            variant="secondary"
            size="sm"
            className="justify-self-start"
            onClick={() => setAdding(true)}
          >
            <PlusIcon />
            Статья в главу {chapter.number}
          </Button>
        )
      ) : null}
    </section>
  );
}

function Article({
  article,
  chapterNumber,
  sheets,
  editing,
}: {
  article: ArticleView;
  chapterNumber: number;
  sheets: SheetView[] | null;
  editing: boolean;
}) {
  const [edit, setEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const { pending, error, run } = useAction();

  if (edit)
    return (
      <ArticleForm
        chapterId={article.chapterId}
        initial={article}
        chapterNumber={chapterNumber}
        onDone={() => setEdit(false)}
      />
    );

  const copy = async () => {
    await navigator.clipboard.writeText(`${location.origin}/ems/charter#${articleAnchor(article.number)}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <article
      id={articleAnchor(article.number)}
      className="grid scroll-mt-20 gap-2 rounded-xl border bg-card p-5 target:border-primary/60"
    >
      {/* Телефон: номер и кнопки строкой над текстом; шире — номер, текст, кнопки в один ряд. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-baseline">
        <span className="font-mono text-sm font-semibold text-primary">{article.number}</span>
        <span
          className={cn(
            "-mr-2 flex text-muted-foreground sm:order-last sm:-mt-1 sm:self-start",
            editing && "sm:w-16 sm:flex-wrap",
          )}
        >
          {sheets ? <AddToSheet sheets={sheets} articleId={article.id} number={article.number} /> : null}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={copy}
            title={copied ? "Скопировано" : "Скопировать ссылку"}
            aria-label={`Скопировать ссылку на статью ${article.number}`}
          >
            {copied ? <CheckIcon className="text-primary" /> : <LinkIcon />}
          </Button>
          {editing ? (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setEdit(true)}
                title="Изменить"
                aria-label={`Изменить статью ${article.number}`}
              >
                <PencilIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={pending}
                title="Удалить"
                aria-label={`Удалить статью ${article.number}`}
                onClick={async () => {
                  if (
                    await confirmAction(`Удалить статью ${article.number}?`, {
                      action: "Удалить",
                      danger: true,
                    })
                  )
                    run(() => deleteArticle(article.id));
                }}
              >
                <Trash2Icon />
              </Button>
            </>
          ) : null}
        </span>
        <div className="col-span-2 grid min-w-0 gap-2 sm:col-span-1">
          {article.title ? <h3 className="m-0 text-[15px] font-semibold">{article.title}</h3> : null}
          <CharterBody text={article.body} />
        </div>
      </div>
      <span role="status" className="sr-only">
        {copied ? "Ссылка скопирована" : ""}
      </span>
      <ErrorLine message={error} />
    </article>
  );
}

/** Звёздочка «В шпаргалку»: в существующую или в новую. */
function AddToSheet({
  sheets,
  articleId,
  number,
}: {
  sheets: SheetView[];
  articleId: number;
  number: string;
}) {
  const { pending, error, run } = useAction();
  const inSheets = sheets.filter((s) => s.items.some((i) => i.articleId === articleId));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={pending}
            title="В шпаргалку"
            aria-label={`Добавить статью ${number} в шпаргалку`}
          >
            <StarIcon className={cn(inSheets.length && "fill-primary text-primary")} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {sheets.length ? <DropdownMenuLabel>Добавить в</DropdownMenuLabel> : null}
          {sheets.map((s) => {
            const has = inSheets.includes(s);
            return (
              <DropdownMenuItem
                key={s.id}
                disabled={has}
                onSelect={() => run(() => addToSheet(s.id, articleId))}
              >
                {has ? <CheckIcon /> : <StarIcon />}
                {s.title}
              </DropdownMenuItem>
            );
          })}
          {sheets.length ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            onSelect={() => {
              const title = window.prompt("Название новой шпаргалки", "Моя шпаргалка");
              if (title)
                run(
                  () => createSheet(title),
                  (r) => r.id && run(() => addToSheet(r.id!, articleId)),
                );
            }}
          >
            <PlusIcon />
            Новая шпаргалка
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? <ErrorLine message={error} /> : null}
    </>
  );
}

function ArticleForm({
  chapterId,
  initial,
  chapterNumber,
  onDone,
}: {
  chapterId: number;
  initial: { id: number | null; number: string; title: string; body: string; version: number };
  chapterNumber?: number;
  onDone: () => void;
}) {
  const [number, setNumber] = useState(initial.number);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const area = useRef<HTMLTextAreaElement>(null);
  const { pending, error, run } = useAction();
  /** Пометка в конец текста; курсор — сразу после неё. */
  const addMark = (title: string) => {
    setBody((b) => `${b.trimEnd()}${b.trim() ? "\n\n" : ""}${title}: `);
    requestAnimationFrame(() => {
      const el = area.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  };
  return (
    <form
      className="grid gap-3 rounded-xl border border-primary/40 bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveArticle({ id: initial.id, chapterId, number, title, body, version: initial.version }),
          onDone,
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Номер</span>
          <input
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            maxLength={CHARTER_LIMITS.number}
            className={cn(field, "h-10 font-mono")}
            placeholder={chapterNumber ? `${chapterNumber}.1` : undefined}
          />
        </label>
        {initial.title ? (
          <label className="grid content-start gap-1.5">
            <span className="text-sm font-medium">Заголовок</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={CHARTER_LIMITS.articleTitle}
              className={cn(field, "h-10")}
              placeholder="Необязательно"
            />
          </label>
        ) : null}
      </div>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Текст</span>
        <textarea
          value={body}
          ref={area}
          onChange={(e) => setBody(e.target.value)}
          rows={8}
          maxLength={CHARTER_LIMITS.articleBody}
          className={cn(field, "py-2 leading-relaxed")}
        />
        <span className="text-xs text-muted-foreground">
          Разметка как в Discord: текст можно скопировать оттуда («Копировать текст»). Абзацы — пустой
          строкой. Цветной блок — строка «Примечание: …», «Пояснение: …» или «Исключение: …», до пустой
          строки.
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        {CHARTER_MARKS.map((m) => (
          <Button
            key={m}
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => addMark(CHARTER_MARK_TITLE[m])}
          >
            <PlusIcon />
            {CHARTER_MARK_TITLE[m]}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Сохраняем" : "Сохранить статью"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Отмена
        </Button>
        <ErrorLine message={error} />
      </div>
    </form>
  );
}

/** Загрузить устав целиком: вставить текст (можно с форума), посмотреть, что изменится, применить. */
function LoadText() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<(CharterPreview & { ok: true }) | null>(null);
  const [checking, startCheck] = useTransition();
  const [checkError, setCheckError] = useState<string | null>(null);
  const { pending, error, run } = useAction();
  const reset = () => {
    setOpen(false);
    setText("");
    setPreview(null);
    setCheckError(null);
  };
  if (!open)
    return (
      <Button variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>
        <UploadIcon />
        Загрузить текстом
      </Button>
    );
  const rows: [string, string[]][] = preview
    ? [
        ["Новые статьи", preview.diff.added],
        ["Изменятся", preview.diff.changed],
        ["Будут убраны", preview.diff.removed],
      ]
    : [];
  return (
    <div className="grid gap-3 rounded-xl border border-primary/40 bg-card p-5">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Текст устава целиком</span>
        <textarea
          value={text}
          rows={10}
          disabled={pending || checking}
          onChange={(e) => {
            setText(e.target.value);
            setPreview(null);
          }}
          className={cn(field, "py-2 font-mono text-xs")}
        />
        <span className="text-sm text-muted-foreground">
          Можно вставить с форума или из Discord, с разметкой. Заменит весь устав: статей, которых нет в
          тексте, не станет.
        </span>
      </label>
      {preview ? (
        <div className="grid gap-2 text-sm" role="status">
          <p className="m-0">
            Глав: {preview.chapters}. Без изменений статей: {preview.diff.same}.
          </p>
          {rows.map(([title, numbers]) =>
            numbers.length ? (
              <p key={title} className="m-0">
                <span className="font-medium">
                  {title} ({numbers.length}):
                </span>{" "}
                <span className="text-muted-foreground">{numbers.join(", ")}</span>
              </p>
            ) : null,
          )}
          {preview.skipped.length ? (
            <p className="m-0">
              <span className="font-medium">Не войдёт в устав:</span>{" "}
              <span className="text-muted-foreground">{preview.skipped.join(" · ")}</span>
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {preview ? (
          <Button disabled={pending} onClick={() => run(() => loadCharter(text), reset)}>
            {pending ? "Загружаем" : "Заменить устав"}
          </Button>
        ) : (
          <Button
            disabled={checking || !text.trim()}
            onClick={() =>
              startCheck(async () => {
                setCheckError(null);
                const r = await previewCharter(text);
                if (r.ok) setPreview(r);
                else setCheckError(r.message);
              })
            }
          >
            {checking ? "Проверяем" : "Проверить"}
          </Button>
        )}
        <Button variant="ghost" disabled={pending} onClick={reset}>
          Отмена
        </Button>
        <ErrorLine message={error ?? checkError} />
      </div>
    </div>
  );
}

function NewChapter({ next }: { next: number }) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState(String(next));
  const [title, setTitle] = useState("");
  const { pending, error, run } = useAction();
  if (!open)
    return (
      <Button variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>
        <PlusIcon />
        Новая глава
      </Button>
    );
  return (
    <form
      className="grid gap-3 rounded-xl border border-primary/40 bg-card p-5 sm:grid-cols-[120px_minmax(0,1fr)_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveChapter(null, { number, title }),
          () => {
            setOpen(false);
            setTitle("");
            setNumber(String(Number(number) + 1));
          },
        );
      }}
    >
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Номер главы</span>
        <input
          value={number}
          inputMode="numeric"
          onChange={(e) => setNumber(e.target.value)}
          className={cn(field, "h-10 font-mono")}
        />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input
          value={title}
          maxLength={CHARTER_LIMITS.chapterTitle}
          onChange={(e) => setTitle(e.target.value)}
          className={cn(field, "h-10")}
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          Добавить
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Отмена
        </Button>
      </div>
      <div className="sm:col-span-3">
        <ErrorLine message={error} />
      </div>
    </form>
  );
}
