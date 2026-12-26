import type { ReactNode } from "react";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { cx } from "./cx";

const SHEET =
  "fixed inset-x-0 bottom-0 z-50 flex max-h-[calc(100dvh-4rem)] flex-col rounded-t-xl border border-b-0 border-line-strong bg-surface-raised shadow-pop outline-none data-closed:hidden";
const VEIL = "fixed inset-0 z-50 bg-surface-canvas/80";

export type SheetBoxProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  className?: string;
  children: ReactNode;
};

/** What `Sheet` puts over the page once it opens. */
export function SheetBox({ open, onOpenChange, title, className, children }: SheetBoxProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} driver="pointer">
      <DrawerBackdrop className={cx(VEIL, className)} />
      <DrawerContent className={cx(SHEET, className)}>
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
