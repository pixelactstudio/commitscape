import { Suspense } from "react";
import { WEEK, type DataSource, type Digest } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { SourceContext } from "../data";
import type { Route } from "../route";
import { DigestScreen } from "./Digest";

const END = 1_765_324_800;
const DAY = 86_400;
const FROM = END - WEEK;

const WEEKLY: Digest = {
  repo: "northwind/atlas",
  from: FROM,
  to: END - 1,
  latest: FROM,
  commits: 58,
  bots: 6,
  people: 11,
  new_people: [
    {
      person: { id: 9, name: "Aiyana Cole", colour: null, login: null },
      first: FROM + DAY,
      commits: 3,
    },
  ],
  pulls: {
    merged: 23,
    list: [
      { number: 2851, title: "Cache the route manifest", author: "jordanellis", merged_at: END },
      {
        number: 2845,
        title: "Accept form data over two megabytes in actions",
        author: "priya-nair",
        merged_at: END,
      },
      {
        number: 2843,
        title: "Show the nearest boundary when a loader throws",
        author: "mayachen",
        merged_at: END,
      },
    ],
  },
  pulls_note: null,
  releases: [{ tag: "v3.4.0", at: END - DAY, url: null }],
  issues_note: "Issues are not counted in the digest.",
  vitals: {
    now: { week: FROM, status: "active", maintainers: 8, bus_factor: 3 },
    before: { week: FROM - WEEK, status: "active", maintainers: 8, bus_factor: 4 },
    changes: ["Bus Factor went from 4 to 3."],
  },
};

const source = (id: string, digest: Digest) =>
  ({ id, get: async () => digest }) as unknown as DataSource;

const screen = (from: DataSource, route: Partial<Route> = {}) => (
  <SourceContext value={from}>
    <div className="bg-surface-sheet">
      <Suspense>
        <DigestScreen
          meta={{} as never}
          route={{ screen: "digest", ...route }}
          go={() => {}}
          params={{}}
        />
      </Suspense>
    </div>
  </SourceContext>
);

const week = source("gallery-digest", WEEKLY);

export default {
  title: "Pages/Digest",
  stories: [
    { name: "A week", width: 1198, node: screen(week) },
    { name: "A week, 820 wide", width: 726, node: screen(week) },
    { name: "A week on a phone", width: 390, node: screen(week) },
    {
      name: "A quiet week",
      width: 1198,
      node: screen(
        source("gallery-digest-quiet", {
          ...WEEKLY,
          commits: 0,
          bots: 0,
          people: 0,
          new_people: [],
          pulls: null,
          pulls_note: "Pull requests were not read for this week.",
          releases: [],
          vitals: { now: null, before: null, changes: [] },
        }),
      ),
    },
  ],
} satisfies Gallery;
