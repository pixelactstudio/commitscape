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
import { DEFAULT_STYLE } from "@commitscape/ui";
import { Button, RuleH, Segmented } from "@commitscape/ui/sheet";
import { Embed } from "#/components/studio/Embed";
import { Gallery } from "#/components/studio/Gallery";
import { Preview } from "#/components/studio/Preview";
import { Theme } from "#/components/studio/Theme";
import type { CardChoice, StudioState } from "#/components/studio/types";
import { useStudio } from "#/components/studio/useStudio";

/** A Share button that opens the Card over the page at its real size, with its theme and the ways to embed it; on a phone it fills the screen. */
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
  const { mode } = useRouteContext({ from: "__root__" });
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<StudioState>({
    card: choices[0]?.id ?? "",
    style: DEFAULT_STYLE,
    mode: mode === "dark" ? "dark" : "light",
  });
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
      <DialogContent className="fixed inset-0 z-(--z-overlay) m-auto flex h-dvh w-full flex-col overflow-hidden bg-canvas shadow-overlay outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 sm:h-[min(820px,92dvh)] sm:w-[min(1080px,94vw)] sm:rounded-[14px]">
        <div className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-rule px-4 sm:px-6">
          <DialogTitle className="m-0 truncate t-h1 text-ink">{title}</DialogTitle>
          <DialogClose
            aria-label="Close"
            className="plain-button focus-ring grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-hover"
          >
            <X size={18} aria-hidden />
          </DialogClose>
        </div>
        {open && <Inside choices={choices} state={state} onChange={setState} origin={origin} />}
      </DialogContent>
    </Dialog>
  );
}

function Inside({
  choices,
  state,
  onChange,
  origin,
}: {
  choices: CardChoice[];
  state: StudioState;
  onChange: (next: StudioState) => void;
  origin: string;
}) {
  const s = useStudio(choices, state, onChange);
  if (!s.choice) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:p-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex min-w-0 flex-col">
            <span className="t-h2 text-ink">{s.choice.title}</span>
            <span className="t-small text-ink-2">{s.choice.about}</span>
          </span>
          <Segmented
            label="Page"
            value={state.mode}
            onChange={s.mode}
            options={[
              { value: "light", label: "Light page" },
              { value: "dark", label: "Dark page" },
            ]}
          />
        </div>
        <Preview choice={s.choice} mode={state.mode} query={s.query} className="sm:min-h-[340px]" />
        {choices.length > 1 && (
          <Gallery
            choices={choices}
            value={s.choice.id}
            query={s.query}
            mode={state.mode}
            onPick={s.pick}
            columns={2}
          />
        )}
      </div>
      <div className="hidden w-px shrink-0 bg-rule lg:block" />
      <div className="flex w-full shrink-0 flex-col gap-5 border-t border-rule p-4 sm:p-6 lg:w-[360px] lg:overflow-y-auto lg:border-t-0">
        <Embed choice={s.choice} query={s.query} origin={origin} mode={state.mode} />
        <RuleH />
        <Theme style={state.style} mode={state.mode} set={s.set} />
      </div>
    </div>
  );
}
