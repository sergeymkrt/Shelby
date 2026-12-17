"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FamilyChannelOption } from "@/components/family/settings-form";
import {
  type CategoryInput,
  type ContractActionResult,
  deleteCategory,
  deleteOption,
  type OptionInput,
  saveCategory,
  saveOption,
} from "@/lib/contract-actions";
import type { CatalogCategory } from "@/lib/contracts-admin";

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

type Opt = CatalogCategory["options"][number];

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`grid gap-1 text-sm ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

function CategoryForm({
  initial,
  channels,
  pending,
  onSave,
  submit,
}: {
  initial: CategoryInput;
  channels: FamilyChannelOption[];
  pending: boolean;
  onSave: (v: CategoryInput) => void;
  submit: string;
}) {
  const [v, setV] = useState(initial);
  return (
    <form
      className="grid gap-2 sm:grid-cols-4 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <Field label="Название" wide>
        <input
          className={control}
          value={v.name}
          maxLength={80}
          required
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
      </Field>
      <Field label="Эмодзи">
        <input
          className={control}
          value={v.emoji}
          maxLength={64}
          onChange={(e) => setV({ ...v, emoji: e.target.value })}
        />
      </Field>
      <Field label="Позиция">
        <input
          className={control}
          type="number"
          value={v.position}
          onChange={(e) => setV({ ...v, position: Number(e.target.value) })}
        />
      </Field>
      <Field label="Свой канал отчётов" wide>
        <select
          className={control}
          value={v.reportChannelId}
          onChange={(e) => setV({ ...v, reportChannelId: e.target.value })}
        >
          <option value="">Общий из настроек</option>
          {channels
            .filter((c) => c.type === 0 || c.type === 5)
            .map((c) => (
              <option key={c.channelId} value={c.channelId}>
                #{c.name}
              </option>
            ))}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={v.active}
          onChange={(e) => setV({ ...v, active: e.target.checked })}
        />
        Показывать в панели подачи
      </label>
      <Button type="submit" disabled={pending || !v.name.trim()}>
        {submit}
      </Button>
    </form>
  );
}

const optionInput = (o: Opt | null): OptionInput => ({
  name: o?.name ?? "",
  price: o?.price ?? 0,
  pricing: o?.pricing ?? "FIXED",
  unit: o?.unit ?? "",
  allowFractional: o?.allowFractional ?? false,
  altUnitLabel: o?.altUnitLabel ?? "",
  altUnitFactor: o?.altUnitFactor?.toString() ?? "",
  minQuantity: o?.minQuantity?.toString() ?? "",
  maxQuantity: o?.maxQuantity?.toString() ?? "",
  emoji: o?.emoji ?? "",
  position: o?.position ?? 0,
  active: o?.active ?? true,
});

function OptionForm({
  initial,
  pending,
  onSave,
  submit,
}: {
  initial: OptionInput;
  pending: boolean;
  onSave: (v: OptionInput) => void;
  submit: string;
}) {
  const [v, setV] = useState(initial);
  const perUnit = v.pricing === "PER_UNIT";
  return (
    <form
      className="grid gap-2 rounded-lg border bg-background p-3 sm:grid-cols-4 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <Field label="Название" wide>
        <input
          className={control}
          value={v.name}
          maxLength={80}
          required
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
      </Field>
      <Field label="Цена">
        <input
          className={control}
          type="number"
          min={0}
          value={v.price}
          onChange={(e) => setV({ ...v, price: Number(e.target.value) })}
        />
      </Field>
      <Field label="За что">
        <select
          className={control}
          value={v.pricing}
          onChange={(e) => setV({ ...v, pricing: e.target.value as OptionInput["pricing"] })}
        >
          <option value="FIXED">За опцию</option>
          <option value="PER_UNIT">За единицу</option>
        </select>
      </Field>
      {perUnit ? (
        <>
          <Field label="Единица">
            <input
              className={control}
              value={v.unit}
              maxLength={20}
              placeholder="шт"
              onChange={(e) => setV({ ...v, unit: e.target.value })}
            />
          </Field>
          <Field label="Минимум">
            <input
              className={control}
              inputMode="decimal"
              value={v.minQuantity}
              onChange={(e) => setV({ ...v, minQuantity: e.target.value })}
            />
          </Field>
          <Field label="Максимум">
            <input
              className={control}
              inputMode="decimal"
              value={v.maxQuantity}
              onChange={(e) => setV({ ...v, maxQuantity: e.target.value })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.allowFractional}
              onChange={(e) => setV({ ...v, allowFractional: e.target.checked })}
            />
            Дробное количество
          </label>
          <Field label="Вторая единица">
            <input
              className={control}
              value={v.altUnitLabel}
              maxLength={20}
              placeholder="например, пачка"
              onChange={(e) => setV({ ...v, altUnitLabel: e.target.value })}
            />
          </Field>
          <Field label="Единиц в ней">
            <input
              className={control}
              inputMode="decimal"
              value={v.altUnitFactor}
              onChange={(e) => setV({ ...v, altUnitFactor: e.target.value })}
            />
          </Field>
        </>
      ) : null}
      <Field label="Эмодзи">
        <input
          className={control}
          value={v.emoji}
          maxLength={64}
          onChange={(e) => setV({ ...v, emoji: e.target.value })}
        />
      </Field>
      <Field label="Позиция">
        <input
          className={control}
          type="number"
          value={v.position}
          onChange={(e) => setV({ ...v, position: Number(e.target.value) })}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={v.active}
          onChange={(e) => setV({ ...v, active: e.target.checked })}
        />
        Показывать в панели
      </label>
      <Button type="submit" disabled={pending || !v.name.trim()}>
        {submit}
      </Button>
    </form>
  );
}

/** Каталог контрактов: категории и опции. Те же проверки, что у бота; панели подачи бот пересоберёт сам. */
export function ContractCatalog({
  categories,
  channels,
}: {
  categories: CatalogCategory[];
  channels: FamilyChannelOption[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ at: string; ok: boolean; message: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const channelName = new Map(channels.map((c) => [c.channelId, c.name]));

  const act = (at: string, work: () => Promise<ContractActionResult>, after?: () => void) =>
    start(async () => {
      const res = await work();
      setResult({ at, ...res });
      if (res.ok) {
        setEditing(null);
        setConfirm(null);
        after?.();
        router.refresh();
      }
    });

  const note = (at: string) =>
    result?.at === at ? (
      <p
        role={result.ok ? "status" : "alert"}
        className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}
      >
        {result.message}
      </p>
    ) : null;

  return (
    <div className="grid gap-4">
      {categories.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">Категорий пока нет: добавьте первую ниже.</p>
      ) : null}
      {categories.map((c) => (
        <section
          key={c.id}
          className="grid gap-3 rounded-xl border bg-card p-4"
          aria-label={`Категория ${c.name}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid gap-0.5">
              <h3 className="m-0 font-display text-base font-semibold">
                {c.emoji ? `${c.emoji} ` : ""}
                {c.name}
                {!c.active ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">скрыта из панели</span>
                ) : null}
              </h3>
              <span className="text-xs text-muted-foreground">
                Позиция {c.position} · отчёты в{" "}
                {c.reportChannelId
                  ? `#${channelName.get(c.reportChannelId) ?? c.reportChannelId}`
                  : "общий канал"}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditing(editing === `c${c.id}` ? null : `c${c.id}`)}
              >
                {editing === `c${c.id}` ? "Отмена" : "Изменить"}
              </Button>
              {confirm === `c${c.id}` ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => act(`c${c.id}`, () => deleteCategory(c.id))}
                  >
                    Удалить «{c.name}» с опциями?
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                    Отмена
                  </Button>
                </>
              ) : (
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(`c${c.id}`)}>
                  Удалить
                </Button>
              )}
            </div>
          </div>
          {editing === `c${c.id}` ? (
            <CategoryForm
              initial={{
                name: c.name,
                emoji: c.emoji ?? "",
                position: c.position,
                active: c.active,
                reportChannelId: c.reportChannelId ?? "",
              }}
              channels={channels}
              pending={pending}
              submit="Сохранить"
              onSave={(v) => act(`c${c.id}`, () => saveCategory(c.id, v))}
            />
          ) : null}
          {note(`c${c.id}`)}

          <ul className="m-0 grid list-none gap-2 p-0">
            {c.options.map((o) => (
              <li key={o.id} className="grid gap-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {o.emoji ? `${o.emoji} ` : ""}
                    <span className="font-medium">{o.name}</span> — {o.priceText}
                    {!o.active ? <span className="ml-2 text-xs text-muted-foreground">скрыта</span> : null}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(editing === `o${o.id}` ? null : `o${o.id}`)}
                    >
                      {editing === `o${o.id}` ? "Отмена" : "Изменить"}
                    </Button>
                    {confirm === `o${o.id}` ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={pending}
                          onClick={() => act(`o${o.id}`, () => deleteOption(o.id))}
                        >
                          Удалить «{o.name}»?
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                          Отмена
                        </Button>
                      </>
                    ) : (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(`o${o.id}`)}>
                        Удалить
                      </Button>
                    )}
                  </div>
                </div>
                {editing === `o${o.id}` ? (
                  <OptionForm
                    initial={optionInput(o)}
                    pending={pending}
                    submit="Сохранить"
                    onSave={(v) => act(`o${o.id}`, () => saveOption(c.id, o.id, v))}
                  />
                ) : null}
                {note(`o${o.id}`)}
              </li>
            ))}
          </ul>
          {editing === `n${c.id}` ? (
            <OptionForm
              initial={optionInput(null)}
              pending={pending}
              submit="Добавить опцию"
              onSave={(v) => act(`n${c.id}`, () => saveOption(c.id, null, v))}
            />
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="justify-self-start"
              onClick={() => setEditing(`n${c.id}`)}
            >
              Добавить опцию
            </Button>
          )}
          {note(`n${c.id}`)}
        </section>
      ))}

      <section className="grid gap-3 rounded-xl border border-dashed p-4" aria-labelledby="new-category">
        <h3 id="new-category" className="m-0 font-display text-base font-semibold">
          Новая категория
        </h3>
        <CategoryForm
          key={categories.length}
          initial={{ name: "", emoji: "", position: categories.length, active: true, reportChannelId: "" }}
          channels={channels}
          pending={pending}
          submit="Добавить"
          onSave={(v) => act("new", () => saveCategory(null, v))}
        />
        {note("new")}
      </section>
    </div>
  );
}
