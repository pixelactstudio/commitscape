import { RefreshCw01, Settings01 } from "@untitledui/icons";
import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { Avatar } from "../Avatar";
import { cx, ringInside } from "../cx";
import { IconButton } from "../IconButton";
import { MenuItem } from "../MenuItem";
import { readAgo, useNow } from "../now";
import type { AccountModel, ReadModel } from "./model";

/** What was read last and from which commit, with a way to read again; while a Build runs, how far it is. */
export function ReadState({ read }: { read: ReadModel }) {
  const now = useNow();
  const words = read.at == null ? read.words : `${read.words} ${readAgo(now, read.at)}`;
  return (
    <div className="flex flex-col gap-1 px-2">
      <div className="flex min-h-7 items-center gap-1.5">
        <span
          className={cx(
            "min-w-0 flex-1 truncate type-small-13",
            read.failed ? "text-act" : "text-tertiary",
          )}
          title={words}
        >
          {words}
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
            className="max-sm:size-11"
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
export function AccountRow({ account, phone = false }: { account: AccountModel; phone?: boolean }) {
  return (
    <Menu modal>
      <MenuTrigger
        className={cx(
          "flex w-full shrink-0 cursor-pointer items-center border-t border-line-default text-left hov:bg-surface-selected",
          phone ? "h-16 gap-3 px-4" : "h-11 gap-2.5 px-2",
          ringInside,
        )}
      >
        <Avatar login={account.login} name={account.name} size={phone ? 32 : 24} />
        <span
          className={cx(
            "min-w-0 flex-1 truncate text-primary",
            phone ? "type-body-16" : "type-body-14",
          )}
        >
          {account.name}
        </span>
        <Settings01 size={phone ? 20 : 16} className="shrink-0 text-tertiary" aria-hidden />
      </MenuTrigger>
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
