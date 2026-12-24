import { readFileSync } from "node:fs";
import { appendCss } from "@commitscape/vite-config/append-css";
import { tanstackStartConfig } from "@commitscape/vite-config/tanstack-start";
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
    content: appendCss({
      to: new URL("../../packages/ui/src/index.css", import.meta.url),
      from: new URL("../../packages/ui/src/theme.ts", import.meta.url),
      name: "themeCss",
    }),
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
