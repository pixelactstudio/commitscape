import type { Params, People } from "@commitscape/data";
import { useLazyData } from "../data";

/** Whether a Window holds one person only, so comparisons between people have nothing to say. */
export function useSolo(asked: Params): boolean {
  const people = useLazyData<People>("/api/people", {
    window: asked.window,
    from: asked.from,
    to: asked.to,
  });
  return people.data !== null && people.data.people.length <= 1;
}
