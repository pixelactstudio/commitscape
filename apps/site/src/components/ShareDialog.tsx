import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { useRouteContext } from "@tanstack/react-router";
import { Share, X } from "lucide-react";
import { CARD_COLOURS, copyText, optionsQuery, type CardColour } from "@commitscape/ui";
import { Button, Choice, Swatch } from "@commitscape/ui/ds";
import { track } from "#/lib/analytics";
import { cardSrc, imageMarkdownOf, markdownOf } from "#/lib/markdown";
import { useToast } from "#/lib/toast";

/** One Card someone can share; its url and link are addresses on the Site, without the origin. */
export type CardChoice = {
  id: string;
  title: string;
  about: string;
  url: string;
  width: number;
  height: number;
  link: string;
  share: string;
  alt: string;
  group?: string;
  svgOnly?: boolean;
};

type Format = "markdown" | "html" | "link";

const WORDS: Record<Format, string> = { markdown: "Markdown", html: "HTML", link: "Link" };

/** A Share button that opens the Card over the page at its real size, with its colours and the ways to embed it; on a phone it fills the screen. */
export function ShareButton({
  choices,
  origin,
  label = "Share",
  title = "Share a Card",
  variant = "secondary",
  trigger,
}: {
  choices: CardChoice[];
  origin: string;
  label?: string;
  title?: string;
  variant?: "primary" | "secondary";
  trigger?: (open: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (choices.length === 0) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => setOpen(o)}>
      {trigger ? (
        trigger(() => setOpen(true))
      ) : (
        <Button variant={variant} icon={Share} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <DialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim) transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent className="fixed inset-0 z-(--z-overlay) m-auto flex h-dvh w-full flex-col overflow-hidden bg-surface-sheet shadow-overlay outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 sm:h-[min(760px,92dvh)] sm:w-[min(980px,94vw)] sm:rounded-xl">
        <div className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-line-default px-4 sm:px-6">
          <DialogTitle className="m-0 truncate type-heading-16 text-primary">{title}</DialogTitle>
          <DialogClose
            aria-label="Close"
            className="plain-button focus-ring grid size-8 shrink-0 place-items-center max-sm:size-11 rounded-md text-secondary hover:bg-surface-hover"
          >
            <X size={18} aria-hidden />
          </DialogClose>
        </div>
        {open && <Inside choices={choices} origin={origin} />}
      </DialogContent>
    </Dialog>
  );
}

function Inside({ choices, origin }: { choices: CardChoice[]; origin: string }) {
  const { mode } = useRouteContext({ from: "__root__" });
  const [id, setId] = useState(choices[0]!.id);
  const [theme, setTheme] = useState<"light" | "dark">(mode === "dark" ? "dark" : "light");
  const [colour, setColour] = useState<CardColour>("land");
  const [format, setFormat] = useState<Format>("markdown");
  const toast = useToast();
  const choice = choices.find((c) => c.id === id) ?? choices[0]!;
  const style = choice.svgOnly ? "" : optionsQuery({ colour, photo: true, narrow: false });
  const absolute = (u: string) => (u.startsWith("http") ? u : `${origin}${u}`);
  const url = absolute(choice.url);
  const link = absolute(choice.link);
  const text =
    format === "markdown"
      ? imageMarkdownOf(url, choice.alt, link, style)
      : format === "html"
        ? markdownOf(url, choice.alt, link, style)
        : link;
  const copy = () =>
    void copyText(text).then(
      () => {
        track("card copied", { card: choice.id, what: format });
        toast(`${WORDS[format]} copied`);
      },
      () => toast("Your browser did not allow copying", "error"),
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-heading-16 text-primary">{choice.title}</span>
            <span className="type-small-13 text-secondary">{choice.about}</span>
          </span>
          <Choice
            label="Page"
            value={theme}
            onChange={setTheme}
            options={[
              { value: "light", label: "Light page" },
              { value: "dark", label: "Dark page" },
            ]}
          />
        </div>
        <div className="grid min-h-65 place-items-center rounded-lg bg-surface-sunken p-4">
          <img
            key={choice.id}
            src={cardSrc(choice.url, "svg", theme, style)}
            alt={`${choice.alt}, ${theme}`}
            width={choice.width}
            height={choice.height}
            className="h-auto max-w-full"
          />
        </div>
        {choices.length > 1 && (
          <div role="group" aria-label="Cards" className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <Button
                key={c.id}
                aria-pressed={c.id === choice.id}
                onClick={() => setId(c.id)}
                className={c.id === choice.id ? "border-primary bg-surface-selected" : undefined}
              >
                {c.title}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className="flex w-full shrink-0 flex-col gap-4 border-t border-line-default p-4 sm:p-6 lg:w-85 lg:overflow-y-auto lg:border-t-0 lg:border-l">
        <Choice<Format>
          label="Embed as"
          value={format}
          onChange={setFormat}
          options={(["markdown", "html", "link"] as const).map((f) => ({
            value: f,
            label: WORDS[f],
          }))}
          className="self-start"
        />
        <pre className="m-0 max-h-48 overflow-auto rounded-md bg-surface-sunken p-3 type-code-12 break-all whitespace-pre-wrap text-primary">
          {text}
        </pre>
        <div className="flex gap-2">
          <Button variant="primary" onClick={copy} className="flex-1">
            Copy {WORDS[format]}
          </Button>
          {!choice.svgOnly && (
            <Button href={cardSrc(choice.url, "png", theme, style)} download>
              PNG
            </Button>
          )}
        </div>
        {!choice.svgOnly && (
          <>
            <hr className="border-t border-line-default" />
            <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
              {CARD_COLOURS.map((c) => (
                <Swatch key={c} ramp={c} chosen={c === colour} onClick={() => setColour(c)} />
              ))}
            </div>
          </>
        )}
        <span className="type-small-13 text-tertiary">
          {format === "html" ? "GitHub shows the dark Card to readers in dark mode. " : ""}A Card is
          drawn again after six hours.
        </span>
      </div>
    </div>
  );
}
