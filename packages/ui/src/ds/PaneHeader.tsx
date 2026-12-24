import type { ReactNode } from "react";
import { ChevronRight } from "@untitledui/icons";
import { cx, ringInside } from "./cx";
import { Pressable } from "./Pressable";

export type PaneHeaderProps = {
  title: ReactNode;
  note?: ReactNode;
  lead?: boolean;
  as?: "h1" | "h2" | "h3";
  id?: string;
  link?: { label: string; href: string };
  children?: ReactNode;
  className?: string;
};

/** The finding first, then one line that says what is drawn. Lead is the one leading finding of a page. */
export function PaneHeader({
  title,
  note,
  lead = false,
  as: Heading = "h2",
  id,
  link,
  children,
  className,
}: PaneHeaderProps) {
  return (
    <div className={cx("flex items-start gap-4", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Heading
          id={id}
          className={cx(
            "text-balance text-primary",
            lead ? "type-heading-20" : "type-heading-16 max-sm:type-heading-20",
          )}
        >
          {title}
        </Heading>
        {note !== undefined && (
          <p
            className={cx(
              "text-secondary",
              lead ? "type-body-14 max-sm:type-small-13" : "type-small-13",
            )}
          >
            {note}
          </p>
        )}
      </div>
      {link && (
        <Pressable
          href={link.href}
          className={cx(
            "flex shrink-0 items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:h-11 max-sm:type-body-16-medium",
            lead ? "h-6.5" : "h-5.5",
            ringInside,
          )}
        >
          {link.label}
          <ChevronRight size={16} className="text-tertiary" aria-hidden />
        </Pressable>
      )}
      {children}
    </div>
  );
}
