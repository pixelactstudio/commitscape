import { ESTATE } from "../../gallery/atlas/drawings";
import { rnd, times } from "../../gallery/atlas/random";
import type { Gallery } from "../../gallery/story";
import { Estate } from "./Estate";

const SEVEN = [
  "atlas-cli",
  "billing",
  "vscode-atlas",
  "forms",
  "brand",
  "starter-shop",
  "infra",
];

const MANY = () => {
  const r = rnd(31);
  return times(120, (i) => {
    const x = r();
    return {
      name: `project-${i + 1}`,
      lines: Math.round(6 + r() * r() * 220) * 1_000,
      changes: Math.round(20 + r() * 600),
      owners: x < 0.04 ? [] : x < 0.3 ? ["Sam Okafor"] : ["Sam Okafor", "Oda Lindqvist"],
    };
  });
};

const gallery: Gallery = {
  title: "Drawings/Who looks after what",
  stories: [
    {
      name: "Two projects",
      width: 400,
      height: 230,
      node: (
        <Estate
          label="A company of two"
          projects={[
            { name: "shop", lines: 24_000, changes: 310, owners: ["Oda Lindqvist", "Sam Okafor"] },
            { name: "site", lines: 6_000, changes: 22, owners: ["Oda Lindqvist"] },
          ]}
          height={230}
        />
      ),
    },
    {
      name: "Seven of eighteen",
      width: 400,
      height: 230,
      node: (
        <Estate
          label="Northwind"
          projects={ESTATE.filter((p) => SEVEN.includes(p.name))}
          height={230}
        />
      ),
    },
    {
      name: "120 projects",
      width: 400,
      height: 230,
      node: <Estate label="A great many" projects={MANY()} height={230} />,
    },
  ],
};

export default gallery;
