import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite-plus";
import { fillTemplate } from "./template.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = new URL("../dist/", import.meta.url);

const server = await createServer({
  root,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { render } = (await server.ssrLoadModule(
    "/src/render.tsx",
  )) as typeof import("../src/render");
  const { sitemap, robots } = (await server.ssrLoadModule(
    "/src/files.ts",
  )) as typeof import("../src/files");
  const template = await readFile(new URL("index.html", dist), "utf8");
  const fonts = (await readdir(new URL("assets/", dist))).filter((file) =>
    /^ibm-plex-sans(-latin-(400|500|600)|-condensed-latin-500)-normal-.+\.woff2$/.test(file),
  );
  const preload = fonts
    .map(
      (file) =>
        `<link rel="preload" as="font" type="font/woff2" href="/assets/${file}" crossorigin>`,
    )
    .join("\n    ");
  const { files, ...page } = await render();
  await mkdir(new URL("cards/", dist), { recursive: true });
  for (const [path, content] of Object.entries(files))
    await writeFile(new URL(path.slice(1), dist), content);
  await writeFile(
    new URL("index.html", dist),
    fillTemplate(template, { ...page, head: `${preload}\n    ${page.head}` }),
  );
  await writeFile(new URL("sitemap.xml", dist), sitemap());
  await writeFile(new URL("robots.txt", dist), robots());
  await rm(new URL(".vite/", dist), { recursive: true, force: true });
} finally {
  await server.close();
}
