import { tanstackStartConfig } from "@commitscape/vite-config/tanstack-start";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { fumadocsMdx } from "fumadocs-mdx/vite";

export default tanstackStartConfig({
  plugins: () => ({
    content: fumadocsMdx(),
    devtools: false,
    tanstackStart: tanstackStart({
      spa: { enabled: true, prerender: { crawlLinks: true } },
      pages: [{ path: "/docs" }, { path: "/api/search" }],
    }),
  }),
  app: { resolve: { alias: { tslib: "tslib/tslib.es6.js" } } },
  test: { include: ["test/**/*.test.ts"], hookTimeout: 180_000 },
});
