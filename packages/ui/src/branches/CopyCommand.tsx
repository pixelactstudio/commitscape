import { useState } from "react";
import { Check, Copy01 } from "@untitledui/icons";
import { copyText } from "../clipboard";
import { Button } from "../ds/Button";

/** A button that copies a command and says so. */
export function CopyCommand({
  command,
  label,
  primary,
  full,
}: {
  command: string;
  label: string;
  primary?: boolean;
  full?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Button
        variant={primary ? "primary" : "secondary"}
        size={full ? "lg" : "sm"}
        full={full}
        icon={copied ? Check : Copy01}
        onClick={() =>
          void copyText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? "Copied" : label}
      </Button>
      <span role="status" className="sr-only">
        {copied ? "The command is on the clipboard" : ""}
      </span>
    </>
  );
}
