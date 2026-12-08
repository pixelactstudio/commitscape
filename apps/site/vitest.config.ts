import { defineConfig } from "vitest/config";

export default defineConfig({ resolve: { tsconfigPaths: true }, test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"], testTimeout: 60_000 } });
