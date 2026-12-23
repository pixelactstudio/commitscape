import type { Gallery } from "../../gallery/story";
import { COMPARED, STEPS, rnd, times } from "../../gallery/atlas";
import { Cell, Frame } from "./cells";
import {
  HowFarApart,
  NotThere,
  OneMarkEach,
  Steps,
  Waits,
  type ApartRow,
  type Step,
  type Waiting,
} from "./index";

const between = (r: () => number, a: number, b: number) =>
  Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * r());

const waiting = (groups: [count: number, from: number, to: number, mine: boolean][]) => {
  const r = rnd(77);
  return groups
    .flatMap(([count, from, to, mine]) =>
      times(count, () => ({ hours: between(r, from, to), mine })),
    )
    .map((w, i): Waiting => ({ id: String(i), name: `#${2800 + i}`, ...w }));
};

const few = waiting([
  [1, 1, 1, true],
  [1, 3, 3, true],
  [1, 5, 5, true],
  [1, 48, 48, true],
  [25, 1, 216, false],
  [18, 2160, 8200, false],
]);
const many = waiting([
  [38, 1, 140, true],
  [709, 2, 2100, false],
  [537, 2160, 52_000, false],
]);

const waits = (items: Waiting[], height = 48, max?: number) => (
  <Waits
    label="Open pull requests by how long they have waited"
    items={items}
    height={height}
    max={max}
    emptyNote="The last one was merged yesterday"
    width={400}
    still
  />
);

const logNormal = (n: number, median: number, spread: number, seed: number) => {
  const r = rnd(seed);
  return times(n, () => {
    const z = Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());
    return Math.max(1 / 12, median * Math.exp(z * Math.log(spread)));
  });
};

const steps = (count: number): Step[] =>
  STEPS.map((s, i) => ({
    id: String(i),
    name: s.name,
    median: s.now,
    was: s.before,
    waits: logNormal(count, s.now, s.spread + 1.4, i + 3),
    before: logNormal(count, s.before, s.spread + 1.4, i + 30),
  }));

const rows: ApartRow[] = COMPARED.map((c, i) => ({
  id: String(i),
  name: c.name,
  what: c.counts,
  values: c.values,
  words: c.words,
}));

const apart = (names: string[], width: number) => (
  <HowFarApart
    label="How far each repository is from atlas"
    names={names}
    rows={rows.map((r) => ({
      ...r,
      values: r.values.slice(0, names.length),
      words: r.words?.slice(0, names.length),
    }))}
    width={width}
    labelWidth={width < 500 ? 120 : 200}
    valueWidth={width < 500 ? 54 : 84}
    rowHeight={width < 500 ? 38 : 42}
  />
);

const names = ["atlas", "fenwick", "kestrel", "tern"];

const gallery: Gallery = {
  title: "Drawings of work",
  stories: [
    {
      name: "How long things wait",
      width: 904,
      node: (
        <Frame>
          <Cell name="Nothing">{waits([])}</Cell>
          <Cell name="One">{waits([{ id: "one", hours: 5, mine: true }], 48, 10_500)}</Cell>
          <Cell name="47">{waits(few, 48, 10_500)}</Cell>
          <Cell name="1,284">{waits(many, 64, 56_000)}</Cell>
        </Frame>
      ),
    },
    {
      name: "How long steps take",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Six pull requests" width={620}>
            <Steps label="How long each step of a pull request takes" steps={steps(6)} still />
          </Cell>
          <Cell name="Normal" width={620}>
            <Steps label="How long each step of a pull request takes" steps={steps(909)} still />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "One mark each",
      width: 1320,
      node: (
        <Frame>
          {[
            [1, 24],
            [47, 110],
            [1000, 200],
            [48_200, 200],
          ].map(([count, size]) => (
            <Cell key={count} name={String(count)} width={290}>
              <OneMarkEach count={count!} size={size!} label={`${count} people`} />
            </Cell>
          ))}
        </Frame>
      ),
    },
    {
      name: "How far apart",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Two on a narrow page">{apart(names.slice(0, 2), 400)}</Cell>
          <Cell name="Three" width={840}>
            {apart(names.slice(0, 3), 840)}
          </Cell>
          <Cell name="Four, wide" width={1280}>
            {apart(names, 1280)}
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Not there yet",
      width: 1484,
      node: (
        <Frame>
          {(["hills", "river", "strata", "land"] as const).map((shape) => (
            <Cell key={shape} name={shape} width={320}>
              <NotThere shape={shape} />
            </Cell>
          ))}
        </Frame>
      ),
    },
    {
      name: "Work, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="How long things wait" width={326}>
            <Waits
              label="Open pull requests by how long they have waited"
              items={few}
              max={10_500}
              width={326}
              still
            />
          </Cell>
          <Cell name="How long steps take" width={326}>
            <Steps
              label="How long each step of a pull request takes"
              steps={steps(909)}
              labelWidth={120}
              width={326}
              still
            />
          </Cell>
          <Cell name="One mark each" width={326}>
            <OneMarkEach count={1000} size={200} label="1,000 reviews" />
          </Cell>
          <Cell name="Not there yet" width={326}>
            <NotThere shape="hills" width={326} />
          </Cell>
        </Frame>
      ),
    },
  ],
};

export default gallery;
