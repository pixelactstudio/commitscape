import type { ReactElement } from "react";
import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { MenuItem } from "./MenuItem";

export type PickBoxProps = {
  face: ReactElement;
  align: "start" | "end";
  className: string;
  itemClassName?: string;
  options: readonly { value: string; label: string }[];
  /** Said in place of the choices while there are none. */
  none?: string;
  onPick: (value: string) => void;
};

/** What `PickMenu` puts behind its button once it is used. */
export function PickBox({
  face,
  align,
  className,
  itemClassName,
  options,
  none,
  onPick,
}: PickBoxProps) {
  return (
    <Menu modal>
      <MenuTrigger render={face} />
      <MenuContent side="bottom" align={align} sideOffset={6} className={className}>
        {options.length === 0 && none && (
          <span className="px-2.5 py-2 type-small-13 text-secondary">{none}</span>
        )}
        {options.map((o) => (
          <Item
            key={o.value}
            value={o.value}
            onSelect={() => onPick(o.value)}
            render={<MenuItem label={o.label} className={itemClassName} />}
          />
        ))}
      </MenuContent>
    </Menu>
  );
}
