import type { OxfmtConfig } from "vite-plus/fmt";
import { ignored } from "./ignored.ts";

export const fmt = {
  printWidth: 100,
  sortPackageJson: false,
  ignorePatterns: [...ignored, "**/*.md", "**/*.svg", "**/*.yml", "**/*.yaml", "**/*.toml"],
} satisfies OxfmtConfig;
