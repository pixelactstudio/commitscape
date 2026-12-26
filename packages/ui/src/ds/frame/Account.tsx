import { RefreshCw01, Settings01 } from "@untitledui/icons";
import { later } from "../../later";
import { Avatar } from "../Avatar";
import { cx, ringInside } from "../cx";
import { IconButton } from "../IconButton";
import { readAgo, useNow } from "../now";
import { Waking } from "../Waking";
import type { AccountMenuProps } from "./AccountMenu";
import type { AccountModel, ReadModel } from "./model";

const AccountMenu = later<AccountMenuProps>(() =>
  import("./AccountMenu").then((m) => m.AccountMenu),
);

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
    <Waking
      has="menu"
      load={AccountMenu.load}
      face={
        <button
          type="button"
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
        </button>
      }
    >
      {(face) => <AccountMenu account={account} phone={phone} face={face} />}
    </Waking>
  );
}
