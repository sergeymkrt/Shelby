/** /бэкап: список копий влезает в описание эмбеда Discord (4096 символов). */
import { describe, expect, it } from "vitest";
import { EMBED_DESCRIPTION_LIMIT, fitLines } from "../src/modules/backup";

/** Строка копии с подписанной ссылкой: на проде около 600 символов. */
const item = (i: number) =>
  `• [shelby-2026-12-0${i}_05-00-00.db.gz](https://t3.storageapi.dev/b/backups/x?${"a".repeat(560)}) · 1.2 МБ · <t:1796000000:R>`;

describe("список копий в /бэкап", () => {
  it("всё влезает — без строки «ещё»", () => {
    expect(fitLines(200, ["• a", "• b"], 2)).toEqual(["• a", "• b"]);
  });

  it("копий больше, чем показываем, — строка «ещё»", () => {
    expect(fitLines(200, ["• a", "• b"], 5)).toEqual([
      "• a",
      "• b",
      "…ещё 3: в бакете или `pnpm bot:restore`",
    ]);
  });

  it("десять длинных ссылок обрезаются до лимита, остаток — «ещё N»", () => {
    const header = "x".repeat(300);
    const items = Array.from({ length: 10 }, (_, i) => item(i));
    const lines = fitLines(header.length, items, 14);
    const description = [header, ...lines].join("\n");
    expect(description.length).toBeLessThanOrEqual(EMBED_DESCRIPTION_LIMIT);
    const shown = lines.filter((l) => l.startsWith("•")).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(10);
    expect(lines.at(-1)).toBe(`…ещё ${14 - shown}: в бакете или \`pnpm bot:restore\``);
  });
});
