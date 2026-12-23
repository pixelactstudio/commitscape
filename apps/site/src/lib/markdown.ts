const query = (theme: "light" | "dark", style: string, narrow = false) =>
  [theme === "dark" ? "theme=dark" : "", style, narrow ? "narrow" : ""].filter(Boolean).join("&");

/** The README HTML for a Card: the reader's theme picks the light or dark picture, and a narrow page the smaller one. */
export function markdownOf(
  url: string,
  alt: string,
  link: string,
  style = "",
  { dark = true, narrow = false } = {},
): string {
  const src = (theme: "light" | "dark", small = false) => {
    const q = query(theme, style, small);
    return `${url}.svg${q ? `?${q}` : ""}`;
  };
  const source = (media: string, theme: "light" | "dark", small = false) =>
    `    <source media="${media}" srcset="${src(theme, small)}">`;
  const PHONE = "(max-width: 480px)";
  const DARK = "(prefers-color-scheme: dark)";
  return [
    `<a href="${link}">`,
    "  <picture>",
    ...(narrow && dark ? [source(`${DARK} and ${PHONE}`, "dark", true)] : []),
    ...(narrow ? [source(PHONE, "light", true)] : []),
    ...(dark ? [source(DARK, "dark")] : []),
    `    <img alt="${alt}" src="${src("light")}">`,
    "  </picture>",
    "</a>",
  ].join("\n");
}

/** A Card's image address in a theme and style. */
export function cardSrc(
  url: string,
  format: "svg" | "png",
  theme: "light" | "dark",
  style = "",
): string {
  const q = query(theme, style);
  return `${url}.${format}${q ? `?${q}` : ""}`;
}

/** A Card as a Markdown image that links to its page. */
export function imageMarkdownOf(url: string, alt: string, link: string, style = ""): string {
  return `[![${alt}](${cardSrc(url, "svg", "light", style)})](${link})`;
}
