import { useEffect, useState } from "react";
import { styleQuery, type CardStyle } from "@commitscape/ui";
import type { CardChoice, StudioState } from "./types";

function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** The studio's state and what can be done to it: pick a Card, change its theme or the page it is shown on. */
export function useStudio(
  choices: CardChoice[],
  state: StudioState,
  onChange: (next: StudioState) => void,
) {
  const query = useSettled(styleQuery(state.style), 220);
  const at = Math.max(
    0,
    choices.findIndex((c) => c.id === state.card),
  );
  return {
    choice: choices[at],
    query,
    set: (style: Partial<CardStyle>) => onChange({ ...state, style: { ...state.style, ...style } }),
    pick: (card: string) => onChange({ ...state, card }),
    mode: (mode: "light" | "dark") => onChange({ ...state, mode }),
  };
}
