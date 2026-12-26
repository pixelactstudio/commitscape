import { readFileSync } from "node:fs";
import { appendCss } from "@commitscape/vite-config/append-css";
import { chunkFiles } from "@commitscape/vite-config/chunk-files";
import { tanstackStartConfig } from "@commitscape/vite-config/tanstack-start";
import { usedAstryx } from "@commitscape/vite-config/used-astryx";
import { MODULES } from "@commitscape/ui/screen-modules";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

const tree = readFileSync(new URL("./src/routeTree.gen.ts", import.meta.url), "utf8");
const routes = [
  ...(/fullPaths:([\s\S]*?)\n\s+fileRoutesByTo/.exec(tree)?.[1] ?? "").matchAll(/'([^']+)'/g),
].map((m) => m[1]);
const serverOnly = ["satori", "@resvg/resvg-js", "pdfkit"];

export default tanstackStartConfig({
  plugins: () => ({
    content: [
      appendCss({
        to: new URL("../../packages/ui/src/index.css", import.meta.url),
        from: new URL("../../packages/ui/src/theme.ts", import.meta.url),
        name: "themeCss",
      }),
      usedAstryx({
        app: new URL("./", import.meta.url),
        sources: [
          new URL("./src/", import.meta.url),
          new URL("../../packages/ui/src/", import.meta.url),
        ],
      }),
      chunkFiles({
        of: new URL("./src/lib/posthog.ts", import.meta.url),
        to: new URL("./src/lib/posthog-files.ts", import.meta.url),
        name: "POSTHOG_FILES",
      }),
      chunkFiles({
        of: Object.fromEntries(
          MODULES.map((module) => [
            module,
            new URL(`../../packages/ui/src/${module}`, import.meta.url),
          ]),
        ),
        to: new URL("./src/lib/screen-files.ts", import.meta.url),
        name: "SCREEN_FILES",
      }),
    ],
    devtools: devtools(),
    tanstackStart: tanstackStart({
      router: {
        codeSplittingOptions: {
          defaultBehavior: [
            ["loader", "component", "pendingComponent"],
            ["errorComponent"],
            ["notFoundComponent"],
          ],
        },
      },
    }),
    monitoring: sentryTanstackStart({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      telemetry: false,
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
    }),
  }),
  nitro: {
    traceDeps: ["satori*", "harfbuzzjs*", "@resvg/resvg-js*", "pdfkit*", "react", "react-dom"],
  },
  app: {
    define: { __ROUTES__: JSON.stringify(routes) },
    ssr: { external: serverOnly, optimizeDeps: { exclude: serverOnly } },
    optimizeDeps: { exclude: ["satori", "@resvg/resvg-js"] },
  },
});
