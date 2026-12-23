import type { KeyHelp } from "./keyboard";
import { Modal } from "./Modal";
import { Shortcut } from "./Shortcut";

/** The keys, over any page. */
export function KeysDialog({
  open,
  onOpenChange,
  keys,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  keys: readonly KeyHelp[];
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="The keys"
      reason="The same everywhere. None of them is needed: all of it can be reached with Tab."
    >
      <dl className="flex flex-col">
        {keys.map((entry) => (
          <div
            key={entry.words}
            className="flex min-h-11 items-center gap-3 border-t border-line-subtle first:border-t-0"
          >
            <dt className="flex w-24 shrink-0 gap-1">
              {entry.keys.map((key) => (
                <Shortcut key={key} className="h-6.5 min-w-6.5 px-1.5">
                  {key}
                </Shortcut>
              ))}
            </dt>
            <dd className="min-w-0 flex-1 type-body-14 text-primary">{entry.words}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
