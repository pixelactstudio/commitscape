import { Suspense, useMemo } from "react";
import { cx } from "../ds/cx";
import { later } from "../later";
import { plainMarkdown } from "./markdown";

const Marked = later<{ source: string }>(() => import("./Marked").then((m) => m.Marked));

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
      <Suspense fallback={<p className="whitespace-pre-wrap">{source}</p>}>
        <Marked source={source} />
      </Suspense>
    </div>
  );
}
