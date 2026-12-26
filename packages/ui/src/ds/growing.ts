import { useEffect, useRef, useState } from "react";
import { useAwake } from "./awake";

export const ROWS_FIRST = 24;

const STEP = 12;
const AHEAD = { asleep: 400, awake: 1200 };

/** How many more rows reach a place on the page, when the rows not drawn yet hold their room open from `top` on. */
export function rowsUntil(place: number, room: { top: number; height: number }, rest: number) {
  const row = room.height / rest || 1;
  return Math.min(rest, Math.max(STEP, Math.ceil((place - room.top) / row)));
}

/** How many rows of a long list to draw: those a first view shows, more before the reader comes to the end of them, at least `wanted`, and all of them for a search in the page or for paper. `room` goes on an element after the rows that is as high as the `rest` of them. */
export function useGrowing(total: number, wanted = 0) {
  const awake = useAwake();
  const [drawn, setDrawn] = useState(ROWS_FIRST);
  const room = useRef<HTMLDivElement>(null);
  if (wanted > drawn) setDrawn(wanted);
  const count = Math.min(total, Math.max(drawn, wanted));
  const rest = total - count;
  useEffect(() => {
    if (rest <= 0) return;
    const all = () => setDrawn(total);
    if (!room.current || typeof IntersectionObserver === "undefined") return all();
    const ahead = awake ? AHEAD.awake : AHEAD.asleep;
    const watch = new IntersectionObserver(
      ([seen]) => {
        if (seen?.isIntersecting)
          setDrawn(count + rowsUntil(window.innerHeight + ahead, seen.boundingClientRect, rest));
      },
      { rootMargin: `${ahead}px 0px` },
    );
    watch.observe(room.current);
    const find = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") all();
    };
    window.addEventListener("keydown", find);
    window.addEventListener("beforeprint", all);
    return () => {
      watch.disconnect();
      window.removeEventListener("keydown", find);
      window.removeEventListener("beforeprint", all);
    };
  }, [awake, count, rest, total]);
  return { count, rest, room };
}
