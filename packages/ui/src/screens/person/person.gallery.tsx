import { useState } from "react";
import { HomeLine, Users01 } from "@untitledui/icons";
import type { Gallery } from "../../../gallery/story";
import {
  CROWD_LIVES,
  CROWD_MAYA,
  CROWD_REVIEWS,
  PERSON_JORDAN,
  PERSON_MERGED,
  PERSON_NEW,
} from "../../../gallery/atlas/crowd";
import { TOTAL } from "../../../gallery/atlas";
import { END } from "../../../gallery/atlas/random";
import { Frame, PageBar, type FrameNav } from "../../ds";
import { PeopleSkeleton } from "../People";
import { PersonView, type PersonViewProps } from "./PersonView";

const OTHERS = new Map(
  CROWD_LIVES.flatMap((l) =>
    l.person.login ? [[l.person.login, { name: l.person.name, id: l.person.id }] as const] : [],
  ),
);

const LINKS: PersonViewProps["links"] = {
  person: () => "#",
  commits: "#",
  terrain: "#",
  risk: "#",
  pullsBy: () => "#",
  pull: () => "#",
  folder: () => "#",
  onFile: () => {},
  onPlace: () => {},
  place: "Terrain",
};

function One(props: Partial<PersonViewProps>) {
  const [showAll, setShowAll] = useState(false);
  return (
    <PersonView
      parts={PERSON_JORDAN}
      whole={null}
      repo="atlas"
      window="1y"
      anchor={END / 1000}
      login="jordan"
      you={false}
      readerLogin="maya"
      readerId={CROWD_MAYA.person.id}
      reviews={CROWD_REVIEWS}
      merged={{ mine: PERSON_MERGED, all: 1210 }}
      others={OTHERS}
      showAll={showAll}
      onShowAll={() => setShowAll(true)}
      links={LINKS}
      {...props}
    />
  );
}

const nav: FrameNav = {
  home: "#",
  onSearch: () => {},
  top: [{ id: "home", label: "Home", icon: HomeLine, href: "#" }],
  groups: [{ items: [{ id: "people", label: "People", icon: Users01, href: "#", current: true }] }],
  switcher: {
    kind: "repository",
    owner: "northwind",
    name: "atlas",
    weeks: TOTAL.slice(-52),
    choices: [],
  },
  account: { name: "Maya Chen", login: null, items: [] },
  place: "northwind/atlas",
  page: "Jordan Ellis",
  homeEntry: { href: "#", waiting: 6 },
  others: [],
};

const nothing = (
  <One parts={PERSON_NEW} login={null} merged={null} reviews={null} readerLogin={null} />
);

export default {
  title: "One person",
  stories: [
    { name: "Jordan", width: 1198, node: <One /> },
    { name: "Tablet", width: 820, node: <One /> },
    {
      name: "Phone",
      width: 390,
      node: (
        <Frame nav={nav}>
          <PageBar title="Jordan Ellis" crumb={{ page: "People", href: "#" }} />
          <One />
        </Frame>
      ),
    },
    { name: "You", width: 1198, node: <One you readerId={PERSON_JORDAN.person.id} /> },
    { name: "Gone and new", width: 1198, node: nothing },
    { name: "Gone and new phone", width: 390, node: nothing },
    { name: "Pulls failed", width: 1198, node: <One reviews="failed" merged="failed" /> },
    { name: "Loading", width: 1198, node: <PeopleSkeleton /> },
  ],
} satisfies Gallery;
