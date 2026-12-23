import { useCallback } from "react";
import { useNotify } from "@commitscape/ui/ds";

/** Shows a short confirmation at the bottom of the window. */
export function useToast() {
  const notify = useNotify();
  return useCallback(
    (text: string, type: "info" | "error" = "info") =>
      notify({ text, kind: type === "error" ? "failed" : "done" }),
    [notify],
  );
}
