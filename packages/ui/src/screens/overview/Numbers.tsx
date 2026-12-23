import { useRef, type KeyboardEvent } from "react";
import { Metric, PhoneMetric } from "../../ds";
import type { Tab } from "./Drawing";

export type NumberTab = {
  id: Tab;
  label: string;
  short?: string;
  value: string | null;
  change?: string | null;
  none?: string;
  loading?: boolean;
};

/** The four numbers over the drawing, as tabs: the chosen one is what the drawing shows. */
export function Numbers({
  numbers,
  tab,
  onTab,
}: {
  numbers: readonly NumberTab[];
  tab: Tab;
  onTab: (tab: Tab) => void;
}) {
  const wide = useRef<HTMLDivElement>(null);
  const narrow = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = numbers.findIndex((n) => n.id === tab);
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? (at + 1) % numbers.length
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? (at + numbers.length - 1) % numbers.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? numbers.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    onTab(numbers[next]!.id);
    const list = e.currentTarget === wide.current ? wide.current : narrow.current;
    list?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  const tabProps = (n: NumberTab) => ({
    role: "tab",
    "aria-selected": n.id === tab,
    "aria-pressed": undefined,
    tabIndex: n.id === tab ? 0 : -1,
    onClick: () => onTab(n.id),
  });
  return (
    <>
      <div
        ref={wide}
        role="tablist"
        aria-label="What to draw"
        onKeyDown={move}
        className="flex max-sm:hidden"
      >
        {numbers.map((n) => (
          <Metric
            key={n.id}
            {...tabProps(n)}
            label={n.label}
            value={n.value}
            change={n.change}
            current={n.id === tab}
            loading={n.loading}
            none={n.none}
          />
        ))}
      </div>
      <div
        ref={narrow}
        role="tablist"
        aria-label="What to draw"
        onKeyDown={move}
        className="grid grid-cols-2 sm:hidden"
      >
        {numbers.map((n) => (
          <PhoneMetric
            key={n.id}
            {...tabProps(n)}
            label={n.short ?? n.label}
            value={n.loading ? "…" : n.value}
            change={n.change}
            current={n.id === tab}
            none={n.none}
          />
        ))}
      </div>
    </>
  );
}
