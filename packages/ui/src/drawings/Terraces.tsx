import { memo, useMemo } from "react";
import { grouped } from "../format";
import { Drawing, token, useActive, useMeasured } from "./drawing";
import { inside } from "./land-curves";
import {
  terraceLayout,
  type TerraceBlock,
  type TerraceLayout,
  type TerracePackage,
} from "./terraces-geometry";

export type TerracesProps = {
  packages: readonly TerracePackage[];
  label: string;
  width?: number;
  active?: string | null;
  onActive?: (name: string | null) => void;
  onSelect?: (name: string) => void;
  describe?: (pack: TerracePackage) => { title: string; detail?: string };
};

const LIFT = 9;

const keyOf = (packages: readonly TerracePackage[], index: number): string =>
  packages[index]!.name || `#${index}`;

const Ground = memo(function Ground({ layout }: { layout: TerraceLayout }) {
  return (
    <>
      {layout.ground.map((g, i) => (
        <path key={i} d={g.d} fill={token(g.tone)} />
      ))}
      <path d={layout.edges} fill="none" stroke={token("line-control")} />
    </>
  );
});

const Blocks = memo(function Blocks({ layout }: { layout: TerraceLayout }) {
  return (
    <>
      {layout.ops.map((o, i) => (
        <path key={i} d={o.d} fill={token(o.tone)} />
      ))}
    </>
  );
});

function Lifted({ block }: { block: TerraceBlock }) {
  return (
    <g style={{ transform: `translateY(-${LIFT}px)` }} className="motion-reduce:!transform-none">
      <path d={block.side} fill={token(block.tone)} />
      <path d={block.side} fill={token("data-shade-far")} />
      <path d={block.front} fill={token(block.tone)} />
      <path d={block.front} fill={token("data-shade-near")} />
      <path d={block.top} fill={token(block.tone)} stroke={token("text-primary")} />
    </g>
  );
}

/** The small block of a terrace's key: one tone, tall for what needs somebody. */
export function TerraceSwatch({ tone, tall = false }: { tone: string; tall?: boolean }) {
  const h = tall ? 8 : 4;
  const front = `M0 13V${13 - h}h8V13Z`;
  const side = `M8 13V${13 - h}l3 -3v${h}Z`;
  return (
    <svg width="11" height="13" viewBox="0 0 11 13" aria-hidden className="shrink-0">
      <path d={`M0 13V${13 - h}l3 -3h8v${h}l-3 3Z`} fill={token(tone)} />
      <path d={front} fill={token("data-shade-near")} />
      <path d={side} fill={token("data-shade-far")} />
    </svg>
  );
}

const byLevel = (p: TerracePackage, days: number): string => {
  if (days) return `${p.name}, ${grouped(days)} days behind`;
  return p.level === "latest" ? `${p.name}, on the latest` : p.name;
};

/**
 * How far behind the packages are, a step down for every kind of version further behind. A block is
 * a package; what needs somebody is taller, in front, with its name. Arrows walk a step and between
 * steps.
 */
export function Terraces(props: TerracesProps) {
  const { packages, label, onSelect } = props;
  const [ref, width] = useMeasured(props.width ?? 1200);
  const layout = useMemo(() => terraceLayout(packages, { width }), [packages, width]);
  const [active, setActive] = useActive(props.active, props.onActive);
  const block =
    active === null ? undefined : layout.blocks.find((b) => keyOf(packages, b.index) === active);
  const describe =
    props.describe ??
    ((p: TerracePackage) => ({
      title: p.name,
      ...(p.days
        ? { detail: `${grouped(p.days)} days behind the latest` }
        : p.level === "latest"
          ? { detail: "On the latest" }
          : {}),
    }));

  const steps = useMemo(() => {
    const out: TerraceBlock[][] = layout.steps.map(() => []);
    for (const b of layout.blocks) {
      out[layout.steps.findIndex((s) => s.level === packages[b.index]!.level)]!.push(b);
    }
    for (const list of out) list.sort((a, b) => a.mid - b.mid || b.foot - a.foot);
    return out;
  }, [layout, packages]);

  const point = (b: TerraceBlock | undefined) => setActive(b ? keyOf(packages, b.index) : null);

  const move = (key: string): boolean => {
    if (!layout.blocks.length) return false;
    if (!block) {
      point(steps.find((s) => s.length)?.[0]);
      return true;
    }
    const step = steps.findIndex((s) => s.includes(block));
    const at = steps[step]!.indexOf(block);
    const last = steps[step]!.length - 1;
    if (key === "Home" || key === "End") {
      point(steps[step]![key === "Home" ? 0 : last]);
    } else if (key === "ArrowLeft" || key === "ArrowRight") {
      point(steps[step]![Math.max(0, Math.min(last, at + (key === "ArrowLeft" ? -1 : 1)))]);
    } else {
      const direction = key === "ArrowUp" ? -1 : 1;
      let next = step + direction;
      while (next >= 0 && next < steps.length && !steps[next]!.length) next += direction;
      const list = steps[next];
      if (list?.length) point(list[Math.min(at, list.length - 1)]);
    }
    return true;
  };

  const found = (x: number, y: number) => {
    for (let i = layout.blocks.length - 1; i >= 0; i--) {
      if (inside(layout.blocks[i]!.outline, x, y)) return layout.blocks[i];
    }
    return undefined;
  };

  return (
    <div ref={ref} className="w-full">
      <Drawing
        label={label}
        width={layout.width}
        height={layout.height}
        text={layout.steps.map((s) => (
          <div key={s.level}>
            <p>{`${grouped(s.count)} ${s.label}`}</p>
            <ul>
              {packages
                .filter((p) => p.level === s.level && p.priority !== "fine")
                .slice(0, 40)
                .map((p, i) => (
                  <li key={p.name || i}>{byLevel(p, p.days)}</li>
                ))}
            </ul>
          </div>
        ))}
        tip={
          block ? { x: block.mid, y: block.foot - 24, ...describe(packages[block.index]!) } : null
        }
        onPoint={(x, y) => point(found(x, y))}
        onLeave={() => setActive(null)}
        onPick={() => active !== null && onSelect?.(active)}
        onKey={move}
      >
        <Ground layout={layout} />
        <g
          className="transition-opacity duration-(--move-quick)"
          style={{ opacity: block ? 0.3 : 1 }}
        >
          <Blocks layout={layout} />
        </g>
        {block ? <Lifted block={block} /> : null}
        {layout.labels.map((l) => (
          <text
            key={l.index}
            x={l.x}
            y={l.y}
            textAnchor="middle"
            className="type-label-12-medium"
            fill={token(l.tone)}
          >
            {packages[l.index]!.name}
          </text>
        ))}
        {layout.steps.map((s, i) => {
          const days = !s.count
            ? null
            : i
              ? s.days
                ? `up to ${grouped(s.days)} days`
                : null
              : "nothing newer";
          const named = layout.labels.some((l) => l.step === i);
          return layout.stack ? (
            <g key={s.level}>
              <text x={s.x} y={s.y + (named ? 24 : 8) + 14}>
                <tspan className="type-body-14-medium" fill={token("text-primary")}>
                  {grouped(s.count)}
                </tspan>
                <tspan dx={6} className="type-body-14" fill={token("text-secondary")}>
                  {s.label}
                </tspan>
              </text>
              {days ? (
                <text
                  x={s.x}
                  y={s.y + (named ? 24 : 8) + 33}
                  className="type-small-13"
                  fill={token("text-tertiary")}
                >
                  {days}
                </text>
              ) : null}
            </g>
          ) : (
            <g key={s.level}>
              <text
                x={s.x}
                y={s.y + 26 + 19}
                className="type-figure-20"
                fill={token("text-primary")}
              >
                {grouped(s.count)}
              </text>
              <text
                x={s.x}
                y={s.y + 26 + 39}
                className="type-body-14"
                fill={token("text-secondary")}
              >
                {s.label}
              </text>
              {days ? (
                <text
                  x={s.x}
                  y={s.y + 26 + 57}
                  className="type-small-13"
                  fill={token("text-tertiary")}
                >
                  {days}
                </text>
              ) : null}
            </g>
          );
        })}
      </Drawing>
    </div>
  );
}
