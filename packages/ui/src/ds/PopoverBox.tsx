import type { ReactElement, ReactNode } from "react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";

export type PopoverBoxProps = {
  face: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align: "start" | "center" | "end";
  title?: string;
  className: string;
  children: ReactNode;
};

/** What `Popped` puts behind its button once it is used. */
export function PopoverBox({
  face,
  open,
  onOpenChange,
  align,
  title,
  className,
  children,
}: PopoverBoxProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger render={face} />
      <PopoverContent side="bottom" align={align} sideOffset={6} className={className}>
        {title && (
          <PopoverTitle className="px-1 pt-1 type-small-13 text-secondary">{title}</PopoverTitle>
        )}
        {children}
      </PopoverContent>
    </Popover>
  );
}
