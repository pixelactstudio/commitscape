import type { MouseEvent } from "react";

export type PullLinks = {
  pull: (number: number) => string;
  pullTab: (number: number, tab: "changes" | undefined) => string;
  person: (login: string) => string | undefined;
  file: (path: string) => string | undefined;
  commit: (sha: string) => string | undefined;
  issue: (number: number) => string | undefined;
  github: string;
};

export const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Whether a click asks for a row beside the list: a plain press of the pointer where the side panel has room. */
export function choosesRow(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.detail === 0)
    return false;
  return window.matchMedia("(min-width: 80rem)").matches;
}
