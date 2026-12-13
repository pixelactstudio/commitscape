import type { CSSProperties, ReactNode } from "react";
import { lookOf, PRESETS, type CardStyle, type PresetId } from "@commitscape/ui";
import { cx } from "@commitscape/ui/sheet";

type Props = { style: CardStyle; mode: "light" | "dark"; set: (s: Partial<CardStyle>) => void };

function Group({
  label,
  value,
  children,
}: {
  label: string;
  value?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="t-small-m text-ink-2">{label}</span>
        {value && <span className="truncate t-small text-ink-3">{value}</span>}
      </div>
      {children}
    </div>
  );
}

function Tile({
  on,
  label,
  onPick,
  style,
  children,
}: {
  on: boolean;
  label: string;
  onPick: () => void;
  style: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onPick}
      className="plain-button focus-ring group flex min-w-0 flex-col items-center gap-1.5"
    >
      <span
        className={cx(
          "relative grid h-7 w-full place-items-center overflow-hidden rounded-lg border transition-shadow",
          on ? "border-ink ring-1 ring-ink" : "border-rule group-hover:border-rule-strong",
        )}
        style={style}
      >
        {children}
      </span>
      <span className={cx("max-w-full truncate t-small", on ? "text-ink" : "text-ink-3")}>
        {label}
      </span>
    </button>
  );
}

/** A Card's theme, each drawn the way it will look on the Card. */
export function Theme({ style, mode, set }: Props) {
  return (
    <div className="flex flex-col gap-5">
      <Group label="Theme">
        <div className="grid grid-cols-4 gap-x-3 gap-y-3 sm:grid-cols-6">
          {(Object.keys(PRESETS) as PresetId[]).map((id) => {
            const look = lookOf(mode, { preset: id, accent: null, background: null, corner: null });
            return (
              <Tile
                key={id}
                on={style.preset === id}
                label={PRESETS[id].label}
                onPick={() => set({ preset: id, accent: null, background: null })}
                style={{ background: look.t.bg }}
              >
                <span
                  aria-hidden
                  className="h-1.5 w-5 rounded-full"
                  style={{ background: look.t.accent }}
                />
              </Tile>
            );
          })}
        </div>
      </Group>
    </div>
  );
}
