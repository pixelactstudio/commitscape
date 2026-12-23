import type { ReactNode } from "react";
import { Logo } from "../components/Logo";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";

/** A page with nothing but what went wrong and the next step, over the outline of a hill. */
export function DeadEnd({
  title,
  words,
  actions,
  note,
  aside,
  logo = true,
}: {
  title: string;
  words: ReactNode;
  actions?: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  logo?: boolean;
}) {
  return (
    <div
      className={cx(
        "flex flex-1 flex-col bg-surface-canvas",
        logo ? "min-h-dvh" : "min-h-full self-stretch",
      )}
    >
      {logo && (
        <header className="px-4 pt-5 sm:px-16 sm:pt-9">
          <Pressable
            href="/"
            className={cx(
              "inline-flex min-h-11 items-center gap-2.5 rounded-sm type-heading-20 text-primary no-underline",
              ringInside,
            )}
          >
            <Logo />
            commitscape
          </Pressable>
        </header>
      )}
      <div className="flex flex-col gap-10 px-4 pt-10 pb-12 sm:px-16 sm:pt-24 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col items-start gap-3 lg:max-w-165">
          <h1 tabIndex={-1} className="type-title-36 text-balance text-primary outline-none">
            {title}
          </h1>
          <div className="type-body-18 text-secondary">{words}</div>
          {actions && <div className="flex flex-wrap items-center gap-3 pt-5">{actions}</div>}
          {note && <p className="pt-5 type-small-13 text-secondary">{note}</p>}
        </div>
        {aside && (
          <div className="flex w-full max-w-110 flex-col items-start gap-3 lg:border-l lg:border-line-default lg:pl-10">
            {aside}
          </div>
        )}
      </div>
      <svg
        viewBox="0 0 1440 140"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="mt-auto block h-35 w-full"
      >
        <path
          d="M0 110C60 104 120 78 180 80C250 82 290 110 360 106C430 102 480 66 560 60C610 56 650 60 690 48C740 34 760 16 800 15C860 14 900 80 960 100C1020 120 1060 108 1150 112C1230 116 1280 130 1440 128"
          fill="none"
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
          className="stroke-line-control"
        />
      </svg>
    </div>
  );
}
