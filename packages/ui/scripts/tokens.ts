/**
 * Переменные CSS из токенов дизайн-системы: design/design-system/project/tokens.json → src/styles/tokens.css.
 * Источник один — tokens.json; tokens.css не правим руками. Запуск: pnpm --filter @shelby/ui tokens.
 * Тест test/tokens.test.ts падает, если tokens.css отстал от tokens.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface Token {
  name: string;
  value: string;
}

interface Tokens {
  color: { tokens: Token[] };
  type: { families: Record<string, string> };
  spacing: { tokens: Token[] };
  radius: { tokens: Token[] };
  cut: { tokens: Token[] };
  shadow: { tokens: Token[] };
  texture: { tokens: Token[] };
}

export const TOKENS_JSON = fileURLToPath(
  new URL("../../../design/design-system/project/tokens.json", import.meta.url),
);
export const TOKENS_CSS = fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url));

/** `{ink-950}` → `var(--ink-950)`, остальное как есть. */
const value = (v: string) => v.replace(/^\{([\w-]+)\}$/, "var(--$1)");
const decl = (t: Token) => `  --${t.name}: ${value(t.value)};`;

export function renderTokensCss(json: string): string {
  const t = JSON.parse(json) as Tokens;
  // Сначала примитивы (ink-*, amber-*…), потом семантика: семантика ссылается на примитивы.
  const isRef = (tk: Token) => tk.value.startsWith("{");
  const colors = [...t.color.tokens.filter((tk) => !isRef(tk) && /-\d+$/.test(tk.name))];
  const semantic = t.color.tokens.filter((tk) => !colors.includes(tk));
  const lines = [
    "/* Сгенерировано из design/design-system/project/tokens.json скриптом packages/ui/scripts/tokens.ts. Руками не править. */",
    ":root {",
    "  /* Примитивы */",
    ...colors.map(decl),
    "  /* Семантика (имена shadcn/ui и свои) */",
    ...semantic.map(decl),
    "  /* Шрифты */",
    ...Object.entries(t.type.families).map(([k, v]) => `  --font-${k}: ${v};`),
    "  /* Отступы, радиусы, срез, тени, фактура */",
    ...t.spacing.tokens.map(decl),
    ...t.radius.tokens.map(decl),
    ...t.cut.tokens.map(decl),
    ...t.shadow.tokens.map(decl),
    ...t.texture.tokens.map(decl),
    "}",
    "",
  ];
  return lines.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(TOKENS_CSS, renderTokensCss(readFileSync(TOKENS_JSON, "utf8")));
  console.log(`tokens.css обновлён: ${TOKENS_CSS}`);
}
