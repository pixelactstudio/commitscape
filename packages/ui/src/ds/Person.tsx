import { Code02 } from "@untitledui/icons";
import { Avatar } from "./Avatar";
import { cx, ringInside } from "./cx";
import { Pressable } from "./Pressable";
import { Stretch } from "./Stretch";

export type PersonProps = {
  name: string;
  login?: string | null;
  who?: "somebody" | "you" | "bot";
  size?: 20 | 24 | 32;
  detail?: string;
  href?: string;
  hideName?: boolean;
  /** A long name runs onto more lines instead of being cut. */
  wrap?: boolean;
  stretch?: boolean;
  className?: string;
};

/** A person: their picture and name. You are ringed in your colour and called "You". */
export function Person({
  name,
  login,
  who = "somebody",
  size = 24,
  detail,
  href,
  hideName = false,
  wrap = false,
  stretch = false,
  className,
}: PersonProps) {
  const shown = who === "you" ? "You" : name;
  const picture =
    who === "bot" ? (
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className="grid shrink-0 place-items-center rounded-sm bg-data-track text-secondary"
      >
        <Code02 size={Math.round(size * 0.6)} />
      </span>
    ) : who === "you" ? (
      <Avatar login={login} name={name} size={size - 6} className="m-px ring-2 ring-data-you" />
    ) : (
      <Avatar login={login} name={name} size={size} />
    );
  const body = (
    <>
      {who === "you" ? (
        <span style={{ width: size, height: size }} className="grid shrink-0 place-items-center">
          {picture}
        </span>
      ) : (
        picture
      )}
      <span className={cx("flex min-w-0 flex-col", hideName && "sr-only")}>
        <span
          className={cx(
            wrap ? "break-words text-primary" : "truncate text-primary",
            size === 32 ? "type-body-14-medium" : "type-body-14",
          )}
        >
          {shown}
        </span>
        {detail && size === 32 && (
          <span className="truncate type-small-13 text-tertiary">{detail}</span>
        )}
      </span>
    </>
  );
  const box = cx(
    "inline-flex max-w-full min-w-0 items-center align-middle",
    size < 24 ? "gap-1.5" : "gap-2.5",
    className,
  );
  if (href === undefined)
    return (
      <span className={box} title={shown}>
        {body}
      </span>
    );
  const Link = stretch ? Stretch : Pressable;
  return (
    <Link
      href={href}
      title={shown}
      className={cx(box, "rounded-md no-underline hov:underline", !stretch && ringInside)}
    >
      {body}
    </Link>
  );
}
