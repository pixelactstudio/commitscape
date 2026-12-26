const PLAIN = /^(?:[/#?]|https?:|mailto:)/i;

/** An address as it may stand on a link: none when following it would run what it holds. */
export function safeHref(href: string): string | undefined {
  if (PLAIN.test(href) || !URL.canParse(href, "http://site")) return href;
  const { protocol, pathname } = new URL(href, "http://site");
  const runs =
    protocol === "javascript:" ||
    protocol === "vbscript:" ||
    (protocol === "data:" && /^\s*text\/html/i.test(pathname));
  return runs ? undefined : href;
}
