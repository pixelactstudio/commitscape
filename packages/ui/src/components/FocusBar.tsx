import { Crosshair, X } from "lucide-react";
import { useGitOptional } from "../git/source";
import { FOCUSED_SCREENS, focusOf, TITLES, type Go, type Route } from "../route";

/** The Focus the address narrows the screens to, each part with a way to clear it, and whether the screen on view honours it. */
export function FocusBar({ route, go }: { route: Route; go: Go }) {
  const { folder } = focusOf(route);
  const git = useGitOptional();
  if (!folder) return null;
  const shared = !git && route.screen === "commits";
  const honoured = FOCUSED_SCREENS.has(route.screen) && !shared;
  return (
    <div
      role="status"
      aria-label="Focus"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 t-small text-ink-2"
    >
      <Crosshair size={14} aria-hidden className="text-ink-3" />
      <span>Focus</span>
      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-sunken ps-2 pe-1 t-small-m text-ink">
        <span className="mono">{folder}</span>
        <button
          type="button"
          aria-label={`Clear the Focus on ${folder}`}
          onClick={() => go({ folder: undefined }, true)}
          className="plain-button hit grid size-5 place-items-center rounded text-ink-3 hover:text-ink"
        >
          <X size={12} aria-hidden />
        </button>
      </span>
      {shared ? (
        <span className="text-ink-3">
          This Report keeps no file list per commit, so Commits shows the whole repository; Risk
          and the Universe narrow to it.
        </span>
      ) : (
        !honoured && (
          <span className="text-ink-3">
            {TITLES[route.screen]} shows the whole repository; Commits, Risk and the Universe narrow
            to it.
          </span>
        )
      )}
    </div>
  );
}
