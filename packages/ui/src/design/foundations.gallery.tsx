import type { Gallery } from "../../gallery/story";
import { commitscapeTheme } from "../theme";
import { TEXT_STYLES } from "./tokens";

const GROUPS: [name: string, why: string, names: string[]][] = [
  [
    "Surfaces",
    "Three heights. The sidebar lies on the canvas, a page is one sheet, a menu is raised.",
    ["canvas", "sheet", "raised", "sunken", "hover", "selected", "current"].map(
      (n) => `surface-${n}`,
    ),
  ],
  [
    "Lines",
    "Panes are divided by lines, not boxed in cards.",
    ["subtle", "default", "strong", "control"].map((n) => `line-${n}`),
  ],
  [
    "Text",
    "Three strengths. A fourth would not be readable.",
    ["primary", "secondary", "tertiary", "disabled", "inverse", "you", "act", "watch"].map(
      (n) => `text-${n}`,
    ),
  ],
  [
    "Action and status",
    "Ink is the only colour of an action. Two states have a colour, because two states need you.",
    [
      "action-fill",
      "action-fill-hover",
      "status-act",
      "status-act-soft",
      "status-watch",
      "status-watch-soft",
      "brand-mark",
    ],
  ],
  [
    "Data",
    "The land ramp is an amount, less to more, from deep water to dry grass.",
    [
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => `data-amount-${n}`),
      "data-hill-foot",
      "data-hill-low",
      "data-hill-mid",
      "data-hill-high",
      "data-hill-crest",
      "data-you",
      "data-you-soft",
      "data-you-line",
      "data-track",
      "data-ground",
      "data-held",
      "data-quiet",
      "data-rest",
    ],
  ],
];

const Swatch = ({ name, scheme }: { name: string; scheme: "light" | "dark" }) => (
  <span
    className="flex w-20 justify-center rounded-md border border-line-default bg-surface-canvas py-1"
    data-scheme={scheme}
    data-astryx-theme={commitscapeTheme.name}
  >
    <span className="h-4.5 w-11 rounded-xs" style={{ background: `var(--${name})` }} />
  </span>
);

const Colour = (
  <div className="grid grid-cols-2 gap-x-16 gap-y-10 p-12">
    {GROUPS.map(([group, why, names]) => (
      <div key={group}>
        <h2 className="type-heading-16 m-0">{group}</h2>
        <p className="type-body-14 m-0 pb-3 text-secondary">{why}</p>
        {names.map((name) => (
          <div key={name} className="flex h-11 items-center gap-4 border-t border-line-subtle">
            <span className="type-label-12-medium w-40">{name.replace("-", "/")}</span>
            <Swatch name={name} scheme="light" />
            <Swatch name={name} scheme="dark" />
          </div>
        ))}
      </div>
    ))}
  </div>
);

const SAMPLES: [style: keyof typeof TEXT_STYLES, utility: string, text: string][] = [
  ["title-36", "type-title-36", "atlas"],
  ["title-28", "type-title-28", "Six things wait for you"],
  ["heading-20", "type-heading-20", "Render passed router in August"],
  ["heading-16", "type-heading-16", "Three people made 82% of the commits"],
  ["body-14", "type-body-14", "A TypeScript web framework: file routes, streaming render."],
  ["body-14-medium", "type-body-14-medium", "Server actions for nested forms"],
  ["small-13", "type-small-13", "Priya Nair asked for your review. 14 files, 412 lines."],
  ["small-13-medium", "type-small-13-medium", "4 for you"],
  ["figure-28", "type-figure-28", "2,184"],
  ["figure-20", "type-figure-20", "1,422"],
  ["label-12", "type-label-12", "packages/router/src"],
  ["label-12-medium", "type-label-12-medium", "loaders.test.ts 64%"],
  ["code-12", "type-code-12", "a91f3c2"],
  ["display-64", "type-display-64", "any repository"],
  ["display-40", "type-display-40", "Put it where people will see it"],
  ["body-18", "type-body-18", "commitscape reads the history of a repository and draws it."],
  ["body-16", "type-body-16", "Priya Nair asked for your review. 14 files, 412 lines."],
  ["body-16-medium", "type-body-16-medium", "Server actions for nested forms"],
  ["label-14", "type-label-14", "v3.4.0"],
  ["label-14-medium", "type-label-14-medium", "router 612"],
  ["code-14", "type-code-14", "npx commitscape"],
];

const Type = (
  <div className="p-12">
    <h1 className="type-title-28 m-0 pb-6">Type</h1>
    {SAMPLES.map(([style, utility, text]) => (
      <div key={style} className="flex items-center gap-6 border-t border-line-subtle py-3.5">
        <span className="type-label-12-medium w-32">{style}</span>
        <span className="type-label-12 w-16 text-tertiary">
          {TEXT_STYLES[style].size} on {TEXT_STYLES[style].leading}
        </span>
        <span className={utility}>{text}</span>
      </div>
    ))}
  </div>
);

export default {
  title: "Foundations",
  stories: [
    { name: "Colour", width: 1720, node: Colour },
    { name: "Type", width: 1214, node: Type },
  ],
} satisfies Gallery;
