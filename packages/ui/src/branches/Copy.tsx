import { useEffect, useRef, useState } from "react";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Check, Copy } from "lucide-react";
import { copyText } from "../clipboard";
import { ICON } from "../design/tokens";

/** A button that copies a text and says so, to a screen reader too. */
export function CopyButton({ text, label, variant = "ghost" }: { text: string; label: string; variant?: "ghost" | "secondary" }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const press = () => {
    copyText(text).then(
      () => setState("done"),
      () => setState("failed"),
    );
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  return (
    <>
      <IconButton label={state === "done" ? "Copied" : label} tooltip={state === "failed" ? "Select the text and copy it yourself" : state === "done" ? "Copied" : label} variant={variant} size="sm" icon={state === "done" ? <Check size={ICON.sm} aria-hidden /> : <Copy size={ICON.sm} aria-hidden />} onClick={press} />
      <span role="status" className="sr-only">
        {state === "done" ? "Copied to the clipboard" : state === "failed" ? "Could not copy: select the text and copy it yourself" : ""}
      </span>
    </>
  );
}
