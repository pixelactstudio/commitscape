import type { ReactElement } from "react";
import { later } from "../later";
import type { Icon } from "./Button";
import { Waking } from "./Waking";

export type MenuChoice = {
  id: string;
  label: string;
  icon?: Icon;
  /** A letter that does this while the menu is open. */
  letter?: string;
  harm?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  href?: string;
  external?: boolean;
};

export type MenuProps = {
  trigger: ReactElement;
  label: string;
  items: readonly (MenuChoice | null)[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: "start" | "end";
  className?: string;
};

const MenuPopup = later<MenuProps>(() => import("./MenuPopup").then((m) => m.MenuPopup));

/** What can be done with one thing, behind one button; `null` in the list is a rule between groups. */
export function Menu({ trigger, open, ...rest }: MenuProps) {
  return (
    <Waking has="menu" face={trigger} load={MenuPopup.load} open={open}>
      {(face, put) => <MenuPopup {...rest} trigger={face} open={open && put} />}
    </Waking>
  );
}
