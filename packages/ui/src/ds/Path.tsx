import { cx } from "./cx";

/** A file's address: the folder gives way before the name does. */
export function Path({ path, className }: { path: string; className?: string }) {
  const cut = path.lastIndexOf("/") + 1;
  return (
    <span className={cx("flex min-w-0 type-body-14", className)} title={path}>
      {cut > 0 && (
        <span className="min-w-0 shrink-[999] truncate text-tertiary">{path.slice(0, cut)}</span>
      )}
      <span className="min-w-0 truncate text-primary">{path.slice(cut)}</span>
    </span>
  );
}
