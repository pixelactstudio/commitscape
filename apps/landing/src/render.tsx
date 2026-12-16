import { renderToStaticMarkup } from "react-dom/server";
import { PRODUCT } from "@commitscape/data";
import { themeCss } from "@commitscape/ui/theme";
import { LANDING_URL } from "./env";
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

/** The page's head (title, description, Open Graph), its theme's CSS and its body, drawn as static HTML. */
export function render(): { head: string; theme: string; body: string } {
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
    [
      "property",
      "og:image:alt",
      `${PRODUCT}: know any repository by its history. Activity, people, risk, code and releases, read from git history.`,
    ],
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
  return { head, theme: `<style>${themeCss()}</style>`, body: renderToStaticMarkup(<Page />) };
}
