import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type PageBarSlots = { tabs: HTMLElement | null; actions: HTMLElement | null };

export const PageBarContext = createContext<PageBarSlots>({ tabs: null, actions: null });

/** Puts a page's own views and actions into the page bar above it: the views after its name, the actions before the Window. */
export function PageBarParts({ tabs, actions }: { tabs?: ReactNode; actions?: ReactNode }) {
  const slots = useContext(PageBarContext);
  return (
    <>
      {tabs && slots.tabs && createPortal(tabs, slots.tabs)}
      {actions && slots.actions && createPortal(actions, slots.actions)}
    </>
  );
}
