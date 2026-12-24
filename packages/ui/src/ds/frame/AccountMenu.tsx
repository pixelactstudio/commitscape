import type { ReactElement } from "react";
import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { MenuItem } from "../MenuItem";
import type { AccountModel } from "./model";

export type AccountMenuProps = { account: AccountModel; phone: boolean; face: ReactElement };

/** What `AccountRow` puts behind its button once it is used. */
export function AccountMenu({ account, phone, face }: AccountMenuProps) {
  return (
    <Menu modal>
      <MenuTrigger render={face} />
      <MenuContent
        side="top"
        align={phone ? "end" : "start"}
        sideOffset={6}
        className="z-60 flex w-60 flex-col rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
      >
        {account.items.map((item) => (
          <Item
            key={item.id}
            value={item.id}
            onSelect={item.onSelect}
            render={
              <MenuItem icon={item.icon} label={item.label} harm={item.harm} href={item.href} />
            }
          />
        ))}
      </MenuContent>
    </Menu>
  );
}
