import type { ReactNode } from "react";
import { cx } from "./cx";

/** One thing about a repository or a person that does not need a chart. Stands in a `<dl>`. */
export function Fact({
  name,
  value,
  detail,
  large = false,
  className,
}: {
  name: string;
  value: ReactNode;
  detail?: ReactNode;
  large?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-3", className)}>
      <dt className={cx("w-24 shrink-0 text-secondary", large ? "type-body-16" : "type-body-14")}>
        {name}
      </dt>
      <dd className="flex min-w-0 flex-1 flex-col">
        <span className={cx("text-primary", large ? "type-body-16" : "type-body-14")}>{value}</span>
        {detail !== undefined && (
          <span className={cx("text-tertiary", large ? "type-body-14" : "type-small-13")}>
            {detail}
          </span>
        )}
      </dd>
    </div>
  );
}
