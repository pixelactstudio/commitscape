import { Building07, ChevronSelectorVertical } from "@untitledui/icons";
import { Avatar } from "./Avatar";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";
import { RepositoryTile } from "./RepositoryTile";

export type SwitcherProps = Omit<PressableProps, "name"> & {
  kind: "repository" | "you" | "organisation";
  name: string;
  owner?: string;
  weeks?: readonly number[] | null;
  login?: string | null;
  "data-preview"?: string;
};

/** Says whose pages these are and opens the list to change it. */
export function Switcher({
  kind,
  name,
  owner,
  weeks = null,
  login,
  className,
  ...rest
}: SwitcherProps) {
  const above = kind === "repository" ? owner : kind === "you" ? "Your pages" : "Organisation";
  return (
    <Pressable
      title={kind === "repository" ? `${owner}/${name}` : name}
      {...rest}
      className={cx(
        "flex h-13 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border border-line-default bg-surface-current pr-2 pl-2.5 text-left no-underline",
        "hov:bg-surface-hover opened:border-primary",
        ringInside,
        className,
      )}
    >
      {kind === "repository" ? (
        <RepositoryTile weeks={weeks} />
      ) : kind === "you" ? (
        <Avatar login={login} name={name} size={28} />
      ) : (
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-data-amount-2 text-primary">
          <Building07 size={16} aria-hidden />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate type-small-13 text-tertiary">{above}</span>
        <span className="truncate type-body-14-medium text-primary">{name}</span>
      </span>
      <ChevronSelectorVertical size={16} className="shrink-0 text-tertiary" aria-hidden />
    </Pressable>
  );
}
