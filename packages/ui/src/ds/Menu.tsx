import type { KeyboardEvent, ReactElement } from "react";
import { Menu as Root, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import type { Icon } from "./Button";
import { cx } from "./cx";
import { MenuItem } from "./MenuItem";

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

/** What can be done with one thing, behind one button; `null` in the list is a rule between groups. */
export function Menu({
  trigger,
  label,
  items,
  open,
  onOpenChange,
  align = "end",
  className,
}: {
  trigger: ReactElement;
  label: string;
  items: readonly (MenuChoice | null)[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: "start" | "end";
  className?: string;
}) {
  const choose = (choice: MenuChoice) => {
    if (choice.href !== undefined && choice.external)
      window.open(choice.href, "_blank", "noopener,noreferrer");
    else choice.onSelect?.();
    onOpenChange(false);
  };
  const letter = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const choice = items.find(
      (item) => item?.letter && item.letter.toLowerCase() === event.key.toLowerCase(),
    );
    if (!choice || choice.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    choose(choice);
  };
  return (
    <Root open={open} onOpenChange={onOpenChange} modal>
      <MenuTrigger render={trigger} />
      <MenuContent
        aria-label={label}
        onKeyDown={letter}
        align={align}
        sideOffset={6}
        className={cx(
          "z-50 flex w-62 flex-col rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden",
          className,
        )}
      >
        {items.map((item, at) =>
          item === null ? (
            <span key={`rule-${at}`} role="separator" className="my-1 h-px bg-line-default" />
          ) : (
            <Item
              key={item.id}
              value={item.id}
              disabled={item.disabled}
              onSelect={() => choose(item)}
              render={
                <MenuItem
                  label={item.label}
                  icon={item.icon}
                  hint={item.letter?.toUpperCase()}
                  harm={item.harm}
                  disabled={item.disabled}
                  href={item.external ? undefined : item.href}
                />
              }
            />
          ),
        )}
      </MenuContent>
    </Root>
  );
}
