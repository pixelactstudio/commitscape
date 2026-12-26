import { useState } from "react";
import type { Crowd, Outline } from "@commitscape/data";
import type { Gallery } from "../../../gallery/story";
import { PEOPLE, type PersonId } from "../../../gallery/atlas/history";
import {
  CROWD_48,
  CROWD_4000,
  CROWD_LIVES,
  CROWD_MAYA,
  CROWD_REVIEWS,
  CROWD_START,
  CROWD_TINY,
} from "../../../gallery/atlas/crowd";
import { END } from "../../../gallery/atlas/random";
import { PeopleSkeleton } from "../People";
import { PeopleEmpty } from "./Everyone";
import { rowOfLife, type RowContext } from "./lines";
import { PeopleView, type ReadLives } from "./PeopleView";
import type { Reviewing } from "./ReviewsPane";
import { Solo } from "./Solo";
import type { PeopleState } from "./state";
import { Thousands } from "./Thousands";
import { PeopleTrouble } from "./Trouble";

const ANCHOR = END / 1000;

const YEAR = ANCHOR - 365 * 86_400;

const READ = new Map(CROWD_REVIEWS.people.map((p) => [p.login, p.reviewed]));

const context = (crowd: Crowd): RowContext => ({
  weeks: crowd.weeks,
  you: CROWD_MAYA.person.id,
  loginOf: (person) => person.login ?? null,
  reviewsOf: (login) => (login === null ? null : (READ.get(login) ?? 0)),
});

const LINKS = { href: () => "#", onOpen: () => {}, folder: () => "#" };

const NoLives: ReadLives = ({ children }) => children(new Map());

const LEFT: Outline["left_behind"] = {
  folder: "packages/devtools",
  lines: 4200,
  commits: 310,
  gone_share: 0.8,
  owner: { person: CROWD_LIVES[0]!.person, commits: 250, share: 0.81, state: "gone" },
  owner_last: CROWD_LIVES[0]!.last,
  since: CROWD_START,
  next: { person: CROWD_MAYA.person, commits: 22, share: 0.07 },
};

const START: PeopleState = { all: false, find: "", state: "active", year: null, more: 0 };

function List({
  crowd,
  reviews = CROWD_REVIEWS,
  start = START,
}: {
  crowd: Crowd;
  reviews?: Reviewing;
  start?: PeopleState;
}) {
  const [view, setView] = useState(start);
  return (
    <PeopleView
      repo="atlas"
      crowd={crowd}
      window="1y"
      since={YEAR}
      anchor={ANCHOR}
      reader={CROWD_MAYA}
      context={context(crowd)}
      directory={null}
      reviews={reviews}
      reviewers={{
        nameOf: (login) =>
          login === "maya" ? "You" : (PEOPLE[login as PersonId]?.split(" ")[0] ?? login),
        isYou: (login) => login === "maya",
        href: () => "#",
      }}
      left={LEFT}
      view={view}
      onView={(change) => setView((v) => ({ ...v, ...change }))}
      links={LINKS}
      Lives={NoLives}
    />
  );
}

function Huge() {
  const [view, setView] = useState(START);
  return (
    <Thousands
      repo="atlas"
      crowd={CROWD_4000}
      window="1y"
      anchor={ANCHOR}
      context={context(CROWD_4000)}
      directory={null}
      view={view}
      onView={(change) => setView((v) => ({ ...v, ...change }))}
      links={LINKS}
      Lives={NoLives}
    />
  );
}

const solo = (
  <Solo
    person={rowOfLife(CROWD_MAYA, context(CROWD_48))}
    window="1y"
    days={Array.from({ length: 364 }, (_, i) => (i % 7 < 5 && i % 3 ? (i % 11) + 1 : 0))}
    folders={6}
    unowned={{ lines: 0, share: 0 }}
    bots={34}
    reviews={null}
    href="#"
  />
);

export default {
  title: "People",
  stories: [
    { name: "First twelve", width: 1198, node: <List crowd={CROWD_48} /> },
    {
      name: "All 48",
      width: 1198,
      node: <List crowd={CROWD_48} start={{ ...START, all: true }} />,
    },
    { name: "Tablet", width: 820, node: <List crowd={CROWD_48} /> },
    { name: "Phone", width: 390, node: <List crowd={CROWD_48} /> },
    { name: "Tiny", width: 1198, node: <List crowd={CROWD_TINY} /> },
    { name: "Reviews failed", width: 1198, node: <List crowd={CROWD_48} reviews="failed" /> },
    { name: "Four thousand", width: 1198, node: <Huge /> },
    { name: "Four thousand phone", width: 390, node: <Huge /> },
    { name: "One person", width: 1198, node: solo },
    { name: "One person phone", width: 390, node: solo },
    {
      name: "Nobody",
      width: 1198,
      node: (
        <PeopleEmpty
          title="Nobody has committed to atlas yet"
          note="Its people show here once someone does."
        />
      ),
    },
    { name: "Loading", width: 1198, node: <PeopleSkeleton /> },
    { name: "Loading phone", width: 390, node: <PeopleSkeleton /> },
    {
      name: "Failed",
      width: 1198,
      node: <PeopleTrouble missing={false} onRetry={() => {}} />,
    },
  ],
} satisfies Gallery;
