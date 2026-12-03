import next from "@next/eslint-plugin-next";
import react from "@shelby/config/eslint/react";

export default [
  { ignores: [".next/**", "next-env.d.ts"] },
  ...react,
  {
    plugins: { "@next/next": next },
    rules: { ...next.configs.recommended.rules, ...next.configs["core-web-vitals"].rules },
  },
];
