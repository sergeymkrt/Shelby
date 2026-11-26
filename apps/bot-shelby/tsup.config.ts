import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  // Внутренние пакеты экспортируют исходники TypeScript: собираем их в бандл бота.
  noExternal: [/^@shelby\//],
});
