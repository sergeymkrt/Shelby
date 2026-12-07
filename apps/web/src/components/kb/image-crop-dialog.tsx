"use client";

import { Button } from "@shelby/ui/button";
import { Dialog, DialogContent } from "@shelby/ui/dialog";
import { cn } from "@shelby/ui/utils";
import { BookOpenIcon } from "lucide-react";
import type * as React from "react";
import { useRef, useState } from "react";
import {
  type CropCorner,
  type CropRect,
  type ImageSize,
  initialCrop,
  moveCrop,
  resizeCrop,
  roundCrop,
} from "@/lib/crop";

export const KB_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
/** Предел сервера (/api/media) и самая большая сторона, до которой уменьшаем вырезанное. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 2400;
const ASPECT = 16 / 9;

const CORNERS: (CropCorner & { className: string })[] = [
  { x: -1, y: -1, className: "top-0 left-0 cursor-nwse-resize border-t-4 border-l-4" },
  { x: 1, y: -1, className: "top-0 right-0 cursor-nesw-resize border-t-4 border-r-4" },
  { x: -1, y: 1, className: "bottom-0 left-0 cursor-nesw-resize border-b-4 border-l-4" },
  { x: 1, y: 1, className: "right-0 bottom-0 cursor-nwse-resize border-r-4 border-b-4" },
];

/** Вырезать рамку в новый файл: исходный формат, а если вышло больше 5 МБ — WebP или JPEG. */
async function cutImage(img: HTMLImageElement, r: CropRect, file: File): Promise<File> {
  const scale = Math.min(1, MAX_SIDE / Math.max(r.w, r.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(r.w * scale));
  canvas.height = Math.max(1, Math.round(r.h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Браузер не смог обрезать картинку.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  for (const type of [file.type, "image/webp", "image/jpeg"]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
    if (blob && blob.size <= MAX_BYTES) return new File([blob], file.name, { type: blob.type });
  }
  throw new Error("Картинка вышла больше 5 МБ: выберите файл поменьше.");
}

/** Картинка, видимая через рамку: так она будет выглядеть на сайте. */
function Cut({ url, crop, size }: { url: string; crop: CropRect; size: ImageSize }) {
  return (
    <div
      className="relative w-full overflow-hidden rounded-lg border"
      style={{ aspectRatio: `${crop.w} / ${crop.h}` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- файл с диска, ещё не загружен */}
      <img
        src={url}
        alt=""
        className="absolute max-w-none"
        style={{
          width: `${(size.w / crop.w) * 100}%`,
          height: `${(size.h / crop.h) * 100}%`,
          left: `${(-crop.x / crop.w) * 100}%`,
          top: `${(-crop.y / crop.h) * 100}%`,
        }}
      />
    </div>
  );
}

export interface ImageCropDialogProps {
  file: File;
  url: string;
  /** Обложка — рамка 16:9; картинка в тексте — любая. */
  target: "cover" | "body";
  title: string;
  category: string;
  /** Загрузить готовый файл; ошибку окно покажет само. */
  onDone: (file: File) => Promise<void>;
  onClose: () => void;
}

/** Окно обрезки: рамка, предпросмотр и рекомендуемый размер. */
export function ImageCropDialog({
  file,
  url,
  target,
  title,
  category,
  onDone,
  onClose,
}: ImageCropDialogProps) {
  const cover = target === "cover";
  const aspect = cover ? ASPECT : null;
  const min = cover ? 1600 : 1200;
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; from: CropRect; corner: CropCorner | null } | null>(null);
  const [size, setSize] = useState<ImageSize | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function grab(e: React.PointerEvent, corner: CropCorner | null) {
    if (!crop || busy || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: crop, corner };
  }
  function pull(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !size || !img.current) return;
    const k = size.w / img.current.getBoundingClientRect().width;
    const dx = (e.clientX - d.x) * k;
    const dy = (e.clientY - d.y) * k;
    setCrop(d.corner ? resizeCrop(d.from, d.corner, dx, dy, size, aspect) : moveCrop(d.from, dx, dy, size));
  }
  const drop = () => {
    drag.current = null;
  };
  const pointer = { onPointerMove: pull, onPointerUp: drop, onPointerCancel: drop };

  function onKey(e: React.KeyboardEvent) {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir || !crop || !size || busy) return;
    e.preventDefault();
    const dx = dir[0]! * size.w * 0.02;
    const dy = dir[1]! * size.h * 0.02;
    setCrop(
      e.shiftKey ? resizeCrop(crop, { x: 1, y: 1 }, dx, dy, size, aspect) : moveCrop(crop, dx, dy, size),
    );
  }

  async function finish(whole: boolean) {
    if (!crop || !size || !img.current) return;
    setBusy(true);
    setError(null);
    try {
      const r = roundCrop(crop, size);
      const full = whole || (r.w === size.w && r.h === size.h);
      // Целую картинку не пережимаем, если она и так проходит по размеру.
      const ready =
        full && file.size <= MAX_BYTES
          ? file
          : await cutImage(img.current, full ? { x: 0, y: 0, ...size } : r, file);
      await onDone(ready);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить картинку.");
      setBusy(false);
    }
  }

  const px = crop && size ? roundCrop(crop, size) : null;
  const small = px !== null && px.w < min;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        title={cover ? "Обложка статьи" : "Картинка в тексте"}
        description={
          cover ? "Рекомендуем 1600×900 или больше, формат 16:9." : "Рекомендуем ширину от 1200 пикселей."
        }
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="grid content-start justify-items-center gap-2">
            <div className="relative inline-block touch-none overflow-hidden rounded-md select-none">
              {/* eslint-disable-next-line @next/next/no-img-element -- файл с диска, ещё не загружен */}
              <img
                ref={img}
                src={url}
                alt=""
                draggable={false}
                className="block max-h-[48dvh] max-w-full"
                onLoad={(e) => {
                  const s = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight };
                  setSize(s);
                  setCrop(initialCrop(s, aspect));
                }}
                onError={() => setError("Не удалось открыть картинку: файл повреждён или это не картинка.")}
              />
              {crop && size ? (
                <div
                  role="group"
                  tabIndex={0}
                  aria-label="Рамка обрезки: стрелки двигают, Shift и стрелки меняют размер"
                  onKeyDown={onKey}
                  onPointerDown={(e) => grab(e, null)}
                  {...pointer}
                  className="absolute cursor-move touch-none border border-white/80 shadow-[0_0_0_9999px_rgba(12,11,10,0.65)] outline-none focus-visible:border-primary"
                  style={{
                    left: `${(crop.x / size.w) * 100}%`,
                    top: `${(crop.y / size.h) * 100}%`,
                    width: `${(crop.w / size.w) * 100}%`,
                    height: `${(crop.h / size.h) * 100}%`,
                  }}
                >
                  {CORNERS.map((c) => (
                    <span
                      key={`${c.x}${c.y}`}
                      aria-hidden
                      onPointerDown={(e) => grab(e, c)}
                      {...pointer}
                      className={cn("absolute size-6 touch-none border-primary", c.className)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
            <p className="m-0 text-xs text-muted-foreground">Двигайте рамку мышью, размер меняйте за углы.</p>
          </div>
          <div className="grid content-start gap-2">
            <span className="text-sm font-medium">
              {cover ? "Так будет в каталоге" : "Так будет в статье"}
            </span>
            {crop && size ? (
              cover ? (
                <div className="grid gap-3 rounded-xl border bg-card p-4">
                  <Cut url={url} crop={crop} size={size} />
                  <span className="grid gap-1">
                    {category ? <span className="overline text-[11px] text-primary">{category}</span> : null}
                    <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">
                      {title || "Заголовок статьи"}
                    </span>
                  </span>
                </div>
              ) : (
                <Cut url={url} crop={crop} size={size} />
              )
            ) : (
              <div className="grid aspect-video place-items-center rounded-lg border bg-muted text-primary">
                <BookOpenIcon aria-hidden className="size-8" strokeWidth={1.5} />
              </div>
            )}
            {px ? (
              <p className="m-0 text-sm text-muted-foreground">
                Выбрано {px.w}×{px.h}
              </p>
            ) : null}
            {small ? (
              <p className="m-0 text-sm text-amber-300">
                Меньше рекомендуемого: на большом экране картинка может быть нечёткой.
              </p>
            ) : null}
          </div>
        </div>
        {error ? (
          <p role="alert" className="mt-4 mb-0 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="button" disabled={busy || !crop} onClick={() => void finish(false)}>
            {busy ? "Загружаем…" : cover ? "Поставить обложку" : "Вставить в текст"}
          </Button>
          {!cover ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || !crop}
              onClick={() => void finish(true)}
            >
              Без обрезки
            </Button>
          ) : null}
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Отмена
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
