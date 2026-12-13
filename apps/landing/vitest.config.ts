import { testConfig } from "@commitscape/vite-config/test";

export default testConfig({
  include: ["test/**/*.test.ts"],
  testTimeout: 180_000,
  hookTimeout: 180_000,
});
