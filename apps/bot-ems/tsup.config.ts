import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  // Внутренние пакеты экспортируют исходники TypeScript: собираем их в бандл бота EMS.
  // Сторонние библиотеки остаются внешними (CommonJS-пакеты вроде mysql2 не работают внутри ESM-бандла),
  // поэтому всё, что они используют во время работы, должно быть в dependencies бота.
  noExternal: [/^@shelby\//],
  skipNodeModulesBundle: true,
});
