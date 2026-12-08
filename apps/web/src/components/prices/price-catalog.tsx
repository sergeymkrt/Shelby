"use client";

import { formatPrice, PRICE_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { mediaUrl } from "@/components/content/editable";
import { dropOver, useFileDrop } from "@/lib/use-file-drop";
import {
  orderCategories,
  orderItems,
  type PriceResult,
  removeCategory,
  removeItem,
  saveCategory,
  saveItem,
} from "@/lib/price-actions";
import { RichText } from "@/components/content/rich-text";

export interface PriceCategoryView {
  id: number;
  title: string;
}

export interface PriceItemView {
  id: number;
  categoryId: number;
  title: string;
  description: string;
  price: number;
  featured: boolean;
  imageKey: string | null;
}

const field =
  "w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground placeholder:text-muted-foreground";

const swap = (ids: number[], i: number, d: -1 | 1) => {
  const j = i + d;
  if (j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
};

function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<PriceResult>, onOk?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) onOk?.();
      else setError(r.message);
    });
  return { pending, error, run };
}

function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <span role="alert" className="text-sm text-ems-foreground">
      {message}
    </span>
  ) : null;
}

/**
 * Б4 «Прейскурант»: категории и карточки услуг, поиск. Один источник данных и для страницы, и для окна
 * «Показать все цены» на Б1. canEdit — CD/DCD и техадминистратор: правка прямо здесь.
 */
export function PriceCatalog({
  categories,
  items,
  canEdit = false,
}: {
  categories: PriceCategoryView[];
  items: PriceItemView[];
  canEdit?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const q = query.trim().toLowerCase();
  const found = q
    ? items.filter((i) => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))
    : items;
  const shown = categories.filter((c) => editing || found.some((i) => i.categoryId === c.id));
  const catIds = categories.map((c) => c.id);
  const featured = items.filter((i) => i.featured).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        {items.length > 6 ? (
          <label className="relative min-w-[220px] flex-1">
            <span className="sr-only">Поиск услуги</span>
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск услуги"
              className={cn(field, "h-10 pl-9")}
            />
          </label>
        ) : null}
        {canEdit ? (
          <Button
            className="ml-auto"
            variant={editing ? "default" : "secondary"}
            onClick={() => setEditing((e) => !e)}
          >
            <PencilIcon />
            {editing ? "Готово" : "Править прейскурант"}
          </Button>
        ) : null}
      </div>
      {editing ? (
        <p className="m-0 text-sm text-muted-foreground">
          Главные цены (☆) выводятся на странице «Информация EMS»: отмечено {featured} из{" "}
          {PRICE_LIMITS.featured}.
        </p>
      ) : null}

      {!items.length && !editing ? (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed p-10 text-center">
          <p className="m-0 font-display text-lg font-semibold">Цен пока нет</p>
          <p className="m-0 text-sm text-muted-foreground">Прейскурант заполнит руководство EMS.</p>
        </div>
      ) : null}
      {q && !found.length ? <p className="m-0 text-sm text-muted-foreground">Ничего не найдено.</p> : null}

      {shown.map((c, ci) => (
        <Category
          key={c.id}
          category={c}
          categories={categories}
          items={found.filter((i) => i.categoryId === c.id)}
          editing={editing}
          onMove={(d) => orderCategories(swap(catIds, ci, d))}
          first={ci === 0}
          last={ci === shown.length - 1}
        />
      ))}

      {editing ? <NewCategory /> : null}
    </div>
  );
}

function Category({
  category,
  categories,
  items,
  editing,
  onMove,
  first,
  last,
}: {
  category: PriceCategoryView;
  categories: PriceCategoryView[];
  items: PriceItemView[];
  editing: boolean;
  onMove: (d: -1 | 1) => Promise<PriceResult>;
  first: boolean;
  last: boolean;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(category.title);
  const [adding, setAdding] = useState(false);
  const { pending, error, run } = useAction();
  const ids = items.map((i) => i.id);

  return (
    <section className="grid gap-3" aria-label={category.title}>
      {renaming ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => saveCategory(category.id, title),
              () => setRenaming(false),
            );
          }}
        >
          <input
            value={title}
            maxLength={PRICE_LIMITS.categoryTitle}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Название категории"
            className={cn(field, "h-10 max-w-sm flex-1")}
          />
          <Button type="submit" size="sm" disabled={pending}>
            Сохранить
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(false)}>
            Отмена
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          <h2 className="m-0 mr-2 font-display text-lg font-semibold tracking-[-0.015em]">
            {category.title}
          </h2>
          {editing ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
                Переименовать
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Категорию выше"
                disabled={first || pending}
                onClick={() => run(() => onMove(-1))}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Категорию ниже"
                disabled={last || pending}
                onClick={() => run(() => onMove(1))}
              >
                <ArrowDownIcon />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={async () => {
                  if (
                    await confirmAction(`Удалить категорию «${category.title}»?`, {
                      action: "Удалить",
                      danger: true,
                    })
                  )
                    run(() => removeCategory(category.id));
                }}
              >
                <Trash2Icon />
                Удалить
              </Button>
            </>
          ) : null}
        </div>
      )}
      <ErrorLine message={error} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item, i) => (
          <Item
            key={item.id}
            item={item}
            categories={categories}
            editing={editing}
            first={i === 0}
            last={i === items.length - 1}
            onMove={(d) => orderItems(category.id, swap(ids, i, d))}
          />
        ))}
        {editing ? (
          adding ? (
            <ItemForm
              categories={categories}
              initial={{
                id: null,
                categoryId: category.id,
                title: "",
                description: "",
                price: 0,
                featured: false,
                imageKey: null,
              }}
              onDone={() => setAdding(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="grid min-h-32 cursor-pointer place-items-center gap-1 rounded-xl border border-dashed bg-transparent text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <span className="flex items-center gap-2">
                <PlusIcon className="size-4" />
                Добавить услугу
              </span>
            </button>
          )
        ) : null}
      </div>
    </section>
  );
}

function Item({
  item,
  categories,
  editing,
  first,
  last,
  onMove,
}: {
  item: PriceItemView;
  categories: PriceCategoryView[];
  editing: boolean;
  first: boolean;
  last: boolean;
  onMove: (d: -1 | 1) => Promise<PriceResult>;
}) {
  const [edit, setEdit] = useState(false);
  const { pending, error, run } = useAction();
  if (edit) return <ItemForm categories={categories} initial={item} onDone={() => setEdit(false)} />;
  return (
    <article className="grid content-start overflow-hidden rounded-xl border bg-card">
      {item.imageKey ? (
        // Картинка отдаётся через /media/… с перенаправлением на бакет: next/image тут не помогает.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaUrl(item.imageKey)} alt="" className="aspect-[16/9] w-full object-cover" />
      ) : null}
      <div className="grid gap-1.5 p-4">
        <div className="flex items-start gap-3">
          <h3 className="m-0 flex-1 text-[15px] font-semibold">
            {item.title}
            {editing && item.featured ? (
              <StarIcon
                aria-label="Главная цена"
                className="ml-1.5 inline size-3.5 fill-primary text-primary"
              />
            ) : null}
          </h3>
          <span className="font-mono text-[15px] font-semibold whitespace-nowrap text-primary">
            {formatPrice(item.price)}
          </span>
        </div>
        {item.description ? (
          <RichText text={item.description} className="text-sm text-muted-foreground" />
        ) : null}
        {editing ? (
          <div className="mt-1 flex flex-wrap gap-0.5">
            <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>
              <PencilIcon />
              Изменить
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Выше"
              disabled={first || pending}
              onClick={() => run(() => onMove(-1))}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Ниже"
              disabled={last || pending}
              onClick={() => run(() => onMove(1))}
            >
              <ArrowDownIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Удалить «${item.title}»`}
              disabled={pending}
              onClick={async () => {
                if (
                  await confirmAction(`Удалить «${item.title}» из прейскуранта?`, {
                    action: "Удалить",
                    danger: true,
                  })
                )
                  run(() => removeItem(item.id));
              }}
            >
              <Trash2Icon />
            </Button>
          </div>
        ) : null}
        <ErrorLine message={error} />
      </div>
    </article>
  );
}

function ItemForm({
  categories,
  initial,
  onDone,
}: {
  categories: PriceCategoryView[];
  initial: PriceItemView | (Omit<PriceItemView, "id"> & { id: null });
  onDone: () => void;
}) {
  const [v, setV] = useState({ ...initial, price: initial.id === null ? "" : String(initial.price) });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { pending, error, run } = useAction();
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));

  const upload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/media", { method: "POST", body });
      const data = (await res.json()) as { key?: string; message?: string };
      if (!res.ok || !data.key) setUploadError(data.message ?? "Не удалось загрузить.");
      else set({ imageKey: data.key });
    } catch {
      setUploadError("Не удалось загрузить: нет связи с сайтом.");
    } finally {
      setUploading(false);
    }
  };

  const { zone, over } = useFileDrop((files) => files[0] && void upload(files[0]), uploading);

  return (
    <form
      {...zone}
      className="grid content-start gap-3 rounded-xl border border-primary/40 bg-card p-4 sm:col-span-2 xl:col-span-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveItem(initial.id, v), onDone);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_200px]">
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Услуга</span>
          <input
            value={v.title}
            maxLength={PRICE_LIMITS.title}
            onChange={(e) => set({ title: e.target.value })}
            className={cn(field, "h-10")}
          />
        </label>
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Цена, $</span>
          <input
            value={v.price}
            inputMode="numeric"
            onChange={(e) => set({ price: e.target.value })}
            className={cn(field, "h-10 font-mono")}
          />
        </label>
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Категория</span>
          <select
            value={v.categoryId}
            onChange={(e) => set({ categoryId: Number(e.target.value) })}
            className={cn(field, "h-10")}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Описание</span>
        <textarea
          value={v.description}
          rows={3}
          maxLength={PRICE_LIMITS.description}
          onChange={(e) => set({ description: e.target.value })}
          className={cn(field, "py-2")}
          placeholder="Необязательно"
        />
      </label>
      <div className={cn("flex flex-wrap items-center gap-3", over && dropOver)}>
        {v.imageKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl(v.imageKey)} alt="" className="h-16 w-28 rounded-md object-cover" />
        ) : (
          <span className="grid h-16 w-28 place-items-center rounded-md border border-dashed text-muted-foreground">
            <ImageIcon className="size-5" strokeWidth={1.5} />
          </span>
        )}
        <label className="inline-flex h-8 cursor-pointer items-center rounded-sm bg-secondary px-3 text-sm text-secondary-foreground hover:bg-ink-700">
          {uploading ? "Загружаем" : v.imageKey ? "Заменить картинку" : "Загрузить картинку"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
        </label>
        {v.imageKey ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => set({ imageKey: null })}>
            Убрать
          </Button>
        ) : null}
        <span className="text-xs text-muted-foreground">
          PNG, JPEG или WebP до 5 МБ, можно перетащить или вставить через Ctrl+V
        </span>
        <ErrorLine message={uploadError} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.featured} onChange={(e) => set({ featured: e.target.checked })} />
        Главная цена — показывать на странице «Информация EMS» (до {PRICE_LIMITS.featured})
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending || uploading}>
          {pending ? "Сохраняем" : "Сохранить"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Отмена
        </Button>
        <ErrorLine message={error} />
      </div>
    </form>
  );
}

function NewCategory() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const { pending, error, run } = useAction();
  if (!open)
    return (
      <Button variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>
        <PlusIcon />
        Новая категория
      </Button>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveCategory(null, title),
          () => {
            setOpen(false);
            setTitle("");
          },
        );
      }}
    >
      <input
        autoFocus
        value={title}
        maxLength={PRICE_LIMITS.categoryTitle}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Название категории"
        aria-label="Название категории"
        className={cn(field, "h-10 max-w-sm flex-1")}
      />
      <Button type="submit" disabled={pending}>
        Добавить
      </Button>
      <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
        Отмена
      </Button>
      <ErrorLine message={error} />
    </form>
  );
}
