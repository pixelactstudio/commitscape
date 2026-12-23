import { Check, Minus } from "@untitledui/icons";
import { cx } from "../ds/cx";

const POINTS = [
  {
    given: true,
    title: "Your name, your photo, your email, your public work",
    detail: "So that your commits can be shown to you in blue.",
  },
  {
    given: false,
    title: "Nothing private",
    detail: "You choose private repositories later, one by one, on GitHub.",
  },
  {
    given: false,
    title: "No right to change anything",
    detail: "commitscape can only read.",
  },
];

/** What signing in with GitHub hands over, and what it never does. */
export function HandsOver({ className }: { className?: string }) {
  return (
    <ul className={cx("flex list-none flex-col gap-4", className)}>
      {POINTS.map((p) => {
        const Mark = p.given ? Check : Minus;
        return (
          <li key={p.title} className="flex items-start gap-3 lg:gap-3.5">
            <span className="flex h-6 shrink-0 items-center">
              <Mark
                size={16}
                className={cx("max-lg:size-4.5", p.given ? "text-primary" : "text-tertiary")}
                aria-hidden
              />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="type-body-16-medium text-primary">{p.title}</span>
              <span className="type-body-14 text-secondary">{p.detail}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
