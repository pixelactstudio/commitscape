import type { ReactNode } from "react";
import { FOLDERS, KILO_LINES_BY_YEAR, LANGUAGES, PUBLIC, RELEASE_340 } from "@commitscape/ui/atlas";
import { ATLAS_LAND, HEAT_TONES, RING_YEARS } from "@commitscape/ui/atlas/drawings";
import { Logo } from "@commitscape/ui/components/Logo";
import { areaPath, Avatar, RepositoryTile } from "@commitscape/ui/ds";
import { FilesLand, Rings } from "@commitscape/ui/drawings";
import { grouped } from "@commitscape/ui/format";
import { APP_URL } from "../env";
import { spread, WEEKS } from "./atlas";

const HOST = new URL(APP_URL).host;
const REPO = `${HOST}/gh/northwind/atlas`;
const ME = `${HOST}/u/mayachen`;

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Layers stacked from the foot of a box, the first lowest, stretched to whatever the box is. */
function Bands({
  series,
  tones,
  top,
  height,
  className,
}: {
  series: readonly (readonly number[])[];
  tones: readonly string[];
  top: number;
  height: number;
  className: string;
}) {
  const summed = series.map((_, k) =>
    series[0]!.map((_, i) => sum(series.slice(0, k + 1).map((s) => s[i]!))),
  );
  return (
    <svg
      viewBox={`0 0 480 ${height}`}
      preserveAspectRatio="none"
      width="100%"
      height={height}
      aria-hidden
      className={`absolute ${className}`}
    >
      {summed
        .map((layer, k) => (
          <path
            key={k}
            d={areaPath(layer, 0, 480, height, (height - 2) / top)}
            fill={`var(--${tones[k]})`}
            stroke="var(--surface-sheet)"
            vectorEffect="non-scaling-stroke"
          />
        ))
        .reverse()}
    </svg>
  );
}

const TONES = [
  "data-amount-6",
  "data-amount-5",
  "data-amount-4",
  "data-amount-3",
  "data-amount-2",
  "data-amount-7",
  "data-track",
];

function Card({
  name,
  mark,
  title,
  sub,
  value,
  words,
  lead,
  at = "top-6 right-6 text-right",
  url,
  className = "",
  children,
}: {
  name: string;
  mark: ReactNode;
  title: string;
  sub: string;
  value: string;
  words: string;
  lead?: string;
  at?: string;
  url: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      aria-label={`${name}: ${title}, ${value} ${lead ?? ""}${words}`}
      className={`relative h-58 w-85 shrink-0 snap-start overflow-hidden rounded-xl border border-line-default bg-surface-sheet sm:h-60 sm:w-120 ${className}`}
    >
      <div aria-hidden>
        {children}
        <span className="absolute top-6 left-6 flex items-center gap-3">
          {mark}
          <span className="flex flex-col">
            <span className="type-body-16-medium text-primary">{title}</span>
            <span className="type-small-13 text-secondary">{sub}</span>
          </span>
        </span>
        <span className={`absolute flex flex-col ${at}`}>
          <span className="type-figure-28 text-primary">{value}</span>
          <span className="type-small-13 text-secondary">
            {lead && <span className="max-sm:hidden">{lead}</span>}
            {words}
          </span>
        </span>
        <span className="absolute bottom-4 left-6 flex items-center gap-2 rounded-sm bg-surface-sheet/85 pr-1.5 type-label-12 text-secondary">
          <Logo size={16} />
          {url}
        </span>
      </div>
    </li>
  );
}

const tile = <RepositoryTile weeks={WEEKS} size={36} />;
const me = <Avatar login={null} name="Maya Chen" size={36} />;

const soFar = (days: readonly number[]) => {
  let total = 0;
  return days.map((v) => (total += v));
};

const KINDS = ["Everything else", "Docs", "Refactors", "Fixes", "Features", "Performance"];
const KIND_TONES = [2, 3, 4, 5, 6, 7].map((n) => `data-amount-${n}`);

function Release() {
  const series = KINDS.map((kind) =>
    soFar(RELEASE_340.by[RELEASE_340.kinds.findIndex(([name]) => name === kind)]!),
  );
  return (
    <Card
      name="A release"
      mark={tile}
      title="atlas v3.4.0"
      sub="9 December 2026"
      value={`${grouped(RELEASE_340.commits)} commits`}
      words={`by ${RELEASE_340.contributors} people in ${RELEASE_340.days.length} days`}
      url={REPO}
    >
      <Bands
        series={series}
        tones={KIND_TONES}
        top={RELEASE_340.commits}
        height={124}
        className="inset-x-0 bottom-11"
      />
      <span className="absolute top-24 right-6 type-label-12 text-surface-sheet">Fixes</span>
      <span className="absolute top-31 right-6 type-label-12 text-surface-sheet">Features</span>
    </Card>
  );
}

const ISO = { unit: 8.75, across: [4.6, -6.2], block: 0.84, x: -6, y: 190 } as const;
const LEVELS = [
  "surface-selected",
  "data-amount-2",
  "data-amount-3",
  "data-amount-4",
  "data-amount-5",
  "data-amount-6",
];

function EveryDay() {
  const days = PUBLIC.days;
  const most = Math.max(...days);
  const active = days.filter((v) => v).length;
  const at = (a: number, b: number, z: number) =>
    `${(ISO.x + a * ISO.unit + b * ISO.across[0]).toFixed(1)} ${(ISO.y + b * ISO.across[1] - z).toFixed(1)}`;
  const shapes: ReactNode[] = [];
  for (let row = 6; row >= 0; row--)
    for (let week = 0; week < 52; week++) {
      const v = days[week * 7 + 6 - row] ?? 0;
      const h = v ? 3 + (v / most) * 46 : 1;
      const tone = `var(--${LEVELS[v ? Math.min(5, 1 + Math.floor(Math.sqrt(v / most) * 4.99)) : 0]})`;
      const x = week + ISO.block;
      const y = row + 0.84;
      if (v)
        for (const [key, shade, d] of [
          [
            "s",
            "data-shade-far",
            `M${at(x, row, 0)}L${at(x, y, 0)}L${at(x, y, h)}L${at(x, row, h)}Z`,
          ],
          [
            "f",
            "data-shade-near",
            `M${at(week, row, 0)}L${at(x, row, 0)}L${at(x, row, h)}L${at(week, row, h)}Z`,
          ],
        ] as const)
          shapes.push(
            <path key={`${key}${week}-${row}`} d={d} fill={tone} />,
            <path key={`${key}s${week}-${row}`} d={d} fill={`var(--${shade})`} />,
          );
      shapes.push(
        <path
          key={`t${week}-${row}`}
          d={`M${at(week, row, h)}L${at(x, row, h)}L${at(x, y, h)}L${at(week, y, h)}Z`}
          fill={tone}
        />,
      );
    }
  return (
    <Card
      name="Every day"
      mark={me}
      title="Maya Chen"
      sub="12 months to 10 December"
      value={String(active)}
      words={`active days of ${days.length}`}
      url={ME}
    >
      <svg
        viewBox="0 0 480 200"
        preserveAspectRatio="xMidYMax meet"
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-48 w-full"
      >
        {shapes}
      </svg>
    </Card>
  );
}

function Years() {
  return (
    <Card
      name="Every year"
      className="max-sm:order-first"
      mark={me}
      title="Maya Chen"
      sub="@mayachen"
      value={grouped(PUBLIC.allTime)}
      lead="contributions "
      words={`in ${PUBLIC.years.length} years`}
      at="bottom-12 left-6"
      url={ME}
    >
      <div className="absolute -top-8 -right-24 size-75 sm:-right-16 [&_svg]:h-auto [&_svg]:w-full">
        <Rings years={RING_YEARS} size={300} label="Thirteen years as rings" still />
      </div>
    </Card>
  );
}

const PIECES = ATLAS_LAND.filter((_, i) => i % 8 === 0);

function Land() {
  return (
    <Card
      name="The land"
      mark={tile}
      title="northwind/atlas"
      sub="Every file from the air"
      value="612k"
      words="lines in 10 folders"
      at="bottom-12 left-6"
      url={REPO}
    >
      <div className="absolute inset-0 [&_svg]:h-full [&_svg]:w-full">
        <FilesLand
          label="Every file of atlas as land"
          files={PIECES}
          width={480}
          height={240}
          rise={20}
          top={8}
          bottom={8}
          layout={{ turn: 5.7, gap: 3 }}
          keep={[
            [0, 0, 230, 78],
            [0, 132, 210, 240],
          ]}
          tone={(i, l) => HEAT_TONES[PIECES[l.columns[i]!.files[0]!]!.heat]!}
          describe={() => ({ title: "" })}
        />
      </div>
    </Card>
  );
}

function Year() {
  const rows = PUBLIC.rows;
  const each = (pick: (r: (typeof rows)[number]) => number[]) =>
    spread(
      rows.reduce<number[]>((out, r) => pick(r).map((v, i) => v + (out[i] ?? 0)), []),
      3.4,
    );
  const made = each((r) => r.made);
  const reviewed = each((r) => r.reviewed);
  const top = Math.max(...made);
  return (
    <Card
      name="This year"
      mark={me}
      title="Maya Chen"
      sub="12 months to 10 December"
      value={grouped(PUBLIC.total)}
      words="contributions"
      url={ME}
    >
      <svg
        viewBox="0 0 480 130"
        preserveAspectRatio="none"
        width="100%"
        height="130"
        aria-hidden
        className="absolute inset-x-0 bottom-9"
      >
        <path d={areaPath(made, 0, 480, 90, 80 / top)} fill="var(--data-amount-4)" />
        <path d={areaPath(reviewed, 0, 480, 92, -80 / top)} fill="var(--data-amount-2)" />
        <path d="M0 91H480" stroke="var(--text-primary)" strokeOpacity={0.6} />
      </svg>
    </Card>
  );
}

const OLD = 3;
const oldShare = (years: readonly number[]) => sum(years.slice(-OLD)) / sum(years);
const WRITTEN = FOLDERS.map((f) => KILO_LINES_BY_YEAR[f.name]).sort(
  (a, b) => oldShare(a) - oldShare(b),
);
const YEARS_KEPT = WRITTEN[0]!.length;

function Age() {
  const all = sum(WRITTEN.map(sum));
  const old = sum(WRITTEN.map((years) => sum(years.slice(-OLD))));
  const shares = Array.from({ length: YEARS_KEPT }, (_, y) =>
    WRITTEN.map((years) => years[YEARS_KEPT - 1 - y]! / sum(years)),
  );
  return (
    <Card
      name="How old the code is"
      mark={tile}
      title="northwind/atlas"
      sub="Lines by year"
      value={`${Math.round((old * 100) / all)}%`}
      words="written before 2023"
      at="bottom-12 left-6"
      url={REPO}
    >
      <Bands
        series={shares}
        tones={[
          "data-old-4",
          "data-old-3",
          "data-old-2",
          "data-amount-3",
          "data-amount-4",
          "data-amount-5",
          "data-amount-6",
        ]}
        top={1}
        height={240}
        className="top-0 right-0 w-1/2"
      />
      {[2026, 2024, 2022].map((year) => {
        const layer = shares.length - 1 - (2026 - year);
        const below = sum(shares.slice(0, layer).map((share) => share[0]!));
        return (
          <span
            key={year}
            className="absolute left-[calc(50%+1rem)] -translate-y-1/2 type-label-12 text-surface-sheet"
            style={{ top: `${(1 - below - shares[layer]![0]! / 2) * 100}%` }}
          >
            {year}
          </span>
        );
      })}
    </Card>
  );
}

function Spoken() {
  const shares = LANGUAGES.values.map((values) => values.map((v, i) => v / LANGUAGES.totals[i]!));
  return (
    <Card
      name="Languages"
      mark={me}
      title="Maya Chen"
      sub="Languages"
      value={`${PUBLIC.typescriptShare}%`}
      words="TypeScript"
      url={ME}
    >
      <Bands series={shares} tones={TONES} top={1} height={130} className="inset-x-0 bottom-9" />
    </Card>
  );
}

/** Seven of the Cards, as pictures of them: a shelf in two rows that runs off the page. */
export function Shelf() {
  return (
    <div
      data-shelf
      aria-label="Cards"
      role="group"
      className="flex flex-col gap-6 max-lg:flex-row max-lg:snap-x max-lg:scroll-px-4 max-lg:overflow-x-auto max-lg:px-4 sm:max-lg:scroll-px-8 sm:max-lg:px-8"
    >
      <ul className="flex gap-6 lg:pl-8 xl:pl-30 max-lg:contents">
        <Release />
        <EveryDay />
        <Years />
      </ul>
      <ul className="flex gap-6 lg:-ml-71 xl:-ml-49 max-lg:contents">
        <Land />
        <Year />
        <Age />
        <Spoken />
      </ul>
    </div>
  );
}
