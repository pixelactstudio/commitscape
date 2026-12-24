import type { ReactNode } from "react";
import { Image01, Share07, SwitchHorizontal01 } from "@untitledui/icons";
import { VERSUS_SPANS, type VersusFull, type VersusPerson } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { DAY, END, sum, VERSUS_VIEWS } from "../../gallery/atlas";
import { Button } from "../ds";
import { PersonFrame } from "../person/gallery-frame";
import {
  identity,
  JORDAN,
  JORDAN_CALENDAR,
  JORDAN_CHECKS,
  MAYA_CALENDAR,
  MAYA_CHECKS,
  NOW,
  TOGETHER,
} from "../person/sample";
import { VersusView, type VersusViewProps } from "./VersusView";

const value = (name: string, side: "mine" | "theirs") =>
  VERSUS_VIEWS.find((v) => v.name === name)?.[side] ?? 0;

const side = (
  who: "mine" | "theirs",
  calendar: { firstDay: number; days: number[] },
  checks: typeof MAYA_CHECKS,
): VersusPerson => {
  const days = calendar.days.slice(-364);
  const window = {
    contributions: sum(days),
    activeDays: value("Active days", who),
    longestStreak: value("Longest streak", who),
    prsMerged: value("Pull requests merged", who),
    linesAdded: value("Lines added", who),
    hoursToMerge: value("Time to merge", who),
  };
  const counted = {
    commits: value("Commits", who),
    reviews: value("Reviews given", who),
  };
  return {
    identity: who === "mine" ? identity() : JORDAN,
    totals: {
      prsOpened: 0,
      prsMerged: window.prsMerged,
      prsClosed: 0,
      prsOpen: 0,
      reviews: counted.reviews,
      commits: counted.commits,
      issues: 0,
      hidden: 0,
      linesAdded: window.linesAdded,
      linesRemoved: 0,
      hoursToMerge: window.hoursToMerge,
      activeDays: window.activeDays,
      longestStreak: window.longestStreak,
      currentStreak: 0,
      contributions: window.contributions,
    },
    surviving: value("Lines that still run", who),
    lastYear: { firstDay: END / DAY - days.length + 1, days },
    years: [],
    languages: [],
    archetypes: checks.map((c) => ({ id: c.id, title: c.title, rule: c.rule })),
    achievements: [],
    repositories: 26,
    read: { prs: 100, prsTotal: 100, complete: true },
    windows: Object.fromEntries(
      Object.keys(VERSUS_SPANS).map((s) => [s, window]),
    ) as VersusPerson["windows"],
    counted: Object.fromEntries(
      Object.keys(VERSUS_SPANS).map((s) => [s, counted]),
    ) as VersusPerson["counted"],
  };
};

const a = side("mine", MAYA_CALENDAR, MAYA_CHECKS);
const b = side("theirs", JORDAN_CALENDAR, JORDAN_CHECKS);

export const v: VersusFull = {
  a: { identity: a.identity, totals: a.totals, surviving: a.surviving },
  b: { identity: b.identity, totals: b.totals, surviving: b.surviving },
  rows: [],
  people: { a, b },
  shared: [],
  between: null,
};

const waiting = (p: VersusPerson, ended: "reading" | "failed"): VersusPerson => ({
  ...p,
  read: {
    prs: 0,
    prsTotal: 100,
    complete: false,
    reading: ended === "reading",
    failed: ended === "failed",
  },
  windows: undefined,
  counted: undefined,
  totals: { ...p.totals, linesAdded: null, hoursToMerge: null },
});

const partly = (ended: "reading" | "failed"): VersusFull => ({
  ...v,
  people: { a, b: waiting(b, ended) },
});

const picker = (
  <Button size="sm" icon={SwitchHorizontal01}>
    Somebody else
  </Button>
);

const base: VersusViewProps = { v, you: "a", span: "1y", now: NOW, together: TOGETHER, picker };

const framed = (node: ReactNode) => (
  <PersonFrame
    phoneActions
    title="Versus"
    actions={
      <>
        <Button size="sm" icon={Image01}>
          Make a Card
        </Button>
        <Button size="sm" icon={Share07}>
          Share
        </Button>
      </>
    }
  >
    {node}
  </PersonFrame>
);

const gallery: Gallery = {
  title: "Versus",
  stories: [
    { name: "Two", width: 1440, height: 1827, node: framed(<VersusView {...base} />) },
    { name: "Two 820", width: 820, height: 1900, node: framed(<VersusView {...base} />) },
    { name: "Two phone", width: 390, height: 1420, node: framed(<VersusView {...base} />) },
    {
      name: "Still reading",
      width: 1440,
      height: 1827,
      node: framed(<VersusView {...base} v={partly("reading")} you={null} together="loading" reading />),
    },
    {
      name: "A part failed",
      width: 1440,
      height: 1827,
      node: framed(
        <VersusView
          {...base}
          v={partly("failed")}
          together="failed"
          failed
          onRetry={() => {}}
        />,
      ),
    },
  ],
};

export default gallery;
