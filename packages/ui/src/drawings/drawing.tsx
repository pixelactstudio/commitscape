import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useKeepInside } from "./hooks";

export type Tip = { x: number; y: number; title: string; detail?: string };

export const token = (name: string): string => `var(--${name})`;

/** What the person points at: their own when the caller does not hold it. */
export function useActive<T>(
  active: T | null | undefined,
  onActive: ((value: T | null) => void) | undefined,
): [T | null, (value: T | null) => void] {
  const [own, setOwn] = useState<T | null>(null);
  const set = useCallback(
    (value: T | null) => {
      setOwn(() => value);
      onActive?.(value);
    },
    [onActive],
  );
  return [active === undefined ? own : active, set];
}

/** The width of an element as it resizes, `fallback` before it is measured. */
export function useMeasured(fallback: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

export const prefersStill = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const HOLD_MS = 300;
const SLOP = 8;

export type DrawingProps = {
  label: string;
  width: number;
  height: number;
  text?: ReactNode;
  tip?: Tip | null;
  onPoint?: (x: number, y: number) => void;
  onLeave?: () => void;
  onPick?: () => void;
  onKey?: (key: string) => boolean;
  onDrag?: (dx: number, dy: number) => void;
  onZoom?: (factor: number, x: number, y: number) => void;
  zoomed?: boolean;
  children: ReactNode;
};

/**
 * The shell every drawing stands in: one Tab stop with arrow keys inside, pointer and
 * touch-and-hold that say the same, an optional drag and wheel or pinch to come closer, the words
 * over the pointed part, and the drawing told in words.
 */
export function Drawing(props: DrawingProps) {
  const { label, width, height, text, tip, children, zoomed } = props;
  const svg = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ x: 0, y: 0, moved: false, holding: false, touch: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [touching, setTouching] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  const local = useCallback(
    (clientX: number, clientY: number) => {
      const box = svg.current!.getBoundingClientRect();
      const k = box.width ? width / box.width : 1;
      return { x: (clientX - box.left) * k, y: (clientY - box.top) * k, k };
    },
    [width],
  );

  const stopHold = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopHold, []);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const { onZoom, zoomed: closer } = latest.current;
      if (!onZoom || (!closer && e.deltaY > 0)) return;
      e.preventDefault();
      const at = local(e.clientX, e.clientY);
      onZoom(Math.exp(-e.deltaY * 0.0015), at.x, at.y);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [local]);

  const down = (e: PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const touch = e.pointerType === "touch";
    gesture.current = { x: e.clientX, y: e.clientY, moved: false, holding: false, touch };
    stopHold();
    if (touch && pointers.current.size === 1) {
      const { clientX, clientY } = e;
      timer.current = setTimeout(() => {
        gesture.current.holding = true;
        setTouching(true);
        const at = local(clientX, clientY);
        latest.current.onPoint?.(at.x, at.y);
      }, HOLD_MS);
    }
  };

  const move = (e: PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    const g = gesture.current;
    if (before && pointers.current.size === 2 && props.onZoom) {
      stopHold();
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      const at = local((e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
      if (was > 0) props.onZoom(is / was, at.x, at.y);
      props.onDrag?.(((e.clientX - before.x) / 2) * at.k, ((e.clientY - before.y) / 2) * at.k);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      g.moved = true;
      return;
    }
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > (g.touch ? SLOP : 3)) {
      g.moved = before !== undefined;
      if (!g.holding) stopHold();
    }
    const at = local(e.clientX, e.clientY);
    if (before) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before && g.moved && !g.holding && props.onDrag && (!g.touch || zoomed)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      props.onDrag((e.clientX - before.x) * at.k, (e.clientY - before.y) * at.k);
      return;
    }
    if (!g.touch || g.holding) props.onPoint?.(at.x, at.y);
  };

  const up = (e: PointerEvent) => {
    stopHold();
    const g = gesture.current;
    const known = pointers.current.delete(e.pointerId);
    if (!known) return;
    if (g.holding) {
      setTouching(false);
      props.onLeave?.();
    } else if (!g.moved) {
      const at = local(e.clientX, e.clientY);
      props.onPoint?.(at.x, at.y);
      props.onPick?.();
    }
    g.holding = false;
  };

  const cancel = (e: PointerEvent) => {
    stopHold();
    pointers.current.delete(e.pointerId);
    setTouching(false);
    if (gesture.current.holding) props.onLeave?.();
    gesture.current.holding = false;
  };

  const key = (e: KeyboardEvent) => {
    if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") {
      if (props.onKey?.(e.key)) e.preventDefault();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      props.onPick?.();
    } else if (e.key === "Escape") {
      props.onLeave?.();
    } else if (props.onZoom && (e.key === "+" || e.key === "=" || e.key === "-")) {
      e.preventDefault();
      props.onZoom(e.key === "-" ? 0.8 : 1.25, width / 2, height / 2);
    }
  };

  const kept = useKeepInside();
  const left = tip && tip.x > width / 2;
  const below = tip && tip.y < 72;
  return (
    <div
      role="group"
      aria-roledescription="drawing"
      aria-label={label}
      tabIndex={0}
      onKeyDown={key}
      onBlur={() => props.onLeave?.()}
      className="relative w-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-(--text-primary)"
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        aria-hidden="true"
        focusable="false"
        className="block select-none"
        style={{ touchAction: zoomed ? "none" : "pan-y" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !pointers.current.size) props.onLeave?.();
        }}
        onContextMenu={(e) => {
          if (gesture.current.touch) e.preventDefault();
        }}
      >
        {children}
      </svg>
      {tip ? (
        <div
          ref={kept}
          data-drawing-tip=""
          aria-hidden="true"
          className="border-line-strong bg-surface-raised pointer-events-none absolute z-10 max-w-[min(20rem,calc(100vw-1rem))] rounded-md border px-3 py-2 shadow-md"
          style={{
            left: `${(tip.x / width) * 100}%`,
            top: `${(tip.y / height) * 100}%`,
            transform: `translate(${left ? "calc(-100% - 12px)" : "12px"}, ${
              touching ? "calc(-100% - 48px)" : below ? "12px" : "calc(-100% - 8px)"
            })`,
          }}
        >
          <div className="type-body-14-medium break-words text-primary">{tip.title}</div>
          {tip.detail ? <div className="type-small-13 text-secondary">{tip.detail}</div> : null}
        </div>
      ) : null}
      <div className="sr-only">{text}</div>
      <div aria-live="polite" className="sr-only">
        {tip ? [tip.title, tip.detail].filter(Boolean).join(". ") : ""}
      </div>
    </div>
  );
}
