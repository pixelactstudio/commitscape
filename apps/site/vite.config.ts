import { readFileSync } from "node:fs";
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
    devtools: devtools(),
    tanstackStart: tanstackStart(),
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
    routeRules: { "/fonts/**": { headers: { "cache-control": "public, max-age=2592000" } } },
  },
  app: {
    define: { __ROUTES__: JSON.stringify(routes) },
    ssr: { external: serverOnly, optimizeDeps: { exclude: serverOnly } },
    optimizeDeps: { exclude: ["satori", "@resvg/resvg-js"] },
  },
});
