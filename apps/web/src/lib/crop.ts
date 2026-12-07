/** Рамка обрезки в пикселях исходной картинки. */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ImageSize {
  w: number;
  h: number;
}
/** Угол рамки, за который тянут: восток/запад и юг/север. */
export interface CropCorner {
  x: 1 | -1;
  y: 1 | -1;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** Самая большая рамка по центру; aspect = null — вся картинка. */
export function initialCrop(img: ImageSize, aspect: number | null): CropRect {
  const w = aspect ? Math.min(img.w, img.h * aspect) : img.w;
  const h = aspect ? w / aspect : img.h;
  return { x: (img.w - w) / 2, y: (img.h - h) / 2, w, h };
}

export function moveCrop(r: CropRect, dx: number, dy: number, img: ImageSize): CropRect {
  return { ...r, x: clamp(r.x + dx, 0, img.w - r.w), y: clamp(r.y + dy, 0, img.h - r.h) };
}

/** Потянуть за угол: противоположный стоит на месте, рамка не выходит за картинку и держит пропорции. */
export function resizeCrop(
  r: CropRect,
  corner: CropCorner,
  dx: number,
  dy: number,
  img: ImageSize,
  aspect: number | null,
): CropRect {
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  const maxW = corner.x > 0 ? img.w - r.x : right;
  const maxH = corner.y > 0 ? img.h - r.y : bottom;
  const min = Math.min(img.w, img.h) / 10;
  let w = r.w + corner.x * dx;
  let h = r.h + corner.y * dy;
  if (aspect) {
    // Ведёт то направление, куда сдвинули сильнее.
    w = Math.abs(dx) >= Math.abs(dy * aspect) ? w : h * aspect;
    w = clamp(w, min, Math.min(maxW, maxH * aspect));
    h = w / aspect;
  } else {
    w = clamp(w, min, maxW);
    h = clamp(h, min, maxH);
  }
  return { x: corner.x > 0 ? r.x : right - w, y: corner.y > 0 ? r.y : bottom - h, w, h };
}

/** Рамка целыми пикселями внутри картинки. */
export function roundCrop(r: CropRect, img: ImageSize): CropRect {
  const x = clamp(Math.round(r.x), 0, img.w - 1);
  const y = clamp(Math.round(r.y), 0, img.h - 1);
  return { x, y, w: clamp(Math.round(r.w), 1, img.w - x), h: clamp(Math.round(r.h), 1, img.h - y) };
}
