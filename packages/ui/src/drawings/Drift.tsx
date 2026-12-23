import { memo, useMemo, type ReactNode } from "react";
import { duration, grouped } from "../format";
import { Drawing, token, useActive, useMeasured } from "./drawing";
import {
  DRIFT_STATES,
  driftLayout,
  type DriftBranch,
  type DriftLayout,
  type DriftPiece,
} from "./drift-geometry";
import { inside, softened } from "./land-curves";

export type DriftProps = {
  branches: readonly DriftBranch[];
  label: string;
  width?: number;
  height: number;
  down?: boolean;
  seed?: number;
  words?: boolean;
  zones?: boolean;
  trunk?: string;
  active?: string | null;
  onActive?: (name: string | null) => void;
  onSelect?: (name: string) => void;
  describe?: (branch: DriftBranch) => { title: string; detail?: string };
  children?: ReactNode;
};

const LIFT = 9;
const NARROW = 560;
const LISTED = 60;

const since = (days: number): string =>
  days < 1 ? "today" : days < 2 ? "yesterday" : `${duration(days)} ago`;

const plain = (b: DriftBranch) => ({
  title: b.name,
  detail: `${grouped(b.ahead)} commits ahead, the last ${since(b.days)}`,
});

const keyOf = (branches: readonly DriftBranch[], index: number): string =>
  branches[index]!.name || `#${index}`;

const Piece = memo(function Piece({ piece, lifted }: { piece: DriftPiece; lifted: boolean }) {
  const shown = piece.up > 0 || lifted;
  return (
    <>
      {shown ? (
        <>
          <path d={piece.shadow} fill={token("surface-selected")} />
          <path d={piece.side} fill={token(piece.tone)} />
          <path d={piece.side} fill={token("data-shade-far")} />
        </>
      ) : null}
      <g
        className="transition-transform duration-(--move-quick) motion-reduce:!transform-none motion-reduce:transition-none"
        style={{ transform: lifted ? `translateY(-${LIFT}px)` : "none" }}
      >
        <path
          d={piece.top}
          fill={token(piece.tone)}
          stroke={piece.outlined ? token("line-control") : undefined}
        />
        {piece.relief.map((inner, i) => (
          <path key={i} d={inner.d} fill={token(inner.tone)} />
        ))}
      </g>
    </>
  );
});

function Labels({ layout, branches }: { layout: DriftLayout; branches: readonly DriftBranch[] }) {
  return (
    <>
      {layout.pieces.map((p) => {
        if (!p.label) return null;
        const b = branches[p.index]!;
        return (
          <text
            key={p.index}
            x={p.label.x}
            y={p.label.y + 12}
            textAnchor="middle"
            paintOrder="stroke"
            stroke={token("surface-sheet")}
            strokeWidth={3}
            strokeLinejoin="round"
          >
            <tspan
              className="type-label-12-medium"
              fill={token(b.mine ? "text-you" : "text-primary")}
            >
              {b.name}
            </tspan>
            <tspan dx={5} className="type-label-12" fill={token("text-secondary")}>
              {grouped(b.ahead)}
            </tspan>
          </text>
        );
      })}
    </>
  );
}

/**
 * Branches drifting off main: a piece of land is a branch, as large as the commits main does not
 * have, further out the longer nobody commits. Point, hold or use the arrow keys for one; it comes
 * out of the water.
 */
export function Drift(props: DriftProps) {
  const { branches, label, height, seed, words = true, zones, describe = plain, onSelect } = props;
  const { trunk = "main" } = props;
  const [ref, width] = useMeasured(props.width ?? 1200);
  const down = props.down ?? width < NARROW;
  const layout = useMemo(
    () =>
      driftLayout(branches, {
        width,
        height,
        down,
        seed: seed ?? (down ? 4 : 9),
        words,
        zones: zones ?? down,
      }),
    [branches, width, height, down, seed, words, zones],
  );
  const [active, setActive] = useActive(props.active, props.onActive);
  const at = active === null ? -1 : branches.findIndex((_, i) => keyOf(branches, i) === active);
  const piece = at < 0 ? undefined : layout.pieces.find((p) => p.index === at);
  const point = (index: number) => setActive(index < 0 ? null : keyOf(branches, index));

  const found = (x: number, y: number) => {
    for (let i = layout.pieces.length - 1; i >= 0; i--) {
      const p = layout.pieces[i]!;
      if (
        inside(p.outline, x, y) ||
        inside(p.outline, x, y + p.up) ||
        Math.hypot(x - p.x, y - p.y) <= Math.max(p.r, 8)
      ) {
        return p.index;
      }
    }
    return -1;
  };

  const counts = DRIFT_STATES.map(({ state, label: name }) => ({
    name,
    list: branches.filter((b) => b.state === state),
  }));

  return (
    <div ref={ref} className="w-full">
      <Drawing
        label={label}
        width={layout.width}
        height={layout.height}
        text={counts.map((c) => (
          <div key={c.name}>
            <p>{`${c.name}: ${grouped(c.list.length)} branches`}</p>
            <ul>
              {c.list.slice(0, LISTED).map((b, i) => (
                <li key={b.name || i}>{`${b.name || "A branch"}, ${plain(b).detail}`}</li>
              ))}
            </ul>
          </div>
        ))}
        tip={
          piece ? { x: piece.x, y: piece.y - piece.r, ...describe(branches[piece.index]!) } : null
        }
        onPoint={(x, y) => point(found(x, y))}
        onLeave={() => setActive(null)}
        onPick={() => active !== null && onSelect?.(active)}
        onKey={(key) => {
          if (!branches.length) return false;
          const last = branches.length - 1;
          const step = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
          if (key === "Home") point(0);
          else if (key === "End") point(last);
          else point(at < 0 ? 0 : Math.max(0, Math.min(last, at + step)));
          return true;
        }}
      >
        {layout.seas.map((s, i) => (
          <path key={i} d={s.d} fill={token(s.tone)} />
        ))}
        <g
          className="transition-opacity duration-(--move-quick)"
          style={{ opacity: piece ? 0.3 : 1 }}
        >
          {layout.flats.map((f) => (
            <path key={f.tone} d={f.d} fill={token(f.tone)} />
          ))}
          {layout.pieces.map((p) =>
            p.flat || p === piece ? null : <Piece key={p.index} piece={p} lifted={false} />,
          )}
        </g>
        {piece ? (
          piece.flat ? (
            <path
              d={softened(piece.outline, Math.min(12, piece.r * 0.42))}
              fill={token(piece.tone)}
              transform={`translate(0 -${LIFT})`}
              className="motion-reduce:!transform-none"
              stroke={token("text-primary")}
            />
          ) : (
            <Piece key={piece.index} piece={piece} lifted />
          )
        ) : null}
        {layout.coast.map((c, i) => (
          <path key={i} d={c.d} fill={token(c.tone)} />
        ))}
        <text
          x={layout.main.x}
          y={layout.main.y + 14}
          className="type-body-14-medium"
          fill={token("text-inverse")}
          stroke={token("data-amount-5")}
          strokeWidth={6}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {trunk}
        </text>
        {layout.heads.map((h) => (
          <g key={h.state}>
            <text x={h.x} y={h.y + 15}>
              <tspan className="type-body-14-medium" fill={token("text-primary")}>
                {DRIFT_STATES.find((s) => s.state === h.state)!.label}
              </tspan>
              <tspan dx={6} className="type-body-14-medium" fill={token("text-secondary")}>
                {grouped(h.count)}
              </tspan>
            </text>
            {words ? (
              <text
                x={h.x}
                y={h.y + (down ? 36 : 33)}
                className="type-small-13"
                fill={token("text-secondary")}
              >
                {h.commits
                  ? `${grouped(h.commits)} ${h.commits === 1 ? "commit" : "commits"}`
                  : "nothing"}
              </text>
            ) : null}
          </g>
        ))}
        {layout.ticks.map((t) => (
          <text
            key={t.label}
            x={t.x}
            y={t.y}
            textAnchor="middle"
            className="type-label-12"
            fill={token("text-tertiary")}
          >
            {t.label}
          </text>
        ))}
        <Labels layout={layout} branches={branches} />
        {props.children}
      </Drawing>
    </div>
  );
}
