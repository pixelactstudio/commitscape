import { cx, ringInside } from "./cx";
import { Pressable } from "./Pressable";

/** For somebody who came by a link and has no account: what this is, under the name. */
export function WhatIsThis({ href, className }: { href: string; className?: string }) {
  return (
    <div className={cx("flex flex-col gap-1.5 px-2 pt-0.5 pb-2.5", className)}>
      <p className="type-small-13 text-secondary">
        What happened in a repository, drawn from its history. Free and open source.
      </p>
      <Pressable
        href={href}
        className={cx(
          "self-start rounded-sm type-small-13 text-primary no-underline hov:underline",
          ringInside,
        )}
      >
        What is commitscape?
      </Pressable>
    </div>
  );
}
