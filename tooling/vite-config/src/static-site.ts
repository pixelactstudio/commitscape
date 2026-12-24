import { readFile } from "node:fs/promises";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins, type Plugin, type TestUserConfig } from "vite-plus";
import { testConfig } from "./test.ts";
import { weight } from "./weight.ts";

export interface RenderInDevOptions {
  template: URL;
  entry: string;
  fill: (template: string, entry: Record<string, unknown>) => string | Promise<string>;
}

/** A dev-server plugin that draws the page on each request: it loads `entry` through Vite and hands it, with the transformed HTML template, to `fill`. */
export function renderInDev(options: RenderInDevOptions): Plugin {
  return {
    name: "commitscape-render-in-dev",
    apply: "serve",
    configureServer(server) {
      return () => {
        server.middlewares.use(async (req, res, next) => {
          if (req.url !== "/" && req.url !== "/index.html") return next();
          try {
            const template = await server.transformIndexHtml(
              req.url,
              await readFile(options.template, "utf8"),
            );
            const entry = await server.ssrLoadModule(options.entry);
            res.setHeader("content-type", "text/html; charset=utf-8");
            res.end(await options.fill(template, entry));
          } catch (e) {
            server.ssrFixStacktrace(e as Error);
            next(e);
          }
        });
      };
    },
  };
}

export interface StaticSiteOptions {
  plugins?: () => Plugin[];
  test?: TestUserConfig;
}

/** The Vite config a static site builds and serves with: Tailwind and React, `PUBLIC_` variables, every asset as its own file, and in test mode only the shared test config. */
export function staticSiteConfig(options: StaticSiteOptions = {}) {
  return defineConfig(({ mode }) =>
    mode === "test"
      ? testConfig(options.test)
      : {
          envPrefix: "PUBLIC_",
          plugins: lazyPlugins(() => [
            tailwindcss(),
            react(),
            weight(),
            ...(options.plugins?.() ?? []),
          ]),
          build: { target: "es2022", assetsInlineLimit: 0 },
        },
  );
}
