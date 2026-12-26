import { Markdown, type MarkdownComponents } from "@astryxdesign/core/Markdown";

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

/** Markdown drawn with the parts `Prose` allows. */
export function Marked({ source }: { source: string }) {
  return (
    <Markdown headingLevelStart={3} components={COMPONENTS} autolink="gfm">
      {source}
    </Markdown>
  );
}
