import { useState } from "react";
import { cx, ringInside } from "../ds/cx";
import { Modal } from "../ds/Modal";
import { RepositoryTile } from "../ds/RepositoryTile";
import { Shortcut } from "../ds/Shortcut";
import { openedWords } from "./words";

export type Pinned = {
  id: string;
  name: string;
  weeks: readonly number[] | null;
  viewedAt: number | null;
};

/** Six are pinned already: which one makes room, the one opened longest ago offered first. */
export function PinSeventhDialog({
  wanted,
  pinned,
  now,
  busy,
  onUnpin,
  onClose,
}: {
  wanted: string | null;
  pinned: readonly Pinned[];
  now: number;
  busy?: boolean;
  onUnpin: (id: string) => void;
  onClose: () => void;
}) {
  const oldest = [...pinned].sort((a, b) => (a.viewedAt ?? 0) - (b.viewedAt ?? 0))[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const picked = pinned.find((p) => p.id === chosen) ?? oldest;
  return (
    <Modal
      open={wanted !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Six are pinned already"
      reason={`Which one makes room for ${wanted ?? "it"}?`}
      cancel
      main={{
        label: picked ? `Unpin ${picked.name}` : "Unpin",
        disabled: !picked,
        loading: busy,
        onClick: () => picked && onUnpin(picked.id),
      }}
    >
      <ul aria-label="The six" className="flex flex-col">
        {[...pinned]
          .sort((a, b) => (b.viewedAt ?? 0) - (a.viewedAt ?? 0))
          .map((p) => {
            const on = p.id === picked?.id;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  data-autofocus={on ? "" : undefined}
                  aria-pressed={on}
                  onClick={() => setChosen(p.id)}
                  onFocus={() => setChosen(p.id)}
                  className={cx(
                    "flex h-11 w-full cursor-pointer items-center gap-3 rounded-md px-2.5 text-left",
                    on ? "bg-surface-selected" : "hover:bg-surface-hover",
                    ringInside,
                  )}
                >
                  <RepositoryTile weeks={p.weeks} />
                  <span
                    className={cx(
                      "min-w-0 flex-1 truncate text-primary",
                      on ? "type-body-14-medium" : "type-body-14",
                    )}
                  >
                    {p.name}
                  </span>
                  <span className="shrink-0 type-small-13 text-secondary">
                    {openedWords(p.viewedAt, now)}
                  </span>
                  <span aria-hidden className={cx(!on && "invisible", "max-sm:hidden")}>
                    <Shortcut>Enter</Shortcut>
                  </span>
                </button>
              </li>
            );
          })}
      </ul>
    </Modal>
  );
}
