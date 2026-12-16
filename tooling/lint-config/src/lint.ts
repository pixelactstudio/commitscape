import type { OxlintConfig } from "vite-plus/lint";
import { ignored } from "./ignored.ts";

export const lint = {
  plugins: ["react", "typescript", "oxc"],
  ignorePatterns: ignored,
  rules: {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { allowConstantExport: true }],
  },
  overrides: [
    {
      files: ["apps/site/src/routes/**", "apps/docs/src/routes/**"],
      rules: { "react/only-export-components": "off" },
    },
  ],
} satisfies OxlintConfig;
