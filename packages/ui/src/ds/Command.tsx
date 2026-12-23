import { useState } from "react";
import { Check, Copy01 } from "@untitledui/icons";
import { copyText } from "../clipboard";
import { cx } from "./cx";
import { IconButton } from "./IconButton";

/** A command to copy and run; it wraps and is never cut. */
export function Command({
  text,
  label = "Copy the command",
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className={cx(
        "flex w-full max-w-105 items-center gap-3 rounded-md border border-line-default bg-surface-sunken py-1.5 pr-1.5 pl-3",
        className,
      )}
    >
      <code className="min-w-0 flex-1 break-all whitespace-pre-wrap type-code-12 text-primary">
        {text}
      </code>
      <IconButton
        size="xs"
        icon={copied ? Check : Copy01}
        label={copied ? "Copied" : label}
        onClick={() =>
          void copyText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      />
    </div>
  );
}
