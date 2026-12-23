import type { ReactNode } from "react";
import { cx } from "./cx";

/** One thing about a repository or a person that does not need a chart. Stands in a `<dl>`. */
export function Fact({
  name,
  value,
  detail,
  className,
}: {
  name: string;
  value: ReactNode;
  detail?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-3", className)}>
      <dt className="w-24 shrink-0 type-body-14 text-secondary">{name}</dt>
      <dd className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-14 text-primary">{value}</span>
        {detail !== undefined && <span className="type-small-13 text-tertiary">{detail}</span>}
      </dd>
    </div>
  );
}
