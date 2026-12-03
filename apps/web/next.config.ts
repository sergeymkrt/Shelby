import type { NextConfig } from "next";

const config: NextConfig = {
  // Внутренние пакеты экспортируют исходники .ts — Next собирает их вместе с сайтом.
  transpilePackages: ["@shelby/core", "@shelby/db", "@shelby/ui"],
  // Драйвер MySQL — как есть из node_modules, без бандла.
  serverExternalPackages: ["mysql2"],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
