import { useState } from "react";
import { later } from "../../later";
import { Button } from "../Button";
import { PhoneSheetHead } from "../PhoneSheetHead";
import { Popped } from "../Popped";
import { Sheet } from "../Sheet";
import { WindowButton } from "../WindowButton";
import type { WindowMenuProps } from "../WindowMenu";

const WindowMenu = later<WindowMenuProps>(() => import("../WindowMenu").then((m) => m.WindowMenu));

export type WindowControlProps = Omit<WindowMenuProps, "className"> & {
  label: string;
  since?: string;
  /** Fetches what the menu is drawn with, once somebody reaches for the button. */
  onWake?: () => Promise<void>;
};

/** The Window a page is counted over: the button, and the menu it opens, or the sheet on a phone. With one span there is nothing to choose. */
export function WindowControl({ label, since, onWake, ...menu }: WindowControlProps) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  if (menu.spans.length < 2 && !menu.onRange)
    return <WindowButton label={label} since={since} fixed />;
  const pick = (value: string) => {
    menu.onSpan(value);
    setOpen(false);
  };
  return (
    <>
      <span className="max-sm:hidden">
        <Popped
          open={open}
          onOpenChange={setOpen}
          align="end"
          className="z-50 outline-none data-closed:hidden"
          needs={async () => void (await Promise.all([WindowMenu.load(), onWake?.()]))}
          face={<WindowButton label={label} since={since} />}
        >
          {() => <WindowMenu {...menu} onSpan={pick} />}
        </Popped>
      </span>
      <span className="sm:hidden">
        <WindowButton
          label={label}
          data-open={sheet || undefined}
          onClick={() => {
            void onWake?.();
            setSheet(true);
          }}
        />
      </span>
      <Sheet open={sheet} onOpenChange={setSheet} title="Which time?">
        {() => (
          <>
            <PhoneSheetHead title="Which time?" onClose={() => setSheet(false)} />
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4">
              <WindowMenu
                {...menu}
                className="w-full border-0 px-0 shadow-none [&_button]:min-h-13"
              />
              <Button variant="primary" size="lg" full onClick={() => setSheet(false)}>
                Show it
              </Button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
