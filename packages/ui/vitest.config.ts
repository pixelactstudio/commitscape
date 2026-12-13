import { defineConfig } from "vite-plus";

export default defineConfig({
  test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"], css: { include: [/tokens\.css/] } },
});
