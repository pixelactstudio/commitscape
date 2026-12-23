import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { count, dateMarks, dayName, dayOf } from "./format";
import {
  grabbed,
  HOLDABLE,
  layoutHistory,
  move,
  YOUNGEST,
  type End,
} from "./historyLayout";
import { useArrival, useTween, useWidth } from "./hooks";
import { f1, paint } from "./math";
import { Label, Ramp, Tip, Words } from "./surface";

export type HistoryStripProps = {
  /** Commits in each week of the whole history. */
  weeks: number[];
  /** The date of the first week's first day. */
  start: string;
  /** The Window, as week numbers: from `from` up to but not including `to`. */
  from: number;
  to: number;
  /** An end was let go: the page counts again. */
  onWindow: (from: number, to: number) => void;
  /** Called while an end is under the finger. */
  onDrag?: (from: number, to: number) => void;
  /** Room kept left and right of the strip, to line it up with the drawing above. */
  inset?: [number, number];
  height?: number;
  still?: boolean;
  width?: number;
};

const ENDS: End[] = ["from", "to", "all"];
const SAID = { from: "Start", to: "End", all: "All" };

/** All of the history with the Window lit: two ends that can be dragged, snapping to a week. */
export function HistoryStrip({
  weeks,
  start,
  from,
  to,
  onWindow,
  onDrag,
  inset = [0, 0],
  height = 44,
  still,
  width: fallback = 682,
}: HistoryStripProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  const [left, right] = inset;
  const plot = Math.max(1, width - left - right);
  const layout = useMemo(
    () => layoutHistory(weeks, plot, height),
    [weeks, plot, height],
  );
  const [drag, setDrag] = useState<{
    end: End;
    at: number;
    was: [number, number];
  } | null>(null);
  const [live, setLive] = useState<[number, number] | null>(null);
  const [end, setEnd] = useState<End>("from");
  const [hover, setHover] = useState<End | null>(null);
  const [focus, setFocus] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  useArrival(box, still);
  const [shownFrom = from, shownTo = to] = useTween(live ?? [from, to]);
  const at = live ? live : [shownFrom, shownTo];
  const x0 = layout.x(at[0]!);
  const x1 = Math.max(layout.x(at[1]!), x0 + HOLDABLE);
  const chosen: [number, number] = live ?? [from, to];

  if (weeks.length < YOUNGEST)
    return <Words title="All of it is in the Window" height={60} />;

  const local = (e: PointerEvent) =>
    e.clientX - surface.current!.getBoundingClientRect().left - left;
  const said = `${count(chosen[1] - chosen[0], "week")} since ${dayName(dayOf(start, chosen[0] * 7), true)}`;
  const picked = drag?.end ?? hover ?? (focus ? end : null);
  const marks = dateMarks(start, 0, weeks.length * 7, plot, 44);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    const px = local(e);
    const taken = grabbed(px, x0, x1);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    let next: [number, number] = [from, to];
    if (px < x0 - 10) next = move(next, "from", layout.week(px) - from, weeks.length);
    if (px > x1 + 10) next = move(next, "to", layout.week(px) - to, weeks.length);
    setDrag({ end: taken, at: layout.week(px), was: next });
    setLive(next);
  };
  const moveTo = (e: PointerEvent<HTMLDivElement>) => {
    const px = local(e);
    if (!drag) {
      const near = grabbed(px, x0, x1);
      setHover(Math.abs(px - (near === "to" ? x1 : x0)) <= 10 ? near : null);
      return;
    }
    const next = move(
      drag.was,
      drag.end,
      layout.week(px) - drag.at,
      weeks.length,
    );
    if (next[0] === live?.[0] && next[1] === live?.[1]) return;
    setLive(next);
    onDrag?.(...next);
  };
  const up = () => {
    if (live) onWindow(...live);
    setDrag(null);
    setLive(null);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 4 : 1;
    const by =
      e.key === "ArrowLeft"
        ? -step
        : e.key === "ArrowRight"
          ? step
          : e.key === "Home"
            ? -weeks.length
            : e.key === "End"
              ? weeks.length
              : 0;
    if (by) {
      e.preventDefault();
      onWindow(...move([from, to], end, by, weeks.length));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const turn = e.key === "ArrowUp" ? 2 : 1;
      setEnd(ENDS[(ENDS.indexOf(end) + turn) % 3]!);
    }
  };

  const H = height;
  const inner = `${uid}c`;
  const handle = (x: number, big: boolean) => (
    <g fill={paint("text-primary")}>
      <rect x={x - (big ? 1.5 : 1)} y={0} width={big ? 3 : 2} height={H + 1} />
      <rect
        x={x - (big ? 5 : 4)}
        y={H / 2 - (big ? 9 : 8)}
        width={big ? 10 : 8}
        height={big ? 18 : 16}
        rx={3}
      />
    </g>
  );

  return (
    <div ref={box} className="relative w-full min-w-0">
      <div
        ref={surface}
        role="slider"
        tabIndex={0}
        aria-label="The Window in all of the history"
        aria-valuemin={0}
        aria-valuemax={weeks.length}
        aria-valuenow={chosen[0]}
        aria-valuetext={`${SAID[end]} of the Window: ${said}`}
        onPointerDown={down}
        onPointerMove={moveTo}
        onPointerUp={up}
        onPointerCancel={() => {
          setDrag(null);
          setLive(null);
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={key}
        onFocus={(e) => setFocus(e.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFocus(false)}
        className="relative w-full cursor-ew-resize touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)"
        style={{ height: H + 20 }}
      >
        <svg
          width="100%"
          height={H + 20}
          viewBox={`0 0 ${width} ${H + 20}`}
          preserveAspectRatio="none"
          overflow="visible"
          aria-hidden="true"
          className="block"
        >
          <defs>
            <Ramp id={`${uid}r`} ramp="rest" from={H} to={0} />
            <Ramp id={`${uid}a`} ramp="amount" from={H} to={3} />
            <Ramp id={`${uid}e`} ramp="crest" from={H} to={3} />
            <clipPath id={inner}>
              <rect x={x0} y={0} width={x1 - x0} height={H} />
            </clipPath>
          </defs>
          {left >= 60 ? (
            <>
              <Label x={0} y={6} tone="text-secondary">
                All history
              </Label>
              <Label x={0} y={22} tone="text-tertiary">
                Drag the ends
              </Label>
            </>
          ) : null}
          <g transform={`translate(${left} 0)`}>
            <g data-rise={H}>
              <path d={layout.area} fill={`url(#${uid}r)`} fillOpacity={0.7} />
              <path d={layout.line} fill="none" stroke={paint("data-rest")} />
              <rect
                x={x0}
                y={0}
                width={x1 - x0}
                height={H}
                fill={paint("surface-selected")}
              />
              <g clipPath={`url(#${inner})`}>
                <path d={layout.area} fill={`url(#${uid}a)`} />
                <path
                  d={layout.line}
                  fill="none"
                  stroke={`url(#${uid}e)`}
                  strokeWidth={1.5}
                />
              </g>
            </g>
            <path d={`M0 ${H + 0.5}H${plot}`} stroke={paint("line-strong")} />
            {drag
              ? [layout.x(from), layout.x(to)].map((was, i) =>
                  Math.abs(was - (i ? x1 : x0)) > 4 ? (
                    <rect
                      key={i}
                      x={was - 4}
                      y={0.5}
                      width={8}
                      height={H}
                      rx={3}
                      fill="none"
                      stroke={paint("line-control")}
                      strokeDasharray="3 3"
                    />
                  ) : null,
                )
              : null}
            {handle(x0, picked === "from" || picked === "all")}
            {handle(x1, picked === "to" || picked === "all")}
            {marks.map((m) => (
              <Label
                key={m.at}
                x={f1(layout.x(m.at / 7))}
                y={H + 5}
                tone="text-tertiary"
              >
                {m.text}
              </Label>
            ))}
          </g>
        </svg>
        {drag || (focus && picked) ? (
          <Tip
            x={left + (picked === "to" ? x1 : x0)}
            y={32}
            width={width}
            height={H + 20}
            title={count(chosen[1] - chosen[0], "week")}
            rows={[
              { name: `since ${dayName(dayOf(start, chosen[0] * 7), true)}` },
            ]}
            above
          />
        ) : null}
      </div>
    </div>
  );
}
