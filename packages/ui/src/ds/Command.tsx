import { useState } from "react";
import { Check, Copy01 } from "@untitledui/icons";
import { copyText } from "../clipboard";
import { cx } from "./cx";
import { IconButton } from "./IconButton";

/** A command to copy and run; it wraps and is never cut, or stands on one line that is cut where the copy holds all of it. */
export function Command({
  text,
  label = "Copy the command",
  oneLine = false,
  className,
}: {
  text: string;
  label?: string;
  oneLine?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className={cx(
        "flex w-full items-center gap-3 rounded-md border border-line-default bg-surface-sunken py-1.5 pr-1.5 pl-3",
        !oneLine && "max-w-105",
        className,
      )}
    >
      <code
        className={cx(
          "min-w-0 flex-1 type-code-12 text-primary",
          oneLine ? "truncate" : "break-all whitespace-pre-wrap",
        )}
      >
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
