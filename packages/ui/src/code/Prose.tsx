import { useMemo } from "react";
import { Markdown, type MarkdownComponents } from "@astryxdesign/core/Markdown";
import { cx } from "../ds/cx";
import { plainMarkdown } from "./markdown";

const OPENS = /^(https?:|mailto:)/i;

const REL = "noopener noreferrer nofollow";

const COMPONENTS: Partial<MarkdownComponents> = {
  link: ({ href, children }) =>
    href && OPENS.test(href) ? (
      <a href={href} target="_blank" rel={REL} className="underline">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  image: ({ src, alt }) => {
    const words = alt ? `[${alt}]` : "[picture]";
    return src && OPENS.test(src) ? (
      <a href={src} target="_blank" rel={REL} className="underline">
        {words}
      </a>
    ) : (
      <>{words}</>
    );
  },
};

/** Markdown somebody wrote on GitHub, shown safely: no raw HTML, pictures as links, and only links that open a web page or a mail. */
export function Prose({ text, className }: { text: string; className?: string }) {
  const source = useMemo(() => plainMarkdown(text).trim(), [text]);
  return (
    <div
      className={cx(
        "min-w-0 type-body-14 text-primary [overflow-wrap:anywhere] [&_p]:m-0 [&_p+p]:mt-2",
        className,
      )}
    >
      <Markdown headingLevelStart={3} components={COMPONENTS} autolink="gfm">
        {source}
      </Markdown>
    </div>
  );
}
