import { renderInDev, staticSiteConfig } from "@commitscape/vite-config/static-site";
import { fillTemplate } from "./scripts/template.ts";

export default staticSiteConfig({
  plugins: () => [
    renderInDev({
      template: new URL("./index.html", import.meta.url),
      entry: "/src/render.tsx",
      fill: (template, entry) =>
        fillTemplate(template, (entry as typeof import("./src/render")).render()),
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 180_000, hookTimeout: 180_000 },
});
