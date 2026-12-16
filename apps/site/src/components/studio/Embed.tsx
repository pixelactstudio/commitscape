import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { Button, Segmented } from "@commitscape/ui/sheet";
import { track } from "#/lib/analytics";
import { cardSrc, imageMarkdownOf, markdownOf } from "#/lib/markdown";
import { useToast } from "#/lib/toast";
import type { CardChoice } from "./types";

type Format = "markdown" | "html" | "link";

const WORDS: Record<Format, string> = { markdown: "Markdown", html: "HTML", link: "Link" };

/** Every address a Card can be taken out as: Markdown for a README, HTML that follows the reader's theme, or the link to its page; copy it, or download the PNG. */
export function Embed({
  choice,
  query,
  origin,
  mode,
}: {
  choice: CardChoice;
  query: string;
  origin: string;
  mode: "light" | "dark";
}) {
  const [format, setFormat] = useState<Format>("markdown");
  const toast = useToast();
  const absolute = (u: string) => (u.startsWith("http") ? u : `${origin}${u}`);
  const url = absolute(choice.url);
  const link = absolute(choice.link);
  const text =
    format === "markdown"
      ? imageMarkdownOf(url, choice.alt, link, query)
      : format === "html"
        ? markdownOf(url, choice.alt, link, query)
        : link;
  const copy = () =>
    void navigator.clipboard?.writeText(text).then(() => {
      track("card copied", { card: choice.id, what: format });
      toast(`${WORDS[format]} copied`);
    });
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="t-small-m text-ink-2">Embed</span>
        <Segmented<Format>
          label="Embed as"
          value={format}
          onChange={setFormat}
          options={(["markdown", "html", "link"] as const).map((f) => ({
            value: f,
            label: WORDS[f],
          }))}
        />
      </div>
      <pre className="m-0 max-h-48 overflow-auto rounded-lg bg-sunken p-3 t-mono text-[11.5px] leading-[18px] break-all whitespace-pre-wrap text-ink-2">
        {text}
      </pre>
      <div className="flex gap-2">
        <Button variant="primary" icon={Copy} onClick={copy} className="flex-1">
          Copy {WORDS[format]}
        </Button>
        {!choice.svgOnly && (
          <Button icon={Download} href={cardSrc(choice.url, "png", mode, query)} external>
            PNG
          </Button>
        )}
      </div>
      <span className="t-small text-ink-3 text-pretty">
        {format === "html" ? "GitHub shows the dark Card to readers in dark mode. " : ""}Embeds are
        served from a stored copy and refresh every six hours.
      </span>
    </div>
  );
}
