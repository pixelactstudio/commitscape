import type { KeyboardEvent } from "react";
import { Menu as Root, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { cx } from "./cx";
import type { MenuChoice, MenuProps } from "./Menu";
import { MenuItem } from "./MenuItem";

/** What `Menu` puts behind its button once it is used. */
export function MenuPopup({
  trigger,
  label,
  items,
  open,
  onOpenChange,
  align = "end",
  className,
}: MenuProps) {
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
