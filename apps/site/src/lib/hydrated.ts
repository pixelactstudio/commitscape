import { useSyncExternalStore } from "react";
import { useLoaderData } from "@tanstack/react-router";

const nothing = () => () => {};

/** False while the server's page is being hydrated, true after. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    nothing,
    () => true,
    () => false,
  );
}

/** Whether the sidebar's own answers may be drawn: the server had them before it sent the page, or the page is hydrated. One that came between the two would differ from the picture the server drew. */
export function usePlaced(): boolean {
  const placed = useLoaderData({ from: "__root__", select: (d) => d.placed });
  return useHydrated() || placed;
}
