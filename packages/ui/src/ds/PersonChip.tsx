import { Avatar } from "./Avatar";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type PersonChipProps = Omit<PressableProps, "name"> & {
  name: string;
  login?: string | null;
  short?: string;
  face?: boolean;
  current?: boolean;
  "data-preview"?: string;
};

/** One person to pick from a row of them; without a face, the choice of nobody. */
export function PersonChip({
  name,
  login,
  short,
  face = true,
  current = false,
  className,
  ...rest
}: PersonChipProps) {
  return (
    <Pressable
      aria-pressed={rest.href === undefined ? current : undefined}
      aria-current={rest.href !== undefined && current ? "true" : undefined}
      {...rest}
      className={cx(
        "inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.75 rounded-full border no-underline",
        face ? "pr-2.5 pl-1.25" : "px-3",
        current
          ? "border-primary bg-surface-selected"
          : "border-line-strong bg-surface-sheet hov:bg-surface-hover",
        ringInside,
        className,
      )}
    >
      {face && (
        <Avatar
          login={login}
          name={name}
          size={20}
          className={short ? "max-sm:size-7.5!" : undefined}
        />
      )}
      <span
        className={cx(
          "max-w-40 truncate text-primary",
          current
            ? "type-body-14-medium max-sm:type-body-16-medium"
            : "type-body-14 max-sm:type-body-16",
        )}
      >
        {short ? (
          <>
            <span className="max-sm:hidden">{name}</span>
            <span className="sm:hidden">{short}</span>
          </>
        ) : (
          name
        )}
      </span>
    </Pressable>
  );
}
