import type { ReactNode } from "react";

export function Frame({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-start gap-x-10 gap-y-9 p-8">{children}</div>;
}

export function Cell({
  name,
  width = 400,
  children,
}: {
  name: string;
  width?: number;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3" style={{ width }}>
      <span className="type-small-13-medium">{name}</span>
      {children}
    </div>
  );
}
