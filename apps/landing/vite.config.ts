import { renderInDev, staticSiteConfig } from "@commitscape/vite-config/static-site";
import { fillTemplate } from "./scripts/template.ts";

export default staticSiteConfig({
  plugins: () => [
    renderInDev({
      template: new URL("./index.html", import.meta.url),
      entry: "/src/render.tsx",
      fill: async (template, entry) => {
        const { render } = entry as typeof import("./src/render");
        const { files, body, ...page } = await render();
        const inlined = body.replace(
          /\/(?:cards\/[\w-]+\.svg|assets\/[\w-]+\.txt)/g,
          (path) =>
            `data:${path.endsWith(".svg") ? "image/svg+xml" : "text/plain"},${encodeURIComponent(files[path]!)}`,
        );
        return fillTemplate(template, { ...page, body: inlined });
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 180_000, hookTimeout: 180_000 },
});
