import type { ReactNode } from "react";

/** The main column of a screen: 1151 wide at most, centred in what is left beside the rail and the panel. */
export function Sheet({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div
      className={["mx-auto flex w-full flex-col", !wide && "max-w-sheet", className]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </div>
  );
}
