import { useState } from "react";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Button } from "../Button";
import { PhoneSheetHead } from "../PhoneSheetHead";
import { WindowButton } from "../WindowButton";
import { WindowMenu, type WindowMenuProps } from "../WindowMenu";
import { SHEET, VEIL } from "./PhoneNav";

export type WindowControlProps = Omit<WindowMenuProps, "className"> & {
  label: string;
  since?: string;
};

/** The Window a page is counted over: the button, and the menu it opens, or the sheet on a phone. With one span there is nothing to choose. */
export function WindowControl({ label, since, ...menu }: WindowControlProps) {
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
        <Popover open={open} onOpenChange={setOpen} modal>
          <PopoverTrigger render={<WindowButton label={label} since={since} />} />
          <PopoverContent
            align="end"
            sideOffset={6}
            className="z-50 outline-none data-closed:hidden"
          >
            <WindowMenu {...menu} onSpan={pick} />
          </PopoverContent>
        </Popover>
      </span>
      <span className="sm:hidden">
        <WindowButton label={label} data-open={sheet || undefined} onClick={() => setSheet(true)} />
      </span>
      <Drawer open={sheet} onOpenChange={setSheet} driver="pointer">
        <DrawerBackdrop className={VEIL} />
        <DrawerContent className={SHEET}>
          <DrawerTitle className="sr-only">Which time?</DrawerTitle>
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
        </DrawerContent>
      </Drawer>
    </>
  );
}
