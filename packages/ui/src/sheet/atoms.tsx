import type { CSSProperties, ReactNode } from "react";
import { Bot, FileCode2, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Face, type FaceSize } from "../components/Face";
import { compact, grouped } from "../format";
import { EntityLink } from "../kit/link";
import type { Target } from "../to";
import { fill, ink, langColour, repoTone, tint, type Mark } from "./tones";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** A tinted label for a state or a category: 20 high, in the mark's tint and ink, or outlined for a neutral fact. */
export function Badge({
  tone,
  outline = false,
  children,
  className,
  title,
}: {
  tone?: Mark;
  outline?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const style: CSSProperties | undefined =
    tone && !outline ? { background: tint(tone), color: ink(tone) } : undefined;
  return (
    <span
      title={title}
      style={style}
      className={cx(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-[7px] t-th whitespace-nowrap",
        outline ? "border border-rule-strong px-1.5 text-ink-2" : !tone && "bg-hover text-ink-2",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A neutral pill with a count, beside the title it counts. */
export function Count({ n, className }: { n: number | string; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex h-[18px] items-center rounded-full bg-hover px-1.5 text-[11px] leading-[14px] font-medium text-ink-3 tabular-nums",
        className,
      )}
    >
      {typeof n === "number" ? grouped(n) : n}
    </span>
  );
}

/** A key on the keyboard. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] items-center rounded-[4px] border border-rule bg-sunken px-[5px] font-mono text-[10.5px] leading-[14px] font-medium text-ink-3">
      {children}
    </kbd>
  );
}

/** A small mark in a value's colour: a square for a category, a dot for a state, a diamond for a release. */
export function Swatch({
  tone,
  shape = "square",
  size = 8,
  colour,
  className,
}: {
  tone?: Mark;
  shape?: "square" | "dot" | "ring" | "line" | "cell" | "diamond" | "hollow" | "dashed";
  size?: number;
  colour?: string;
  className?: string;
}) {
  const c = colour ?? (tone ? fill(tone) : "var(--color-text-disabled)");
  const base: CSSProperties = { width: size, height: size, flex: "none" };
  if (shape === "dot")
    return (
      <span
        aria-hidden
        className={cx("inline-block rounded-full", className)}
        style={{ ...base, background: c }}
      />
    );
  if (shape === "ring")
    return (
      <span
        aria-hidden
        className={cx("inline-block rounded-full", className)}
        style={{ ...base, border: `1.5px solid ${c}` }}
      />
    );
  if (shape === "line")
    return (
      <span
        aria-hidden
        className={cx("inline-block rounded-full", className)}
        style={{ width: size * 2, height: 4, background: c }}
      />
    );
  if (shape === "cell")
    return (
      <span
        aria-hidden
        className={cx("inline-block rounded-[3px]", className)}
        style={{ ...base, background: c }}
      />
    );
  if (shape === "diamond")
    return (
      <span
        aria-hidden
        className={cx("inline-block rotate-45 rounded-[1.5px]", className)}
        style={{ ...base, width: size * 0.8, height: size * 0.8, background: c }}
      />
    );
  if (shape === "hollow")
    return (
      <span
        aria-hidden
        className={cx("inline-block rotate-45 rounded-[1.5px]", className)}
        style={{ ...base, width: size * 0.8, height: size * 0.8, border: `1.5px solid ${c}` }}
      />
    );
  if (shape === "dashed")
    return (
      <span
        aria-hidden
        className={cx("inline-block rounded-[2px]", className)}
        style={{ ...base, border: `1.25px dashed ${c}` }}
      />
    );
  return (
    <span
      aria-hidden
      className={cx("inline-block rounded-[2px]", className)}
      style={{ ...base, background: c }}
    />
  );
}

export type PresenceKind = "active" | "quiet" | "gone";

const PRESENCE_WORD: Record<PresenceKind, string> = {
  active: "Active",
  quiet: "Quiet",
  gone: "Gone",
};

/** A person's Presence: a dot and the word, Active in grey ink, Quiet and Gone in their own ink, with the date of the last commit when it is known. */
export function Presence({
  of,
  since,
  compactWord = false,
}: {
  of: PresenceKind | null | undefined;
  since?: string;
  compactWord?: boolean;
}) {
  if (!of) return <span className="t-small text-ink-3">Bot</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Swatch tone={of} shape="dot" size={6} />
      <span
        className="t-small"
        style={{ color: of === "active" ? "var(--color-text-secondary)" : ink(of) }}
      >
        {PRESENCE_WORD[of]}
        {since && !compactWord && <span className="text-ink-3"> · {since}</span>}
      </span>
    </span>
  );
}

/** A change against an earlier period, always neutral: up is not good and down is not bad. */
export function Delta({
  value,
  unit = "",
  against,
  digits = 0,
}: {
  value: number | null | undefined;
  unit?: string;
  against?: string;
  digits?: number;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const Icon = value > 0 ? TrendingUp : value < 0 ? TrendingDown : Minus;
  const shown = `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}${unit}`;
  return (
    <span className="inline-flex items-center gap-1 t-small-m text-ink-2">
      <Icon size={14} aria-hidden className="text-ink-2" />
      <span className="tabular-nums">{shown}</span>
      {against && <span className="font-normal text-ink-3">{against}</span>}
    </span>
  );
}

/** Lines added and removed, coloured the way every diff is. */
export function Signed({
  added,
  removed,
  short = false,
}: {
  added: number | null | undefined;
  removed: number | null | undefined;
  short?: boolean;
}) {
  const f = (n: number) => (short ? compact(n) : grouped(n));
  return (
    <span className="inline-flex items-baseline gap-1.5 t-small tabular-nums whitespace-nowrap">
      {added !== null && added !== undefined && <span className="text-add">+{f(added)}</span>}
      {removed !== null && removed !== undefined && (
        <span className="text-remove">−{f(removed)}</span>
      )}
    </span>
  );
}

/** One fact on one baseline: its label, its value and what it is measured against. */
export function Fact({
  label,
  value,
  aux,
}: {
  label: ReactNode;
  value: ReactNode;
  aux?: ReactNode;
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="t-small text-ink-3">{label}</span>
      <span className="t-body font-semibold text-ink tabular-nums">{value}</span>
      {aux && <span className="t-small text-ink-3">{aux}</span>}
    </span>
  );
}

/** A number with its unit: the number carries the weight and the unit follows in grey. */
export function Num({
  n,
  unit,
  short = false,
  className,
}: {
  n: number | null | undefined;
  unit?: ReactNode;
  short?: boolean;
  className?: string;
}) {
  if (n === null || n === undefined) return <span className="text-ink-4">–</span>;
  return (
    <span className={cx("tabular-nums whitespace-nowrap", className)}>
      {short ? compact(n) : grouped(n)}
      {unit !== undefined && <span className="font-normal text-ink-3"> {unit}</span>}
    </span>
  );
}

/** A person's photo, or their initials in a grey circle, or a robot for a bot. */
export function Avatar({
  login,
  name,
  size = 20,
  bot = false,
}: {
  login?: string | null;
  name: string;
  size?: FaceSize;
  bot?: boolean;
}) {
  if (bot)
    return (
      <span
        aria-hidden
        className="inline-grid shrink-0 place-items-center rounded-full bg-hover"
        style={{ width: size, height: size }}
      >
        <Bot size={Math.round(size * 0.55)} className="text-ink-3" />
      </span>
    );
  return <Face login={login ?? null} name={name} size={size} decorative />;
}

/** A person in a row: their photo, their name and their meta under it, with a You badge for the viewer. */
export function PersonCell({
  login,
  name,
  meta,
  size = 20,
  you = false,
  bot = false,
  badge,
  href,
}: {
  login?: string | null;
  name: string;
  meta?: ReactNode;
  size?: FaceSize;
  you?: boolean;
  bot?: boolean;
  badge?: ReactNode;
  href?: string;
}) {
  const label = <span className="truncate t-body-m text-ink">{name}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar login={login} name={name} size={size} bot={bot} />
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          {href ? (
            <a href={href} className="min-w-0 truncate no-underline hover:underline">
              {label}
            </a>
          ) : (
            label
          )}
          {you && <Badge tone="brand">You</Badge>}
          {badge}
        </span>
        {meta && <span className="truncate t-small text-ink-3">{meta}</span>}
      </span>
    </span>
  );
}

/** A repository: its colour square, the owner in grey and the name, with its language under it. */
export function RepoCell({
  owner,
  name,
  language,
  href,
  meta,
}: {
  owner: string;
  name: string;
  language?: string | null;
  href?: string;
  meta?: ReactNode;
}) {
  const title = (
    <span className="flex min-w-0 items-center gap-2">
      <Swatch tone={repoTone(`${owner}/${name}`)} size={10} />
      <span className="min-w-0 truncate t-body">
        <span className="text-ink-3">{owner} / </span>
        <span className="font-medium text-ink">{name}</span>
      </span>
    </span>
  );
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {href ? (
        <a href={href} className="min-w-0 no-underline hover:underline">
          {title}
        </a>
      ) : (
        title
      )}
      {(language || meta) && (
        <span className="flex items-center gap-1.5 ps-[18px] t-small text-ink-3">
          {language && <Language name={language} />}
          {meta}
        </span>
      )}
    </span>
  );
}

/** A language with its GitHub colour. */
export function Language({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <Swatch shape="dot" size={8} colour={langColour(name)} />
      {name}
    </span>
  );
}

/** A Commit Scope: the human name of a part of the code, in mono. */
export function ScopeTag({ scope }: { scope: string }) {
  return (
    <span className="inline-flex items-center rounded-[4px] bg-sunken px-1.5 t-mono-m text-ink-2">
      {scope}
    </span>
  );
}

/** A file, shown only where the file is the subject: the icon, its name, and where it lives in grey. Never a path. */
export function FileCell({
  path,
  meta,
  href,
  to,
}: {
  path: string;
  meta?: ReactNode;
  href?: string;
  to?: Target;
}) {
  const name = path.split("/").at(-1) ?? path;
  const folder = path.split("/").slice(-2, -1)[0];
  const text = <span className="truncate t-body-m text-ink">{name}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2" title={path}>
      <FileCode2 size={16} aria-hidden className="shrink-0 text-ink-3" strokeWidth={1.75} />
      {to ? (
        <EntityLink to={to} className="min-w-0 truncate no-underline hover:underline">
          {text}
        </EntityLink>
      ) : href ? (
        <a href={href} className="min-w-0 truncate no-underline hover:underline">
          {text}
        </a>
      ) : (
        text
      )}
      <span className="truncate t-small text-ink-3">{meta ?? (folder ? `${folder} /` : null)}</span>
    </span>
  );
}

/** An Area: the parent folder in grey, then the name. */
export function AreaCell({ path, to }: { path: string; to?: Target }) {
  const parts = path.replace(/\/$/, "").split("/");
  const name = parts.at(-1) || "/";
  const parent = parts.slice(-2, -1)[0];
  const text = <span className="font-medium text-ink">{name}</span>;
  return (
    <span className="block min-w-0 truncate t-body" title={path}>
      {parent && <span className="text-ink-3">{parent} / </span>}
      {to ? (
        <EntityLink to={to} className="no-underline hover:underline">
          {text}
        </EntityLink>
      ) : (
        text
      )}
    </span>
  );
}

/** A category: its square in the value's colour and its name. */
export function CatTag({
  tone,
  colour,
  children,
}: {
  tone?: Mark;
  colour?: string;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
      <Swatch tone={tone} colour={colour} />
      <span className="truncate">{children}</span>
    </span>
  );
}

export type LegendEntry = {
  label: ReactNode;
  tone?: Mark;
  colour?: string;
  shape?: "square" | "dot" | "line" | "dashed" | "diamond" | "hollow" | "ring";
};

/** What a chart's marks mean, for what the chart does not label itself. */
export function Legend({
  items,
  className,
}: {
  items: readonly LegendEntry[];
  className?: string;
}) {
  return (
    <span className={cx("flex flex-wrap items-center gap-x-3.5 gap-y-1", className)}>
      {items.map((e, i) => (
        <span key={i} className="inline-flex items-center gap-1.5 t-small text-ink-2">
          <Swatch tone={e.tone} colour={e.colour} shape={e.shape ?? "square"} />
          {e.label}
        </span>
      ))}
    </span>
  );
}

/** A numbered pin for a Moment above a chart. */
export function Pin({ n }: { n: number }) {
  return (
    <span className="inline-grid size-[18px] shrink-0 place-items-center rounded-full border-[1.25px] border-ink text-[10.5px] leading-none font-semibold text-ink">
      {n}
    </span>
  );
}

export { cx };
