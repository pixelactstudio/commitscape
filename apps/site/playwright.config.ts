import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

const system = "/run/current-system/sw/bin/chromium";
const executablePath = process.env.CHROMIUM || (existsSync(system) ? system : undefined);
const port = Number(process.env.SITE_PORT ?? 8790);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: { executablePath, args: ["--font-render-hinting=none"] },
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  },
  projects: [
    { name: "setup", testMatch: /build\.setup\.ts$/ },
    {
      name: "site",
      dependencies: ["setup"],
      testMatch: /\.spec\.ts$/,
      use: { storageState: resolve(import.meta.dirname, "../../target/site-e2e-signed-in.json") },
    },
  ],
  webServer: {
    command: "node e2e/start.ts",
    url: `http://127.0.0.1:${port}/privacy`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
