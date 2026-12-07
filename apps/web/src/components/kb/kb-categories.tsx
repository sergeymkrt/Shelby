"use client";

import { KB_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { PlusIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control } from "@/components/work/fields";

interface Row {
  key: number;
  title: string;
  was: string | null;
}

/** Категории раздела базы знаний: добавить, переименовать, убрать. Статьи убранной остаются без категории. */
export function KbCategories({
  list,
  save,
}: {
  list: string[];
  save: (raw: unknown) => Promise<{ ok: boolean; message: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => list.map((t, key) => ({ key, title: t, was: t })));
  const [next, setNext] = useState(list.length);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open)
    return (
      <div>
        <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
          {list.length ? "Изменить категории" : "Создать категории"}
        </Button>
      </div>
    );

  const submit = () =>
    start(async () => {
      const r = await save(
        rows.filter((x) => x.was || x.title.trim()).map(({ title, was }) => ({ title, was })),
      );
      if (!r.ok) return setError(r.message);
      setOpen(false);
      router.refresh();
    });

  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5" aria-label="Категории раздела">
      <p className="m-0 text-sm text-muted-foreground">
        Категория появится в каталоге, когда в ней будет статья. Если убрать категорию, её статьи останутся
        без категории.
      </p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2">
          <input
            value={r.title}
            maxLength={KB_LIMITS.category}
            aria-label="Название категории"
            placeholder="Название категории"
            onChange={(e) =>
              setRows((x) => x.map((y) => (y.key === r.key ? { ...y, title: e.target.value } : y)))
            }
            className={control}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Убрать категорию ${r.title}`}
            onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={rows.length >= KB_LIMITS.categories}
          onClick={() => {
            setRows((x) => [...x, { key: next, title: "", was: null }]);
            setNext(next + 1);
          }}
        >
          <PlusIcon />
          Добавить
        </Button>
        <Button type="button" size="sm" disabled={pending} onClick={submit}>
          Сохранить
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setRows(list.map((t, key) => ({ key, title: t, was: t })));
            setNext(list.length);
            setError(null);
            setOpen(false);
          }}
        >
          Отмена
        </Button>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
