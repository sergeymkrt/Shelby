import type { NextConfig } from "next";

const config: NextConfig = {
  // Внутренние пакеты экспортируют исходники .ts — Next собирает их вместе с сайтом.
  transpilePackages: ["@shelby/core", "@shelby/db", "@shelby/ui"],
  // Драйвер MySQL — как есть из node_modules, без бандла.
  serverExternalPackages: ["mysql2"],
  poweredByHeader: false,
  reactStrictMode: true,
  // Заголовки безопасности: сайт нельзя встроить в чужую страницу (кликджекинг на кнопки решений), только HTTPS,
  // без угадывания типа файла и без адреса страницы в Referer на чужие сайты.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
