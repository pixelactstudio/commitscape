import type { CSSProperties, ReactNode } from "react";

/**
 * A picture drawn at a fixed size and scaled to the width it has, by CSS alone. It is a picture:
 * nothing inside it takes focus, and the label says what it shows. `--crop-w`, set through
 * `className`, shows only that much of its width, from the left.
 */
export function Fit({
  width,
  height,
  label,
  className,
  children,
}: {
  width: number;
  height: number;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={className ? `fit ${className}` : "fit"}
      style={{ "--w": width, "--h": height } as CSSProperties}
    >
      <div inert aria-hidden style={{ height }}>
        {children}
      </div>
    </div>
  );
}
