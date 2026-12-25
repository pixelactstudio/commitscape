import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Tells a field what was typed into it before the page's code ran, which nothing had heard and the next draw would take away. The ref goes on what holds the input. */
export function useTypedAhead(
  value: string,
  onChange: (value: string) => void,
): RefObject<HTMLSpanElement | null> {
  const around = useRef<HTMLSpanElement>(null);
  const first = useRef({ value, onChange, typed: value });
  useLayoutEffect(() => {
    first.current.typed = around.current?.querySelector("input")?.value ?? first.current.value;
  }, []);
  useEffect(() => {
    const { value: drawn, onChange: tell, typed } = first.current;
    if (typed !== drawn) tell(typed);
  }, []);
  return around;
}
