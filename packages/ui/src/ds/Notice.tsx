import type { ReactNode } from "react";
import {
  AlertTriangle,
  ClockRewind,
  CornerDownRight,
  Hourglass01,
  Loading02,
  Lock01,
  WifiOff,
} from "@untitledui/icons";
import type { Icon } from "./Button";
import { cx, ringInside } from "./cx";
import { Pressable } from "./Pressable";

export type NoticeKind =
  | "reading"
  | "partial"
  | "old"
  | "offline"
  | "failed"
  | "private"
  | "renamed";

const LOOK: Record<NoticeKind, { mark: Icon; tone: string }> = {
  reading: { mark: Loading02, tone: "text-watch" },
  partial: { mark: Hourglass01, tone: "text-watch" },
  old: { mark: ClockRewind, tone: "text-tertiary" },
  offline: { mark: WifiOff, tone: "text-tertiary" },
  failed: { mark: AlertTriangle, tone: "text-act" },
  private: { mark: Lock01, tone: "text-tertiary" },
  renamed: { mark: CornerDownRight, tone: "text-tertiary" },
};

export type NoticeAction = { label: string; onClick?: () => void; href?: string };

/** One line across a page about the state of what it shows. */
export function Notice({
  kind,
  children,
  action,
  wrap = false,
  className,
}: {
  kind: NoticeKind;
  children: ReactNode;
  action?: NoticeAction | NoticeAction[] | undefined;
  wrap?: boolean;
  className?: string;
}) {
  const look = LOOK[kind];
  const Mark = look.mark;
  return (
    <div
      role={kind === "failed" ? "alert" : "status"}
      className={cx(
        "flex min-h-11 items-center gap-3 border-b border-line-default bg-surface-sunken px-6 py-1.5",
        className,
      )}
    >
      <Mark size={16} className={cx("shrink-0", look.tone)} aria-hidden />
      <p className={cx("min-w-0 flex-1 type-body-14 text-primary", !wrap && "sm:truncate")}>
        {children}
      </p>
      {[action ?? []].flat().map((a) => (
        <Pressable
          key={a.label}
          href={a.href}
          onClick={a.onClick}
          className={cx(
            "shrink-0 cursor-pointer rounded-sm type-body-14 text-primary hov:underline",
            ringInside,
          )}
        >
          {a.label}
        </Pressable>
      ))}
    </div>
  );
}
