import { RefreshCw01, Settings01 } from "@untitledui/icons";
import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { Avatar } from "../Avatar";
import { cx, ringInside } from "../cx";
import { IconButton } from "../IconButton";
import { MenuItem } from "../MenuItem";
import type { AccountModel, ReadModel } from "./model";

/** What was read last and from which commit, with a way to read again; while a Build runs, how far it is. */
export function ReadState({ read }: { read: ReadModel }) {
  return (
    <div className="flex flex-col gap-1 px-2">
      <div className="flex min-h-7 items-center gap-1.5">
        <span
          className={cx(
            "min-w-0 flex-1 truncate type-small-13",
            read.failed ? "text-act" : "text-tertiary",
          )}
          title={read.words}
        >
          {read.words}
        </span>
        {read.sha && (
          <span className="shrink-0 type-code-12 text-tertiary">{read.sha.slice(0, 7)}</span>
        )}
        {read.again && (
          <IconButton
            size="xs"
            icon={RefreshCw01}
            label={read.again.label}
            disabled={read.again.busy}
            onClick={read.again.onClick}
          />
        )}
      </div>
      {typeof read.progress === "number" && (
        <span
          role="progressbar"
          aria-label="Build progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(read.progress)}
          className="block h-1 overflow-hidden rounded-full bg-data-track"
        >
          <span
            className="block h-full bg-data-amount-4"
            style={{ width: `${Math.max(2, Math.min(100, read.progress))}%` }}
          />
        </span>
      )}
    </div>
  );
}

/** The signed-in person at the foot, with what belongs to their account. */
export function AccountRow({ account }: { account: AccountModel }) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Account: ${account.name}`}
        className={cx(
          "flex h-11 w-full cursor-pointer items-center gap-2.5 border-t border-line-default px-2 text-left hov:bg-surface-selected",
          ringInside,
        )}
      >
        <Avatar login={account.login} name={account.name} size={24} />
        <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{account.name}</span>
        <Settings01 size={16} className="shrink-0 text-tertiary" aria-hidden />
      </MenuTrigger>
      <MenuContent
        side="top"
        align="start"
        sideOffset={6}
        className="z-50 flex w-60 flex-col rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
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
