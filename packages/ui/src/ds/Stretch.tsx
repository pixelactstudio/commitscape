import { cx } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

/** The link or button that fills its row, so the whole row opens it and other controls still work. */
export function Stretch({ className, ...rest }: PressableProps) {
  return (
    <Pressable
      data-stretch=""
      {...rest}
      className={cx(
        "cursor-pointer text-left no-underline outline-none after:absolute after:inset-0",
        className,
      )}
    />
  );
}
