import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderTokensCss, TOKENS_CSS, TOKENS_JSON } from "../scripts/tokens";

describe("tokens.css", () => {
  it("совпадает с tokens.json (иначе: pnpm --filter @shelby/ui tokens)", () => {
    const expected = renderTokensCss(readFileSync(TOKENS_JSON, "utf8"));
    expect(readFileSync(TOKENS_CSS, "utf8").replace(/\r\n/g, "\n")).toBe(expected);
  });

  it("содержит все переменные shadcn/ui", () => {
    const css = readFileSync(TOKENS_CSS, "utf8");
    for (const name of [
      "background",
      "foreground",
      "card",
      "popover",
      "primary",
      "primary-foreground",
      "secondary",
      "muted",
      "muted-foreground",
      "accent",
      "destructive",
      "border",
      "input",
      "ring",
      "radius",
    ]) {
      expect(css).toMatch(new RegExp(`--${name}:`));
    }
  });
});
