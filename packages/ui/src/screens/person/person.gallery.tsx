import { useState } from "react";
import type { Gallery } from "../../../gallery/story";
import {
  CROWD_LIVES,
  CROWD_MAYA,
  CROWD_REVIEWS,
  PERSON_JORDAN,
  PERSON_MERGED,
  PERSON_NEW,
} from "../../../gallery/atlas/crowd";
import { END } from "../../../gallery/atlas/random";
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
};

function One(props: Partial<PersonViewProps>) {
  const [showAll, setShowAll] = useState(false);
  return (
    <PersonView
      parts={PERSON_JORDAN}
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

const nothing = (
  <One parts={PERSON_NEW} login={null} merged={null} reviews={null} readerLogin={null} />
);

export default {
  title: "One person",
  stories: [
    { name: "Jordan", width: 1198, node: <One /> },
    { name: "Tablet", width: 820, node: <One /> },
    { name: "Phone", width: 390, node: <One /> },
    { name: "You", width: 1198, node: <One you readerId={PERSON_JORDAN.person.id} /> },
    { name: "Gone and new", width: 1198, node: nothing },
    { name: "Gone and new phone", width: 390, node: nothing },
    { name: "Pulls failed", width: 1198, node: <One reviews="failed" merged="failed" /> },
    { name: "Loading", width: 1198, node: <PeopleSkeleton /> },
  ],
} satisfies Gallery;
