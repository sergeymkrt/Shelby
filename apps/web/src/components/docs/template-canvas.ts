import {
  A4,
  type TemplateField,
  type TemplateItem,
  type TemplateTextStyle,
  wrapText,
} from "@shelby/core/site";

/** Точек на миллиметр: 8 — около 200 dpi, лист 1680×2376. */
export const SHEET_SCALE = 8;
export const SERIF = 'Georgia, "Times New Roman", serif';

/** Картинка бакета через сайт: с чужого адреса браузер не дал бы сохранить лист. */
export const sheetImageUrl = (key: string) => `/media/${key}?raw=1`;

export interface FillValues {
  text: Record<string, string>;
  images: Record<string, HTMLImageElement>;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Картинка не загрузилась"));
    img.src = src;
  });
}

/** Картинка целиком в рамке, по центру. */
function drawImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, b: TemplateItem) {
  const k = Math.min(b.w / img.naturalWidth, b.h / img.naturalHeight);
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  ctx.drawImage(img, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
}

const LINE = 1.25;

/** Текст в рамке: переносится; не влез — шрифт уменьшается (не больше чем вдвое). */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  b: TemplateItem & TemplateTextStyle,
  sans: string,
) {
  let size = b.size;
  let lines: string[];
  for (;;) {
    ctx.font = `${b.bold ? 700 : 400} ${size}px ${b.serif ? SERIF : sans}`;
    lines = wrapText(text, b.w, (s) => ctx.measureText(s).width);
    if (lines.length * size * LINE <= b.h + 0.5 || size <= b.size / 2) break;
    size -= 0.1;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y - 1, b.w, b.h + 2);
  ctx.clip();
  ctx.fillStyle = b.color;
  ctx.textAlign = b.align;
  ctx.textBaseline = "middle";
  const x = b.align === "left" ? b.x : b.align === "center" ? b.x + b.w / 2 : b.x + b.w;
  lines.forEach((l, i) => ctx.fillText(l, x, b.y + (i + 0.5) * size * LINE));
  ctx.restore();
}

/** Значение поля на листе: дата — по-русски. */
const shown = (f: TemplateField, v: string) =>
  f.kind === "date" ? v.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1") : v;

/** Нарисовать лист. outline — обвести пустые поля (предпросмотр). */
export function drawSheet(
  canvas: HTMLCanvasElement,
  items: readonly TemplateItem[],
  pictures: ReadonlyMap<string, HTMLImageElement>,
  values: FillValues,
  outline: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = A4.w * SHEET_SCALE;
  canvas.height = A4.h * SHEET_SCALE;
  ctx.scale(SHEET_SCALE, SHEET_SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, A4.w, A4.h);
  const sans =
    getComputedStyle(document.documentElement).getPropertyValue("--font-text").trim() || "sans-serif";
  for (const i of items) {
    if (i.type === "image") {
      const img = pictures.get(i.key);
      if (img) drawImage(ctx, img, i);
    } else if (i.type === "text") drawText(ctx, i.text, i, sans);
    else {
      const img = values.images[i.id];
      const text = values.text[i.id]?.trim() ?? "";
      if (i.kind === "image" && img) drawImage(ctx, img, i);
      else if (i.kind !== "image" && text) drawText(ctx, shown(i, text), i, sans);
      else if (outline) {
        ctx.strokeStyle = "#c98a2b";
        ctx.lineWidth = 0.3;
        ctx.setLineDash([1.5, 1]);
        ctx.strokeRect(i.x, i.y, i.w, i.h);
        ctx.setLineDash([]);
        drawText(ctx, i.label, { ...i, size: Math.min(i.size, 4), color: "#c98a2b", bold: false }, sans);
      }
    }
  }
}
