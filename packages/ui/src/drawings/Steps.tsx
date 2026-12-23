import { useId, useMemo } from "react";
import { count, hours } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { layoutSteps, type Step } from "./stepsLayout";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";

export type StepTarget = { step: string; hours?: number };

export type StepsProps = {
  steps: Step[];
  label: string;
  labelWidth?: number;
  rowHeight?: number;
  active?: StepTarget | null;
  onHover?: (target: StepTarget | null) => void;
  onSelect?: (target: StepTarget) => void;
  still?: boolean;
  width?: number;
};

/** How long each step of a pull request takes, all on one clock from five minutes to a month. */
export function Steps({
  steps,
  label,
  labelWidth = 180,
  rowHeight = 78,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 620,
}: StepsProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const lw = width < 520 ? Math.min(labelWidth, 120) : labelWidth;
  const layout = useMemo(
    () => layoutSteps(steps, { width, labelWidth: lw, rowHeight }),
    [steps, width, lw, rowHeight],
  );
  const ids = steps.map((s) => s.id);
  const pointer = usePointer<StepTarget>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => {
      const step = ids[layout.row(y)];
      if (!step) return null;
      return x < lw ? { step } : { step, hours: layout.hoursAt(x) };
    },
    step: (current, key) => {
      if (!ids.length) return null;
      const median = (id: string) => steps[ids.indexOf(id)]!.median;
      if (!current) return { step: ids[0]!, hours: median(ids[0]!) };
      let k = Math.max(0, ids.indexOf(current.step));
      let h = current.hours ?? median(current.step);
      if (key === "ArrowUp") k = clamp(k - 1, 0, ids.length - 1);
      if (key === "ArrowDown") k = clamp(k + 1, 0, ids.length - 1);
      if (key === "ArrowLeft") h /= 1.5;
      if (key === "ArrowRight") h *= 1.5;
      if (key === "Home") h = 1 / 12;
      if (key === "End") h = 720;
      return { step: ids[k]!, hours: clamp(h, 1 / 12, 720) };
    },
  });
  const current = pointer.current;
  const hot = current ? ids.indexOf(current.step) : -1;
  let tip: TipSpec | null = null;
  if (hot >= 0 && current?.hours !== undefined) {
    const { step, base } = layout.rows[hot]!;
    const near = step.waits.filter(
      (w) => w >= current.hours! / 1.4 && w <= current.hours! * 1.4,
    ).length;
    tip = {
      x: layout.x(current.hours),
      y: base - layout.amp / 2,
      title: step.name,
      rows: [
        {
          name: `About ${hours(current.hours)}`,
          value: count(near, "pull request"),
        },
      ],
    };
  }
  const height = layout.height;

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 26}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Step", "Median", "Year before", "Pull requests"]}
          rows={steps.map((s) => [
            s.name,
            hours(s.median),
            s.was === undefined ? "–" : hours(s.was),
            s.waits.length,
          ])}
        />
      }
    >
      {layout.ticks.map((t) => (
        <path
          key={t.text}
          d={`M${f1(t.x)} ${layout.top}V${height + 4}`}
          stroke={paint("line-subtle")}
        />
      ))}
      {layout.rows.map((row, k) => {
        const { step, base } = row;
        const dim = hot >= 0 && hot !== k;
        return (
          <g
            key={step.id}
            style={{
              opacity: dim ? 0.35 : 1,
              transition: "opacity var(--move-quick)",
            }}
          >
            <defs>
              <Ramp
                id={`${uid}a${k}`}
                ramp="amount"
                from={base}
                to={base - layout.amp}
              />
              <Ramp
                id={`${uid}e${k}`}
                ramp="crest"
                from={base}
                to={base - layout.amp}
              />
            </defs>
            <path d={`M${lw} ${base}H${width}`} stroke={paint("line-default")} />
            {row.area ? (
              <>
                <g data-rise={base}>
                  {row.before ? (
                    <path
                      d={row.before}
                      fill="none"
                      stroke={paint("data-rest")}
                      strokeDasharray="3 3"
                    />
                  ) : null}
                  <path d={row.area} fill={`url(#${uid}a${k})`} />
                  <path
                    d={row.line}
                    fill="none"
                    stroke={`url(#${uid}e${k})`}
                    strokeWidth={1.5}
                  />
                </g>
                <path
                  d={`M${f1(row.pin.x)} ${f1(row.pin.y)}V${base}`}
                  stroke={paint("text-primary")}
                  strokeWidth={1.5}
                />
                <circle
                  cx={row.pin.x}
                  cy={row.pin.y}
                  r={3}
                  fill={paint("text-primary")}
                />
                {row.was ? (
                  <path
                    d={`M${f1(row.was.x)} ${f1(row.was.y)}V${base}`}
                    stroke={paint("data-rest")}
                    strokeDasharray="2 3"
                  />
                ) : null}
              </>
            ) : (
              row.dots.map((x, i) => (
                <circle
                  key={i}
                  cx={x}
                  cy={base - 7}
                  r={5}
                  fill={paint("data-amount-4")}
                  stroke={paint("surface-sheet")}
                  strokeWidth={1.5}
                />
              ))
            )}
            <Label x={0} y={base - 54} kind="body-medium" tone="text-primary">
              {step.name}
            </Label>
            <text x={0} y={base - 13} className="type-figure-20">
              <tspan fill={paint("text-primary")}>{hours(step.median)}</tspan>
              <tspan
                dx={8}
                className="type-small-13"
                fill={paint("text-tertiary")}
              >
                {step.was !== undefined
                  ? `was ${hours(step.was)}`
                  : row.area
                    ? ""
                    : `of ${step.waits.length}`}
              </tspan>
            </text>
          </g>
        );
      })}
      {layout.ticks.map((t) => (
        <Label
          key={t.text}
          x={Math.max(
            lw + t.text.length * 3,
            Math.min(width - t.text.length * 3, t.x),
          )}
          y={height + 8}
          anchor="middle"
          tone="text-tertiary"
        >
          {t.text}
        </Label>
      ))}
      {current?.hours !== undefined && hot >= 0 ? (
        <path
          d={`M${f1(layout.x(current.hours))} ${layout.top}V${height}`}
          stroke={paint("text-primary")}
          strokeDasharray="1 3"
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
