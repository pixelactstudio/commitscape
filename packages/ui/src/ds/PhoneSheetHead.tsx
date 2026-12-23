import type { ReactNode } from "react";
import { XClose } from "@untitledui/icons";
import { cx } from "./cx";
import { IconButton } from "./IconButton";

/** The head of a sheet on a phone: a handle, its question and the way out. */
export function PhoneSheetHead({
  title,
  onClose,
  titleId,
  className,
}: {
  title: ReactNode;
  onClose: () => void;
  titleId?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-1 pt-2 pr-2 pb-2 pl-4", className)}>
      <span aria-hidden className="mr-2 h-1 w-9 self-center rounded-[2px] bg-line-strong" />
      <div className="flex h-12 items-center gap-2">
        <h2 id={titleId} className="min-w-0 flex-1 truncate type-heading-20 text-primary">
          {title}
        </h2>
        <IconButton icon={XClose} label="Close" size="touch" onClick={onClose} />
      </div>
    </div>
  );
}
