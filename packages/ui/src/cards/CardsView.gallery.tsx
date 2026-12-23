/// <reference types="vite/client" />
import { useState } from "react";
import type { Gallery } from "../../gallery/story";
import {
  CardsLoading,
  CardsMessage,
  CardsView,
  type CardChoices,
  type CardEntry,
} from "./CardsView";
import { composeCard } from "./compose";
import { CARD_FIXTURE } from "./fixture";
import { CARDS, sizeOf, type DrawnKind } from "./kinds";
import { DEFAULT_OPTIONS } from "./options";

const drawn = import.meta.glob<string>("./__snapshots__/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

const source = (name: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn[`./__snapshots__/${name}.svg`] ?? "")}`;

const GROUPS: [string, DrawnKind[]][] = [
  [
    "You",
    ["years", "year", "where", "languages", "still", "works", "milestone", "days", "numbers"],
  ],
  ["You in atlas", ["place"]],
  ["With somebody", ["versus"]],
  ["A repository", ["repository", "people", "land", "age", "release", "repo-numbers"]],
  ["An organisation", ["organisation"]],
];

const form = (kind: DrawnKind, shape: "card" | "strip" | "preview" = "card") => ({
  kind,
  shape,
  base: "",
  narrow: CARDS[kind].narrow,
  ...sizeOf(kind),
});

const entries: CardEntry[] = GROUPS.flatMap(([group, kinds]) =>
  kinds.map((kind) => {
    const draft = composeCard(kind, CARD_FIXTURE[kind] as never, {
      theme: "light",
      options: DEFAULT_OPTIONS,
      images: {},
      site: "commitscape.com",
    });
    const person = group === "You";
    return {
      id: kind,
      group,
      title: draft.title,
      line: draft.line,
      alt: draft.alt,
      href: draft.path,
      photo: person || kind === "place" || kind === "versus",
      forms: person
        ? [form(kind), form("strip", "strip"), form("preview", "preview")]
        : [form(kind)],
    };
  }),
);

function Page() {
  const [selected, setSelected] = useState("years");
  const [choices, setChoices] = useState<CardChoices>({
    colour: "land",
    shape: "card",
    both: true,
    narrow: true,
    photo: true,
  });
  return (
    <CardsView
      entries={entries}
      selected={selected}
      choices={choices}
      greeting="Hi, I am Maya"
      mode={document.documentElement.dataset.theme === "dark" ? "dark" : "light"}
      picture={(f, theme, narrow) => source(`${narrow ? "narrow-" : ""}${f.kind}-${theme}`)}
      snippet={
        '<a href="https://commitscape.com/u/mayachen">\n  <picture>\n    <img alt="Maya Chen, every year" src="https://commitscape.com/api/cards/u/mayachen/years.svg">\n  </picture>\n</a>'
      }
      download="#"
      elsewhere={[{ label: "Page", text: "https://commitscape.com/u/mayachen" }]}
      onSelect={setSelected}
      onChange={(next) => setChoices((c) => ({ ...c, ...next }))}
      onCopy={() => {}}
    />
  );
}

const gallery: Gallery = {
  title: "Cards page",
  stories: [
    { name: "Every year", width: 1440, height: 1300, node: <Page /> },
    { name: "Phone", width: 390, height: 1700, node: <Page /> },
    { name: "Loading", width: 1440, height: 600, node: <CardsLoading /> },
    {
      name: "Reading",
      width: 1440,
      height: 360,
      node: (
        <CardsMessage
          title="Reading @mayachen from GitHub"
          reason="The Cards appear here on their own within a minute."
        />
      ),
    },
    {
      name: "Nothing",
      width: 1440,
      height: 360,
      node: (
        <CardsMessage
          title="No Cards here"
          reason="This person has chosen to stay out, so they have no Cards."
        />
      ),
    },
  ],
};

export default gallery;
