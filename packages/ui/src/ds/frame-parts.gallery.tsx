import { HomeLine, Map01 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { TOTAL } from "../../gallery/atlas";
import { RepositoryTile } from "./RepositoryTile";
import { SidebarItem } from "./SidebarItem";
import { Switcher } from "./Switcher";
import { ViewTab } from "./ViewTab";
import { WindowButton } from "./WindowButton";
import { WindowMenu } from "./WindowMenu";

const STATES = [undefined, "hover", "focus"] as const;
const weeks = TOTAL.slice(-52);
const history = {
  firstDay: 17_961,
  days: TOTAL.flatMap((week) => Array<number>(7).fill(week / 7)),
};
const last = history.firstDay + history.days.length - 1;
const tiles: [string, readonly number[] | null][] = [
  ["atlas", weeks],
  ["quiet", TOTAL.slice(0, 52)],
  ["new", [...Array<number>(51).fill(0), 3]],
  ["None", null],
];

const noop = () => {};

export default {
  title: "Components frame",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Sidebar item" note="State: Default, Hover, Current, Focus">
            <div className="flex flex-wrap gap-6 bg-surface-canvas p-4">
              {(["default", "hover", "current", "focus"] as const).map((state) => (
                <div key={state} className="w-52">
                  <SidebarItem
                    icon={HomeLine}
                    label="Overview"
                    current={state === "current"}
                    data-preview={state === "hover" || state === "focus" ? state : undefined}
                  />
                </div>
              ))}
              <div className="w-52">
                <SidebarItem icon={Map01} label="Pull requests" count={47} shortcut="5" />
              </div>
              <div className="w-52">
                <SidebarItem
                  icon={Map01}
                  label="A name far too long for the sidebar to hold"
                  count={61_240}
                />
              </div>
            </div>
          </Specimen>
          <Specimen
            title="Switcher"
            note="Kind: Repository, You, Organisation. State: Default, Hover, Open"
          >
            {(["repository", "you", "organisation"] as const).map((kind) => (
              <div key={kind} className="flex w-full gap-6">
                {([undefined, "hover", "open"] as const).map((state) => (
                  <div key={state ?? "default"} className="w-52">
                    <Switcher
                      kind={kind}
                      owner="northwind"
                      weeks={weeks}
                      name={
                        kind === "repository" ? "atlas" : kind === "you" ? "Maya Chen" : "Northwind"
                      }
                      data-preview={state}
                    />
                  </div>
                ))}
              </div>
            ))}
            <div className="w-52">
              <Switcher
                kind="repository"
                owner="a-very-long-organisation-name"
                name="terrain-elevation-reference-models"
                weeks={null}
              />
            </div>
          </Specimen>
          <Specimen title="View tab" note="State: Default, Hover, Current, Focus">
            {([...STATES, "current"] as const).map((state) => (
              <ViewTab
                key={state ?? "default"}
                label="Open"
                count={47}
                current={state === "current"}
                data-preview={state === "current" ? undefined : state}
              />
            ))}
          </Specimen>
          <Specimen title="Window button" note="State: Default, Hover, Open, Fixed">
            <WindowButton label="12 months" since="since 10 Dec 2025" />
            <WindowButton label="12 months" since="since 10 Dec 2025" data-preview="hover" />
            <WindowButton label="12 months" since="since 10 Dec 2025" data-preview="open" />
            <WindowButton label="All of it" since="since 07:42 today" fixed />
          </Specimen>
          <Specimen title="Window menu">
            <WindowMenu
              spans={[
                { value: "30d", label: "30 days", commits: 238 },
                { value: "90d", label: "90 days", commits: 726 },
                { value: "1y", label: "12 months", commits: 2184 },
                { value: "all", label: "All of it", commits: 9412 },
              ]}
              value="1y"
              onSpan={noop}
              history={history}
              range={{ from: last - 365, to: last }}
              onRange={noop}
            />
          </Specimen>
          <Specimen title="Repository tile" note="A year as a small hill. None has no Report yet.">
            {tiles.map(([name, year]) => (
              <RepositoryTile key={name} weeks={year} label={name} />
            ))}
            <RepositoryTile weeks={weeks} size={36} label="atlas at 36" />
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
