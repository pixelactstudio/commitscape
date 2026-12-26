import { fileURLToPath } from "node:url";
import { defineConfig, type TestUserConfig } from "vite-plus";

const pglite = fileURLToPath(
  new URL("../../../packages/server/src/test/pglite.ts", import.meta.url),
);

/** The Vitest config an app or package tests with: its test files under `src`, a PGlite that starts already migrated, a minute for each test and hook, and any extra test options. */
export function testConfig(test: TestUserConfig = {}) {
  return defineConfig({
    test: {
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
      setupFiles: [pglite],
      testTimeout: 60_000,
      hookTimeout: 60_000,
      ...test,
    },
  });
}
