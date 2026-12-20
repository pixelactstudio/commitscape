import { createContext, useContext, useRef, useState, type ReactNode } from "react";

export type Show = (e: { clientX: number; clientY: number }, content: ReactNode) => void;

export const TipContext = createContext<{ show: Show; hide: () => void }>({
  show: () => {},
  hide: () => {},
});

export function useTip() {
  const { show, hide } = useContext(TipContext);
  return (content: ReactNode) => ({
    onMouseMove: (e: React.MouseEvent) => show(e, content),
    onMouseLeave: hide,
    onFocus: (e: React.FocusEvent<Element>) => {
      const r = e.currentTarget.getBoundingClientRect();
      show({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, content);
    },
    onBlur: hide,
  });
}

const KEYS: Record<string, "next" | "prev" | "down" | "up" | "first" | "last"> = {
  ArrowRight: "next",
  ArrowLeft: "prev",
  ArrowDown: "down",
  ArrowUp: "up",
  Home: "first",
  End: "last",
};

/** One chart's tooltip: the mark under the pointer, or the one the arrow keys reach once the chart has focus, shows its Tooltip beside it; `at` is the hovered mark, for a band or a highlight. `across` and `down` are how far the arrow keys move in the marks' order. */
export function useChartTip<E extends Element = SVGSVGElement>(
  count: number,
  content: (i: number) => ReactNode,
  {
    across = 1,
    down = 0,
    onPick,
    skip,
  }: {
    across?: number;
    down?: number;
    onPick?: (i: number) => void;
    skip?: (i: number) => boolean;
  } = {},
) {
  const { show, hide } = useContext(TipContext);
  const [at, setAt] = useState<number | null>(null);
  const ref = useRef<E>(null);
  const place = (i: number) => {
    const el = ref.current?.querySelector(`[data-tip="${i}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    show({ clientX: r.right, clientY: r.top + Math.min(r.height / 2, 40) }, content(i));
  };
  const go = (from: number, by: number) => {
    let i = Math.max(0, Math.min(count - 1, from + by));
    while (skip?.(i) && i + Math.sign(by || 1) >= 0 && i + Math.sign(by || 1) < count)
      i += Math.sign(by || 1);
    setAt(i);
    place(i);
  };
  const leave = () => {
    setAt(null);
    hide();
  };
  return {
    at,
    chart: {
      ref,
      tabIndex: count > 0 ? 0 : -1,
      onFocus: (e: React.FocusEvent<E>) => {
        if (e.target === e.currentTarget && e.currentTarget.matches(":focus-visible"))
          go(at ?? 0, 0);
      },
      onBlur: leave,
      onMouseLeave: leave,
      onKeyDown: (e: React.KeyboardEvent<E>) => {
        if ((e.key === "Enter" || e.key === " ") && at !== null && onPick) {
          e.preventDefault();
          onPick(at);
          return;
        }
        if (e.key === "Escape") return leave();
        const k = KEYS[e.key];
        if (!k || count === 0) return;
        e.preventDefault();
        const from = at ?? 0;
        if (k === "first") return go(0, 0);
        if (k === "last") return go(count - 1, 0);
        const by =
          k === "next"
            ? across
            : k === "prev"
              ? -across
              : k === "down"
                ? down || across
                : -(down || across);
        go(from, at === null ? 0 : by);
      },
    },
    mark: (i: number) => ({
      "data-tip": i,
      onMouseMove: (e: React.MouseEvent) => {
        if (at !== i) setAt(i);
        show(e, content(i));
      },
      onClick: onPick ? () => onPick(i) : undefined,
    }),
  };
}
