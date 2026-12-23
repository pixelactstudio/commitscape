import { cx } from "./cx";

/** A file's address: the folder gives way before the name does. */
export function Path({
  path,
  strong = false,
  className,
}: {
  path: string;
  strong?: boolean;
  className?: string;
}) {
  const cut = path.lastIndexOf("/", path.length - 2) + 1;
  return (
    <span className={cx("flex min-w-0 type-body-14", className)} title={path}>
      {cut > 0 && (
        <span className="min-w-0 shrink-[999] truncate text-tertiary">{path.slice(0, cut)}</span>
      )}
      <span className={cx("min-w-0 truncate text-primary", strong && "type-body-14-medium")}>
        {path.slice(cut)}
      </span>
    </span>
  );
}
