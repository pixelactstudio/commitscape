import type { ReactNode } from "react";

export function Sheet({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-10 bg-surface-canvas p-12">{children}</div>;
}

export function Specimen({
  title,
  note,
  wide = false,
  children,
}: {
  title: string;
  note?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="type-heading-16 text-primary">{title}</h2>
        {note && <p className="max-w-190 type-body-14 text-secondary">{note}</p>}
      </div>
      <div
        className={
          wide
            ? "flex flex-col gap-4 rounded-lg border border-line-default bg-surface-sheet p-6"
            : "flex flex-wrap items-start gap-6 rounded-lg border border-line-default bg-surface-sheet p-6"
        }
      >
        {children}
      </div>
    </section>
  );
}
