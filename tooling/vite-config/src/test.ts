import { defineConfig, type TestUserConfig } from "vite-plus";

/** The Vitest config an app or package tests with: its test files under `src`, a minute for each test and hook, and any extra test options. */
export function testConfig(test: TestUserConfig = {}) {
  return defineConfig({
    test: {
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
      testTimeout: 60_000,
      hookTimeout: 60_000,
      ...test,
    },
  });
}
