import type { ReactNode } from "react";

/**
 * A picture laid out at a fixed size and scaled to the width it has, by CSS alone. It is a picture:
 * nothing inside it takes focus, and the label says what it shows. `className` sets that size as
 * the unitless `--w` and `--h`, which can differ from one width of the window to another. `later`
 * is the file a picture is read from when the reader comes near it.
 */
export function Fit({
  label,
  className,
  later,
  children,
}: {
  label: string;
  className: string;
  later?: string;
  children?: ReactNode;
}) {
  return (
    <div role="img" aria-label={label} className={`fit ${className}`}>
      <div inert aria-hidden data-later={later}>
        {children}
      </div>
    </div>
  );
}
