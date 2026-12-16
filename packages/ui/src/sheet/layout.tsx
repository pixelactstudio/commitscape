import { Children, isValidElement, type CSSProperties, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { Count, cx } from "./atoms";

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
    <div className={cx("mx-auto flex w-full flex-col", !wide && "max-w-sheet", className)}>
      {children}
    </div>
  );
}

/** A full-width hairline between sections. */
export function RuleH({ className }: { className?: string }) {
  return <div role="presentation" className={cx("h-px w-full shrink-0 bg-rule", className)} />;
}

/** A hairline between columns of a section. */
export function RuleV({ className }: { className?: string }) {
  return (
    <div
      role="presentation"
      className={cx("hidden w-px shrink-0 self-stretch bg-rule lg:block", className)}
    />
  );
}

/** A section of a screen: padding 32 by 36, holding one block or columns split by rules. A rule follows it unless it is the last. */
export function Section({
  children,
  className,
  id,
  label,
  last = false,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  label?: string;
  last?: boolean;
}) {
  return (
    <>
      <section
        id={id}
        aria-label={label}
        className={cx(
          "flex w-full flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row",
          className,
        )}
      >
        {children}
      </section>
      {!last && <RuleH />}
    </>
  );
}

/** A column inside a section; `w` fixes its width on wide screens, else it takes what is left. */
export function Col({
  children,
  w,
  className,
}: {
  children: ReactNode;
  w?: number;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col gap-5",
        !w && "flex-1 lg:min-w-[240px]",
        w ? "max-w-full lg:shrink lg:basis-(--col-w)" : false,
        className,
      )}
      style={w ? ({ "--col-w": `${w}px` } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

/** Columns with a rule between each two. */
export function Columns({ children, className }: { children: ReactNode; className?: string }) {
  const kids = Children.toArray(children).filter(Boolean);
  return (
    <div className={cx("flex w-full flex-col gap-10 lg:flex-row", className)}>
      {kids.map((k, i) => (
        <span key={isValidElement(k) && k.key !== null ? k.key : i} className="contents">
          {i > 0 && <RuleV />}
          {k}
        </span>
      ))}
    </div>
  );
}

/** A section's head: the title and its control share one 26 px line, and one line under both says what is counted. */
export function SecHead({
  title,
  sub,
  right,
  count,
  level = 2,
  id,
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  count?: number | string;
  level?: 2 | 3;
  id?: string;
}) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="flex w-full flex-col gap-0.5">
      <div className="flex min-h-[26px] w-full flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="flex min-w-0 items-center gap-2">
          <H id={id} className="m-0 t-h2 text-ink">
            {title}
          </H>
          {count !== undefined && <Count n={count} />}
        </span>
        {right && <span className="flex items-center gap-2">{right}</span>}
      </div>
      {sub && <p className="m-0 t-small text-ink-2 text-pretty">{sub}</p>}
    </div>
  );
}

export type LedgerRowSpec = {
  label: ReactNode;
  value: ReactNode;
  aux?: ReactNode;
  explain?: string;
};

/** The figures that open a screen: a label with a purple square, the one hero figure, a delta, then the rows that are the chart's other views. */
export function Ledger({
  label,
  figure,
  below,
  rows,
  className,
}: {
  label: ReactNode;
  figure: ReactNode;
  below?: ReactNode;
  rows: readonly LedgerRowSpec[];
  className?: string;
}) {
  return (
    <div
      className={cx("flex w-full shrink-0 flex-col justify-between gap-5 lg:w-ledger", className)}
    >
      <div className="flex flex-col gap-1.5">
        <span className="flex h-[26px] items-center gap-1.5 t-body-m text-ink-2">
          <span aria-hidden className="size-2 rounded-[2px] bg-data" />
          {label}
        </span>
        <span className="t-figure-xl text-ink">{figure}</span>
        {below && <span className="flex min-h-4 items-center">{below}</span>}
      </div>
      <dl className="m-0 flex flex-col">
        {rows.map((r, i) => (
          <div
            key={i}
            className="flex h-[38px] items-center justify-between gap-3 border-t border-rule"
          >
            <dt className="flex items-center gap-1.5 t-body text-ink-2">
              {r.label}
              {r.explain && (
                <span title={r.explain} className="inline-flex text-ink-4">
                  <Eye size={13} aria-hidden />
                  <span className="sr-only">{r.explain}</span>
                </span>
              )}
            </dt>
            <dd className="m-0 flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="t-body font-semibold text-ink tabular-nums">{r.value}</span>
              {r.aux && <span className="t-small text-ink-3">{r.aux}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A screen's hero: the Ledger beside the one hero chart, sharing top and bottom, the chart ending in a footer row on the Ledger's last row. */
export function Hero({
  ledger,
  head,
  chart,
  foot,
  footRight,
  last = false,
}: {
  ledger: ReactNode;
  head?: ReactNode;
  chart: ReactNode;
  foot?: ReactNode;
  footRight?: ReactNode;
  last?: boolean;
}) {
  return (
    <Section last={last} className="lg:items-stretch">
      {ledger}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="flex flex-col gap-4">
          {head}
          <div className="min-w-0">{chart}</div>
        </div>
        {(foot || footRight) && (
          <div className="flex flex-col">
            <RuleH />
            <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-x-6 gap-y-1">
              <span className="flex flex-wrap items-center gap-x-5 gap-y-1">{foot}</span>
              <span className="flex items-center gap-3">{footRight}</span>
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

/** A table's head row: 28 high, labels in grey. */
export function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex h-7 w-full items-center gap-4 px-2 t-th text-ink-3", className)}>
      {children}
    </div>
  );
}

/** A table row: 44 high (36 when small), 8 px side padding so a highlight can fill, tinted when it is yours. */
export function Tr({
  children,
  small = false,
  you = false,
  href,
  onClick,
  className,
  selected,
}: {
  children: ReactNode;
  small?: boolean;
  you?: boolean;
  href?: string;
  onClick?: () => void;
  className?: string;
  selected?: boolean;
}) {
  const cls = cx(
    "flex w-full items-center gap-4 px-2 text-start",
    small ? "min-h-9" : "min-h-11",
    you && "bg-brand-50",
    selected && "bg-sunken",
    (href || onClick) && "row-hover cursor-pointer rounded-md no-underline text-inherit",
    className,
  );
  if (href)
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cx("plain-button", cls)}>
        {children}
      </button>
    );
  return <div className={cls}>{children}</div>;
}

/** Rows with a rule between each two only: none above the first, none under the last. */
export function Rows({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <div
      role={label ? "list" : undefined}
      aria-label={label}
      className={cx("flex w-full flex-col [&>*+*]:border-t [&>*+*]:border-rule", className)}
    >
      {label
        ? Children.toArray(children).map((child, i) =>
            isValidElement<{ role?: string }>(child) && child.props.role === "listitem" ? (
              child
            ) : (
              <div
                role="listitem"
                key={isValidElement(child) && child.key !== null ? child.key : i}
                className="flex w-full flex-col"
              >
                {child}
              </div>
            ),
          )
        : children}
    </div>
  );
}

/** A cell with a fixed width, numbers right-aligned. */
export function Cell({
  children,
  w,
  num = false,
  className,
  grow = false,
}: {
  children?: ReactNode;
  w?: number;
  num?: boolean;
  className?: string;
  grow?: boolean;
}) {
  return (
    <span
      className={cx(
        "flex min-w-0 items-center",
        num && "justify-end text-end tabular-nums",
        grow && "flex-1",
        className,
      )}
      style={w ? { width: w, flexShrink: 0 } : undefined}
    >
      {children}
    </span>
  );
}

/** A label and its value on one 36 px line. */
export function Kv({ label, value, aux }: { label: ReactNode; value: ReactNode; aux?: ReactNode }) {
  return (
    <div className="flex h-9 w-full items-center justify-between gap-3">
      <span className="shrink-0 t-body text-ink-2">{label}</span>
      <span className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
        <span className="min-w-0 truncate t-body font-medium text-ink tabular-nums">{value}</span>
        {aux && <span className="shrink-0 t-small text-ink-3">{aux}</span>}
      </span>
    </div>
  );
}

/** A group's header inside a list, on a sunken strip. */
export function GroupHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex h-9 w-full items-center justify-between gap-2 rounded-md bg-sunken px-2">
      <span className="flex items-center gap-2 t-small-m text-ink">{children}</span>
      {right && <span className="flex items-center gap-2 t-small text-ink-3">{right}</span>}
    </div>
  );
}

/** A reading: a figure with its label under it. */
export function Reading({
  label,
  value,
  aux,
}: {
  label: ReactNode;
  value: ReactNode;
  aux?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="t-figure-m text-ink">{value}</span>
      <span className="t-small text-ink-3">
        {label}
        {aux && <span className="text-ink-4"> · {aux}</span>}
      </span>
    </div>
  );
}
