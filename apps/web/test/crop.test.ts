import { describe, expect, it } from "vitest";
import { initialCrop, moveCrop, resizeCrop, roundCrop } from "../src/lib/crop";

const img = { w: 1000, h: 1000 };
const A = 16 / 9;

describe("обрезка картинки", () => {
  it("начальная рамка — по центру или вся картинка", () => {
    expect(initialCrop({ w: 1600, h: 1600 }, A)).toEqual({ x: 0, y: 350, w: 1600, h: 900 });
    expect(initialCrop({ w: 3200, h: 900 }, A)).toEqual({ x: 800, y: 0, w: 1600, h: 900 });
    expect(initialCrop(img, null)).toEqual({ x: 0, y: 0, w: 1000, h: 1000 });
  });

  it("рамка не выходит за картинку", () => {
    const r = { x: 100, y: 100, w: 200, h: 200 };
    expect(moveCrop(r, -500, 5000, img)).toEqual({ x: 0, y: 800, w: 200, h: 200 });
    expect(resizeCrop(r, { x: -1, y: -1 }, -500, -50, img, null)).toEqual({ x: 0, y: 50, w: 300, h: 250 });
    expect(resizeCrop(r, { x: 1, y: 1 }, -900, -900, img, null)).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  });

  it("за любой угол держит пропорции, а противоположный угол стоит", () => {
    const r = { x: 340, y: 410, w: 320, h: 180 };
    for (const x of [1, -1] as const)
      for (const y of [1, -1] as const)
        for (const d of [-5000, -40, 40, 5000]) {
          const c = resizeCrop(r, { x, y }, d, d / 3, img, A);
          expect(c.w / c.h).toBeCloseTo(A);
          expect(x > 0 ? c.x : c.x + c.w).toBeCloseTo(x > 0 ? r.x : r.x + r.w);
          expect(y > 0 ? c.y : c.y + c.h).toBeCloseTo(y > 0 ? r.y : r.y + r.h);
          expect(Math.min(c.x, c.y, img.w - c.x - c.w, img.h - c.y - c.h)).toBeGreaterThanOrEqual(-1e-6);
        }
  });

  it("округление не выходит за край", () => {
    expect(roundCrop({ x: 0.4, y: 350.6, w: 1000, h: 649.6 }, img)).toEqual({
      x: 0,
      y: 351,
      w: 1000,
      h: 649,
    });
  });
});
