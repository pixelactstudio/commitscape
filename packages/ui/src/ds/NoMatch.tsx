import type { ReactNode } from "react";
import { ChevronRight } from "@untitledui/icons";
import { Button } from "./Button";
import { cx, ringInside } from "./cx";
import { Pressable } from "./Pressable";

/** A list its filter left empty: what was looked for, and the ways on. */
export function NoMatch({
  title,
  reason,
  onClear,
  elsewhere,
  className,
}: {
  title: ReactNode;
  reason: ReactNode;
  onClear: () => void;
  elsewhere?: { label: string; href: string };
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-4 px-6 py-10", className)}>
      <div className="flex flex-col gap-1">
        <h3 className="type-heading-16 text-primary">{title}</h3>
        <p className="type-body-14 text-secondary">{reason}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={onClear}>Take the filter off</Button>
        {elsewhere && (
          <Pressable
            href={elsewhere.href}
            className={cx(
              "flex items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline",
              ringInside,
            )}
          >
            {elsewhere.label}
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        )}
      </div>
    </div>
  );
}
