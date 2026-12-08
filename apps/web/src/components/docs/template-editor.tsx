"use client";

import {
  A4,
  fitBox,
  TEMPLATE_FIELD_KINDS,
  TEMPLATE_FIELD_TITLE,
  TEMPLATE_FONT,
  TEMPLATE_LIMITS,
  type TemplateField,
  type TemplateFieldKind,
  type TemplateItem,
  type TemplateText,
  type TemplateTextStyle,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, ImageIcon, Trash2Icon, TypeIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { confirmAction, useUnsavedGuard } from "@/components/confirm";
import { requestDocUpload } from "@/lib/doc-actions";
import { removeDocTemplate, saveDocTemplate } from "@/lib/doc-template-actions";
import { putFile } from "@/lib/put-file";
import { dropOver, useFileDrop } from "@/lib/use-file-drop";
import { docField } from "./doc-upload";
import { loadImage, SERIF, sheetImageUrl } from "./template-canvas";

const newId = () => Math.random().toString(36).slice(2, 10) || "a";
const mm = (v: number) => `${(v / A4.w) * 100}cqw`;
const STYLE: TemplateTextStyle = {
  size: TEMPLATE_FONT.normal,
  align: "left",
  bold: false,
  serif: false,
  color: "#000000",
};
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Тянут рамку: где нажали, какой она была и что делают. */
interface Drag {
  id: string;
  x: number;
  y: number;
  start: TemplateItem;
  resize: boolean;
  /** Точек экрана в миллиметре. */
  scale: number;
}

/** Редактор шаблона (№92): лист А4, на него ставят картинки, надписи и поля, двигают и тянут мышью. */
export function TemplateEditor({
  id: initialId,
  version: initialVersion,
  title: initialTitle,
  items: initialItems,
  canFill,
}: {
  id: number | null;
  version: number;
  title: string;
  canFill: boolean;
  items: TemplateItem[];
}) {
  const router = useRouter();
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [id, setId] = useState(initialId);
  const [version, setVersion] = useState(initialVersion);
  const [title, setTitle] = useState(initialTitle);
  const [items, setItems] = useState(initialItems);
  const [selected, setSelected] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; message: string } | null>(null);
  useUnsavedGuard(dirty, "Уйти без сохранения? Изменения шаблона пропадут.");

  const current = items.find((i) => i.id === selected) ?? null;
  const change = (next: (list: TemplateItem[]) => TemplateItem[]) => {
    setItems(next);
    setDirty(true);
  };
  const patch = (itemId: string, p: Partial<Omit<TemplateText, "type"> & Omit<TemplateField, "type">>) =>
    change((list) => list.map((i) => (i.id === itemId ? (fitBox({ ...i, ...p }) as TemplateItem) : i)));
  const add = (item: TemplateItem) => {
    if (items.length >= TEMPLATE_LIMITS.items)
      return setMessage({ ok: false, message: `На листе — не больше ${TEMPLATE_LIMITS.items} элементов.` });
    change((list) => [...list, fitBox(item)]);
    setSelected(item.id);
  };
  const remove = (itemId: string) => {
    change((list) => list.filter((i) => i.id !== itemId));
    setSelected(null);
  };
  /** Слой выше (+1) или ниже (−1). */
  const layer = (itemId: string, by: 1 | -1) =>
    change((list) => {
      const from = list.findIndex((i) => i.id === itemId);
      const to = from + by;
      if (from < 0 || to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[from], next[to]] = [next[to]!, next[from]!];
      return next;
    });

  async function addImages(files: File[]) {
    setMessage(null);
    let offset = 0;
    for (const file of files) {
      if (!IMAGE_TYPES.includes(file.type)) {
        setMessage({ ok: false, message: "Картинка — PNG, JPEG или WebP." });
        continue;
      }
      setBusy("Загружаем картинку…");
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImage(url);
        const ticket = await requestDocUpload({ type: file.type, size: file.size });
        if (!ticket.ok) {
          setMessage(ticket);
          continue;
        }
        await putFile(ticket.url, file, ticket.contentType, () => {});
        // Маленькую — как есть (4 точки на мм), большую — в ширину или высоту листа.
        const k = Math.min(0.25, A4.w / img.naturalWidth, A4.h / img.naturalHeight);
        add({
          id: newId(),
          type: "image",
          key: ticket.key,
          x: 10 + offset,
          y: 10 + offset,
          w: img.naturalWidth * k,
          h: img.naturalHeight * k,
        });
        offset += 5;
      } catch {
        setMessage({ ok: false, message: "Картинку не удалось загрузить." });
      } finally {
        URL.revokeObjectURL(url);
        setBusy(null);
      }
    }
  }
  const { zone, over } = useFileDrop((files) => void addImages(files), busy !== null);

  const addField = (kind: TemplateFieldKind) =>
    add({
      id: newId(),
      type: "field",
      kind,
      label: TEMPLATE_FIELD_TITLE[kind],
      required: false,
      x: 20,
      // Новое поле — под предыдущим, а не поверх.
      y: 40 + (items.length % 20) * 10,
      w: kind === "image" ? 50 : kind === "date" ? 40 : kind === "long" ? 170 : 90,
      h: kind === "image" ? 50 : kind === "long" ? 60 : 7,
      ...STYLE,
    });

  function grab(e: React.PointerEvent<HTMLElement>, item: TemplateItem, resize: boolean) {
    if (e.button !== 0 || !sheet.current) return;
    e.stopPropagation();
    setSelected(item.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: item.id,
      x: e.clientX,
      y: e.clientY,
      start: item,
      resize,
      scale: sheet.current.clientWidth / A4.w,
    };
  }

  function move(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.scale;
    const dy = (e.clientY - d.y) / d.scale;
    if (!dx && !dy) return;
    const { start } = d;
    if (!d.resize) return patch(d.id, { x: start.x + dx, y: start.y + dy });
    const w = Math.min(A4.w - start.x, Math.max(3, start.w + dx));
    // Картинка шаблона сохраняет пропорции; с Shift — свободно.
    if (start.type === "image" && !e.shiftKey) {
      const k = Math.min(w / start.w, (A4.h - start.y) / start.h);
      return patch(d.id, { w: start.w * k, h: start.h * k });
    }
    patch(d.id, { w, h: Math.min(A4.h - start.y, Math.max(3, start.h + dy)) });
  }

  const drop = () => {
    drag.current = null;
  };

  function key(e: React.KeyboardEvent, item: TemplateItem) {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      return remove(item.id);
    }
    const step = e.shiftKey ? 5 : 0.5;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[
      e.key
    ];
    if (!d) return;
    e.preventDefault();
    patch(item.id, { x: item.x + d[0]!, y: item.y + d[1]! });
  }

  async function save() {
    setBusy("Сохраняем…");
    const r = await saveDocTemplate(id, version, { title, items }).catch(() => ({
      ok: false as const,
      message: "Не удалось сохранить: попробуйте ещё раз.",
    }));
    setBusy(null);
    setMessage(r);
    if (!r.ok) return;
    setDirty(false);
    setVersion(r.version);
    if (id === null) {
      setId(r.id);
      // Без перехода: редактор остаётся с выделением на месте.
      window.history.replaceState(null, "", `/ems/documents/templates/${r.id}`);
    }
  }

  async function destroy() {
    if (id === null) return;
    const ok = await confirmAction("Удалить шаблон? Готовые документы останутся.", {
      action: "Удалить",
      danger: true,
    });
    if (!ok) return;
    const r = await removeDocTemplate(id);
    if (!r.ok) return setMessage(r);
    setDirty(false);
    router.push("/ems/documents");
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div {...zone} className={cn("@container rounded-md", over && dropOver)}>
        <div
          ref={sheet}
          onPointerDown={() => setSelected(null)}
          className="relative aspect-[210/297] w-full overflow-hidden rounded-md border bg-[#fff] text-[#000]"
        >
          {items.map((i) => {
            const styled = i.type !== "image";
            const active = i.id === selected;
            return (
              <div
                key={i.id}
                role="button"
                tabIndex={0}
                aria-label={i.type === "image" ? "Картинка" : i.type === "text" ? i.text : i.label}
                aria-pressed={active}
                onPointerDown={(e) => grab(e, i, false)}
                onPointerMove={move}
                onPointerUp={drop}
                onPointerCancel={drop}
                onFocus={() => setSelected(i.id)}
                onKeyDown={(e) => key(e, i)}
                className={cn(
                  "absolute cursor-move touch-none overflow-hidden leading-[1.25] break-words whitespace-pre-wrap select-none",
                  i.type === "field" &&
                    "bg-[#e8a33d33] outline-1 -outline-offset-1 outline-[#c98a2b] outline-dashed",
                  active ? "z-10 outline-2 outline-[#2563eb]" : "hover:outline-1 hover:outline-[#60a5fa]",
                )}
                style={{
                  left: mm(i.x),
                  top: mm(i.y),
                  width: mm(i.w),
                  height: mm(i.h),
                  ...(styled
                    ? {
                        fontSize: mm(i.size),
                        textAlign: i.align,
                        fontWeight: i.bold ? 700 : 400,
                        fontFamily: i.serif ? SERIF : undefined,
                        color: i.color,
                      }
                    : {}),
                }}
              >
                {i.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- файл из бакета
                  <img
                    src={sheetImageUrl(i.key)}
                    alt=""
                    draggable={false}
                    className="size-full object-contain"
                  />
                ) : i.type === "text" ? (
                  i.text
                ) : (
                  i.label
                )}
                {active ? (
                  <span
                    aria-hidden
                    onPointerDown={(e) => grab(e, i, true)}
                    onPointerMove={move}
                    onPointerUp={drop}
                    onPointerCancel={drop}
                    className="absolute right-0 bottom-0 size-3 cursor-nwse-resize touch-none bg-[#2563eb]"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-20">
        <section className="grid gap-3 rounded-xl border bg-card p-4">
          <label className="grid gap-1.5 text-sm font-medium">
            Название шаблона
            <input
              value={title}
              maxLength={TEMPLATE_LIMITS.title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
              className={docField}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy !== null} onClick={() => void save()}>
              Сохранить
            </Button>
            {id !== null && canFill ? (
              <Button
                type="button"
                variant="secondary"
                disabled={dirty}
                title={dirty ? "Сначала сохраните" : undefined}
                onClick={() => router.push(`/ems/documents/templates/${id}/fill`)}
              >
                Заполнить
              </Button>
            ) : null}
            {id !== null ? (
              <Button
                type="button"
                variant="ghost"
                aria-label="Удалить шаблон"
                onClick={() => void destroy()}
              >
                <Trash2Icon />
              </Button>
            ) : null}
          </div>
          {busy || message ? (
            <p
              role="status"
              className={cn("m-0 text-sm", !busy && message && !message.ok && "text-destructive")}
            >
              {busy ?? message?.message}
            </p>
          ) : null}
        </section>

        <section className="grid gap-3 rounded-xl border bg-card p-4">
          <span className="text-sm font-medium">Поставить на лист</span>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="secondary">
              <label className="cursor-pointer">
                <ImageIcon />
                Картинка
                <input
                  type="file"
                  multiple
                  accept={IMAGE_TYPES.join(",")}
                  className="sr-only"
                  onChange={(e) => {
                    void addImages([...(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </label>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                add({ id: newId(), type: "text", text: "Надпись", x: 20, y: 20, w: 80, h: 7, ...STYLE })
              }
            >
              <TypeIcon />
              Надпись
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            Картинки можно перетащить на лист или вставить через Ctrl+V.
          </span>
          <span className="text-sm font-medium">Поле для заполнения</span>
          <div className="flex flex-wrap gap-2">
            {TEMPLATE_FIELD_KINDS.map((k) => (
              <Button key={k} type="button" size="sm" variant="secondary" onClick={() => addField(k)}>
                {TEMPLATE_FIELD_TITLE[k]}
              </Button>
            ))}
          </div>
        </section>

        {current ? (
          <section className="grid gap-3 rounded-xl border bg-card p-4">
            {current.type === "text" ? (
              <label className="grid gap-1.5 text-sm font-medium">
                Текст
                <textarea
                  value={current.text}
                  rows={3}
                  maxLength={TEMPLATE_LIMITS.text}
                  onChange={(e) => patch(current.id, { text: e.target.value })}
                  className={cn(docField, "h-auto py-2")}
                />
              </label>
            ) : null}
            {current.type === "field" ? (
              <>
                <label className="grid gap-1.5 text-sm font-medium">
                  Название поля
                  <input
                    value={current.label}
                    maxLength={TEMPLATE_LIMITS.label}
                    onChange={(e) => patch(current.id, { label: e.target.value })}
                    className={docField}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={current.required}
                    onChange={(e) => patch(current.id, { required: e.target.checked })}
                  />
                  Обязательное
                </label>
              </>
            ) : null}
            {current.type === "text" || (current.type === "field" && current.kind !== "image") ? (
              <TextStyle value={current} onChange={(p) => patch(current.id, p)} />
            ) : null}
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => layer(current.id, 1)}>
                <ArrowUpIcon />
                Выше
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => layer(current.id, -1)}>
                <ArrowDownIcon />
                Ниже
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => add({ ...current, id: newId(), x: current.x + 5, y: current.y + 5 })}
              >
                <CopyIcon />
                Копия
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => remove(current.id)}>
                <Trash2Icon />
                Убрать
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              Двигайте мышью или стрелками, размер — за синий угол.
            </span>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function TextStyle({
  value,
  onChange,
}: {
  value: TemplateTextStyle;
  onChange: (p: Partial<TemplateTextStyle>) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="grid gap-1.5 text-sm font-medium">
        Размер, мм
        <input
          type="number"
          step={0.5}
          min={TEMPLATE_FONT.min}
          max={TEMPLATE_FONT.max}
          value={value.size}
          onChange={(e) => {
            const size = e.target.valueAsNumber;
            if (size >= TEMPLATE_FONT.min && size <= TEMPLATE_FONT.max) onChange({ size });
          }}
          className={docField}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Цвет
        <input
          type="color"
          value={value.color}
          onChange={(e) => onChange({ color: e.target.value })}
          className={cn(docField, "px-1")}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Край
        <select
          value={value.align}
          onChange={(e) => onChange({ align: e.target.value as TemplateTextStyle["align"] })}
          className={docField}
        >
          <option value="left">По левому</option>
          <option value="center">По центру</option>
          <option value="right">По правому</option>
        </select>
      </label>
      <div className="grid content-end gap-1 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.bold}
            onChange={(e) => onChange({ bold: e.target.checked })}
          />
          Жирный
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.serif}
            onChange={(e) => onChange({ serif: e.target.checked })}
          />
          С засечками
        </label>
      </div>
    </div>
  );
}
