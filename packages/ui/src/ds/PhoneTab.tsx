import { short } from "../format";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type PhoneTabProps = Omit<PressableProps, "children"> & {
  label: string;
  current?: boolean;
  count?: number | null;
};

/** What a page can show on a phone, in one line that goes sideways under the finger. */
export function PhoneTab({ label, current = false, count, className, ...rest }: PhoneTabProps) {
  return (
    <Pressable
      aria-current={current ? "page" : undefined}
      {...rest}
      className={cx(
        "flex h-12 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-0.5 whitespace-nowrap no-underline",
        current ? "border-primary" : "border-transparent",
        ringInside,
        className,
      )}
    >
      <span
        className={current ? "type-body-16-medium text-primary" : "type-body-16 text-secondary"}
      >
        {label}
      </span>
      {count !== undefined && count !== null && (
        <span className="type-body-14 text-secondary">{short(count)}</span>
      )}
    </Pressable>
  );
}
