import { renderToStaticMarkup } from "react-dom/server";
import { PRODUCT } from "@commitscape/data";
import { DrawnAsOfContext } from "@commitscape/ui/ds";
import { themeCss } from "@commitscape/ui/theme";
import { drawShelf } from "./cards";
import { LANDING_URL } from "./env";
import { ANCHOR } from "./page/atlas";
import { Page } from "./page/Page";

export const TITLE = `${PRODUCT}: know any repository by its history`;

export const DESCRIPTION =
  "Paste a GitHub repository to get its Report: when the work happens, who built it, who is still around, and which code is fragile. Read from git history, with your own work and a command line on top.";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** The pictures are the product's own screens: their landmarks, headings of a page and links to GitHub must not become this page's. */
function asPictures(body: string): string {
  const end = body.lastIndexOf("</main>");
  let headings = 0;
  return (
    body
      .slice(0, end)
      .replace(/<main\b(?![^>]*data-app)( id="main")?/g, "<div")
      .replaceAll("</main>", "</div>") + body.slice(end)
  )
    .replace(/<(\/?)h1\b/g, (found, slash: string) => (headings++ < 2 ? found : `<${slash}div`))
    .replace(/ href="https:\/\/github\.com\/northwind[^"]*"/g, "");
}

/** The page's head (title, description, Open Graph), its theme's CSS, its body drawn as static HTML and the files that body shows. */
export async function render() {
  const shelf = await drawShelf();
  const og = `${LANDING_URL}/og.png`;
  const meta: [string, string, string][] = [
    ["name", "description", DESCRIPTION],
    ["property", "og:type", "website"],
    ["property", "og:site_name", PRODUCT],
    ["property", "og:title", TITLE],
    ["property", "og:description", DESCRIPTION],
    ["property", "og:url", `${LANDING_URL}/`],
    ["property", "og:image", og],
    ["property", "og:image:width", "1200"],
    ["property", "og:image:height", "630"],
    ["property", "og:image:alt", `${PRODUCT}: see what happened in any repository.`],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", TITLE],
    ["name", "twitter:description", DESCRIPTION],
    ["name", "twitter:image", og],
  ];
  const head = [
    `<title>${escape(TITLE)}</title>`,
    `<link rel="canonical" href="${escape(`${LANDING_URL}/`)}">`,
    ...meta.map(([key, name, content]) => `<meta ${key}="${name}" content="${escape(content)}">`),
  ].join("\n    ");
  return {
    head,
    theme: `<style>${themeCss()}</style>`,
    body: asPictures(
      renderToStaticMarkup(
        <DrawnAsOfContext value={ANCHOR}>
          <Page shelf={shelf} />
        </DrawnAsOfContext>,
      ),
    ),
    files: Object.assign({}, ...shelf.map((card) => card.files)) as Record<string, string>,
  };
}
