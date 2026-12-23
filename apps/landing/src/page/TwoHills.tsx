import { useId } from "react";
import { DAY, DAYS_BY_FOLDER, END, FOLDERS, RELEASES } from "@commitscape/ui/atlas";
import { areaPath } from "@commitscape/ui/ds";
import { grouped } from "@commitscape/ui/format";
import { spread } from "./atlas";

const AMOUNT: [number, string][] = [
  [0, "data-hill-foot"],
  [0.12, "data-hill-low"],
  [0.38, "data-hill-mid"],
  [0.68, "data-hill-high"],
  [1, "data-hill-crest"],
];
const CREST: [number, string][] = [
  [0, "data-amount-4"],
  [0.2, "data-amount-5"],
  [0.6, "data-amount-6"],
  [1, "data-amount-7"],
];

const WIDE = 1000;

const apart = (room: number) => {
  let last = -1;
  return (mark: { at: number }) => {
    if (mark.at - last < room) return false;
    last = mark.at;
    return true;
  };
};

/**
 * The two busiest folders of atlas, one hill over the other, and where the second passes the first.
 * It takes any width: the shapes stretch and the words stay as large as they are.
 */
export function TwoHills({ small = false }: { small?: boolean }) {
  const id = useId();
  const height = small ? 170 : 250;
  const sigma = small ? 6 : 5;
  const router = spread(DAYS_BY_FOLDER.router, sigma);
  const render = spread(DAYS_BY_FOLDER.render, sigma);
  const unit = (height - 26) / Math.max(...router, ...render);
  const n = router.length;
  const at = (i: number) => i / (n - 1);
  const yOf = (v: number) => height - v * unit;
  let cross = 0;
  for (let i = n - 1; i > 0; i--)
    if (
      render[i]! > router[i]! &&
      !(render[i - 1]! > router[i - 1]!) &&
      at(i) > 0.45 &&
      at(i) < 0.8
    )
      cross = i;
  const releases = RELEASES.filter(
    (r) => r.at >= END - 363 * DAY && (!small || r.version.endsWith(".0")),
  ).map((r) => ({ name: r.version, at: (363 - (END - r.at) / DAY) / 363 }));
  const named = releases
    .map((r) => ({ ...r, at: Math.min(r.at, 0.97) }))
    .filter(apart(small ? 0.14 : 0.05));
  const months: [string, number][] = small
    ? [
        ["Jan", 22],
        ["Apr", 112],
        ["Jul", 203],
        ["Oct", 295],
      ]
    : [
        ["Jan", 22],
        ["Mar", 81],
        ["May", 142],
        ["Jul", 203],
        ["Sep", 265],
        ["Nov", 326],
      ];
  const line = (v: number[]) =>
    areaPath(v, 0, WIDE, height, unit).replace(/L[\d.]+ [\d.]+L0 [\d.]+Z$/, "");
  const ramp = (name: string, stops: [number, string][]) => (
    <linearGradient
      id={`${id}${name}`}
      gradientUnits="userSpaceOnUse"
      x1="0"
      y1={height}
      x2="0"
      y2="20"
    >
      {stops.map(([offset, token]) => (
        <stop key={token} offset={offset} style={{ stopColor: `var(--${token})` }} />
      ))}
    </linearGradient>
  );
  const ends = [
    { name: "router", values: router, commits: FOLDERS.find((f) => f.name === "router")!.window },
    { name: "render", values: render, commits: FOLDERS.find((f) => f.name === "render")!.window },
  ].map((f) => ({ ...f, y: Math.max(0, yOf(f.values.at(-1)!) - 18) }));
  if (Math.abs(ends[0]!.y - ends[1]!.y) < 42) {
    const [upper, lower] = [...ends].sort((a, b) => a.y - b.y);
    lower!.y = upper!.y + 42;
  }
  const passes = { left: `${at(cross) * 100}%`, top: yOf(router[cross]!) };
  return (
    <div
      role="img"
      aria-label={`Commits a week over 12 months: router ${grouped(ends[0]!.commits)} in all, render ${grouped(ends[1]!.commits)}. Render passed router in August.`}
      className="flex gap-3.5"
    >
      <div className="relative min-w-0 flex-1" style={{ height: height + 44 }}>
        <svg
          viewBox={`0 0 ${WIDE} ${height + 1}`}
          width="100%"
          height={height + 1}
          preserveAspectRatio="none"
          aria-hidden
          className="block overflow-visible"
        >
          <defs>
            {ramp("fill", AMOUNT)}
            {ramp("line", CREST)}
          </defs>
          {releases.map((r) => (
            <path
              key={r.name}
              d={`M${r.at * WIDE} 0V${height}`}
              stroke="var(--line-default)"
              strokeDasharray="2 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={areaPath(router, 0, WIDE, height, unit)} fill="var(--data-amount-2)" />
          <path
            d={line(router)}
            fill="none"
            stroke="var(--data-amount-4)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
          <path d={areaPath(render, 0, WIDE, height, unit)} fill={`url(#${id}fill)`} />
          <path
            d={line(render)}
            fill="none"
            stroke={`url(#${id}line)`}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M0 ${height + 0.5}H${WIDE}`}
            stroke="var(--line-strong)"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          aria-hidden
          className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-primary bg-surface-sheet"
          style={passes}
        />
        <span
          aria-hidden
          className="absolute -translate-x-full -translate-y-full pr-2.5 type-small-13-medium whitespace-nowrap text-primary"
          style={passes}
        >
          {small ? "Here" : "Here render passes router"}
        </span>
        {months.map(([name, day]) => (
          <span
            key={name}
            aria-hidden
            className="absolute type-label-12 text-tertiary"
            style={{ left: `${(day / 363) * 100}%`, top: height + 8 }}
          >
            {name}
          </span>
        ))}
        {named.map((r) => (
          <span
            key={r.name}
            aria-hidden
            className="absolute -translate-x-1/2 type-label-12 text-secondary"
            style={{ left: `${r.at * 100}%`, top: height + 26 }}
          >
            {r.name}
          </span>
        ))}
      </div>
      {!small && (
        <div aria-hidden className="relative w-19.5 shrink-0">
          {ends.map((f) => (
            <span key={f.name} className="absolute flex flex-col" style={{ top: f.y }}>
              <span className="type-small-13-medium text-primary">{f.name}</span>
              <span className="type-small-13 whitespace-nowrap text-secondary">
                {grouped(f.commits)} commits
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
