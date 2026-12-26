import { createContext, useContext } from "react";
import type { Mode } from "./mode";

export const ModeContext = createContext<[Mode, (m: Mode) => void]>(["system", () => {}]);

/** The colour mode chosen, kept in a cookie so the server draws the page in it. */
export function useMode(): [Mode, (m: Mode) => void] {
  return useContext(ModeContext);
}
