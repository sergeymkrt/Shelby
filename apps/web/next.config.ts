import type { NextConfig } from "next";

const config: NextConfig = {
  // Внутренние пакеты экспортируют исходники .ts — Next собирает их вместе с сайтом.
  transpilePackages: ["@shelby/core", "@shelby/ui"],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
