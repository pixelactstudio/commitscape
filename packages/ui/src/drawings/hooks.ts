import { animate } from "motion";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

export const FAR = 480;
export const QUICK = 120;
const ARRIVE = "cubic-bezier(0.16, 1, 0.3, 1)";
const CHANGE = [0.65, 0, 0.35, 1] as const;
const HOLD = 300;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const reduced = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The width a drawing has on the page. The server draws it at `fallback`, stretched to its place, so its words show only once it is measured; its height never depends on the measure. */
export function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const watched = useRef<{ el: Element; stop: () => void } | null>(null);
  const [width, setWidth] = useState(fallback);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (el === (watched.current?.el ?? null)) return;
    watched.current?.stop();
    watched.current = null;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.clientWidth);
      if (next === 0) return;
      setWidth(next);
      el.setAttribute("data-measured", "");
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    watched.current = { el, stop: () => observer.disconnect() };
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
  return [ref, width] as const;
}

const EDGE = 8;

/** Moves what floats over a drawing back inside the window, whichever edge it would cross. */
export function useKeepInside() {
  const ref = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.translate = "none";
    const box = el.getBoundingClientRect();
    const past = (start: number, end: number, room: number) =>
      start < EDGE ? EDGE - start : end > room - EDGE ? room - EDGE - end : 0;
    const x = past(box.left, box.right, document.documentElement.clientWidth);
    const y = past(box.top, box.bottom, window.innerHeight);
    el.style.translate = x || y ? `${x}px ${y}px` : "none";
  });
  return ref;
}

const never = () => () => {};

/**
 * Lets every `[data-rise]` part grow from its own ground line, once, when the drawing is put on a
 * page that is already running. A page the server drew, and a page somebody comes back to
 * (`still`), stands there at once.
 */
export function useArrival(ref: RefObject<Element | null>, still?: boolean) {
  const live = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const [fresh] = useState(live);
  useIsoLayoutEffect(() => {
    if (!fresh || still || reduced()) return;
    const parts = ref.current?.querySelectorAll<SVGElement>("[data-rise]") ?? [];
    for (const part of parts) {
      part.style.transformOrigin = `0px ${part.dataset.rise}px`;
      part.animate?.([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
        duration: FAR,
        easing: ARRIVE,
      });
    }
  }, []);
}

/** Numbers that travel to their new values, for another Window. With less movement they jump and the drawing fades in. */
export function useTween(target: readonly number[], ref?: RefObject<Element | null>): number[] {
  const [now, setNow] = useState(() => [...target]);
  const shown = useRef(now);
  const key = target.join(",");
  useEffect(() => {
    const from = shown.current;
    const same = from.length === target.length && from.every((v, i) => v === target[i]);
    if (same) return;
    if (from.length !== target.length || reduced()) {
      shown.current = [...target];
      setNow(shown.current);
      ref?.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], QUICK);
      return;
    }
    const run = animate(0, 1, {
      duration: FAR / 1000,
      ease: [...CHANGE],
      onUpdate: (t) => {
        shown.current = target.map((v, i) => from[i]! + (v - from[i]!) * t);
        setNow(shown.current);
      },
    });
    return () => run.stop();
  }, [key]);
  return now.length === target.length ? now : [...target];
}

export type Arrow = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End";

const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

export type PointerOptions<T> = {
  hit: (x: number, y: number) => T | null;
  step?: (from: T | null, key: Arrow, shift: boolean) => T | null;
  active?: T | null | undefined;
  onHover?: ((target: T | null) => void) | undefined;
  onSelect?: ((target: T) => void) | undefined;
  onBrush?: ((fromX: number, toX: number) => void) | undefined;
};

/**
 * What a drawing does under the pointer, a finger held down and the arrow keys. The same for all:
 * the part that is named stays in `current`, and `active` from outside lights it the same way.
 */
export function usePointer<T>(o: PointerOptions<T>) {
  const [own, setOwn] = useState<T | null>(null);
  const [touch, setTouch] = useState(false);
  const [brush, setBrush] = useState<readonly [number, number] | null>(null);
  const last = useRef("null");
  const down = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  const held = useRef(false);
  const dragged = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const { onHover } = o;
  const show = useCallback(
    (next: T | null) => {
      const key = JSON.stringify(next);
      if (key === last.current) return;
      last.current = key;
      setOwn(next);
      onHover?.(next);
    },
    [onHover],
  );

  useEffect(() => () => clearTimeout(timer.current), []);
  const attach = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const keep = (e: TouchEvent) => {
      if (held.current) e.preventDefault();
    };
    el.addEventListener("touchmove", keep, { passive: false });
    return () => el.removeEventListener("touchmove", keep);
  }, []);

  const at = (e: PointerEvent<HTMLElement> | MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top] as const;
  };
  const release = () => {
    clearTimeout(timer.current);
    down.current = null;
    setBrush(null);
    if (held.current) {
      held.current = false;
      setTouch(false);
      show(null);
    }
  };

  const handlers = {
    ref: attach,
    onPointerDown(e: PointerEvent<HTMLElement>) {
      const [x, y] = at(e);
      const isTouch = e.pointerType === "touch";
      down.current = { x, y, touch: isTouch };
      dragged.current = false;
      if (!isTouch) return;
      timer.current = setTimeout(() => {
        held.current = true;
        dragged.current = true;
        setTouch(true);
        show(o.hit(x, y));
      }, HOLD);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const [x, y] = at(e);
      const start = down.current;
      if (start?.touch) {
        if (held.current) show(o.hit(x, y));
        else if (Math.hypot(x - start.x, y - start.y) > 8) clearTimeout(timer.current);
        return;
      }
      if (start && o.onBrush && Math.abs(x - start.x) > 6) {
        if (!dragged.current) e.currentTarget.setPointerCapture?.(e.pointerId);
        dragged.current = true;
        setBrush([start.x, x]);
      }
      show(o.hit(x, y));
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const [x] = at(e);
      const start = down.current;
      if (start && !start.touch && dragged.current) o.onBrush?.(start.x, x);
      release();
    },
    onPointerCancel: release,
    onPointerLeave(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== "touch") show(null);
    },
    onClick(e: MouseEvent<HTMLElement>) {
      if (dragged.current) return;
      const target = o.hit(...at(e));
      if (target !== null) o.onSelect?.(target);
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const current = own ?? o.active ?? null;
      if (ARROWS.has(e.key) && o.step) {
        e.preventDefault();
        show(o.step(current, e.key as Arrow, e.shiftKey));
      } else if ((e.key === "Enter" || e.key === " ") && current !== null) {
        e.preventDefault();
        o.onSelect?.(current);
      } else if (e.key === "Escape" && own !== null) {
        e.preventDefault();
        show(null);
      }
    },
    onBlur() {
      show(null);
    },
  };

  return { current: own ?? o.active ?? null, touch, brush, handlers };
}
