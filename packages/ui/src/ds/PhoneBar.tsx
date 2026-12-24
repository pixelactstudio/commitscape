import type { ReactNode, Ref } from "react";
import { ChevronDown, ChevronSelectorVertical, HomeLine, SearchMd } from "@untitledui/icons";
import type { Icon } from "./Button";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

function Cell({
  icon: Mark,
  label,
  current = false,
  badge,
  ...rest
}: PressableProps & { icon: Icon; label: string; current?: boolean; badge?: number | null }) {
  return (
    <Pressable
      aria-label={badge ? `${label}, ${badge} waiting` : label}
      aria-current={current ? "page" : undefined}
      {...rest}
      className={cx(
        "relative grid size-13 shrink-0 cursor-pointer place-items-center rounded-xl no-underline",
        current ? "bg-surface-current text-primary" : "text-secondary",
        ringInside,
      )}
    >
      <Mark size={24} aria-hidden />
      {!!badge && (
        <span
          aria-hidden
          className="absolute top-0.75 left-7 flex h-5 min-w-5 items-center justify-center rounded-full bg-action-fill px-1.5 type-body-14-medium text-inverse"
        >
          {badge}
        </span>
      )}
    </Pressable>
  );
}

export type PhoneBarProps = {
  place: string;
  page: ReactNode;
  lead?: ReactNode;
  open?: boolean;
  onOpen: () => void;
  home?: { href?: string; onClick?: () => void; current?: boolean; waiting?: number | null } | null;
  onSearch: () => void;
  openRef?: Ref<HTMLButtonElement>;
  className?: string;
  "data-preview"?: string;
};

/** The only frame on a phone, at the foot: Home with what waits, where you are, and Search. */
export function PhoneBar({
  place,
  page,
  lead,
  open = false,
  onOpen,
  home,
  onSearch,
  openRef,
  className,
  "data-preview": preview,
}: PhoneBarProps) {
  const Arrow = open ? ChevronDown : ChevronSelectorVertical;
  return (
    <nav
      aria-label="Pages"
      className={cx(
        "flex h-19 w-full items-center gap-2 border-t border-line-default bg-surface-canvas px-3",
        className,
      )}
    >
      {home && (
        <Cell
          icon={HomeLine}
          label="Home"
          href={home.href}
          onClick={home.onClick}
          current={home.current}
          badge={home.waiting}
        />
      )}
      <button
        type="button"
        ref={openRef}
        aria-expanded={open}
        data-preview={preview}
        onClick={onOpen}
        className={cx(
          "flex h-13 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl border bg-surface-sheet pr-3.5 pl-2.5 text-left",
          open ? "border-primary shadow-[0_0_0_1px_var(--text-primary)]" : "border-line-strong",
          ringInside,
        )}
      >
        {lead}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate type-body-14 text-secondary">{place}</span>{" "}
          <span className="truncate type-body-16-medium text-primary">{page}</span>
          <span className="sr-only">. All pages</span>
        </span>
        <Arrow size={20} className="shrink-0 text-secondary" aria-hidden />
      </button>
      <Cell icon={SearchMd} label="Search" onClick={onSearch} />
    </nav>
  );
}
