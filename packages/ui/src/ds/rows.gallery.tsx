import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { CodeFold, CodeLine } from "./CodeLine";
import { CommitRow } from "./CommitRow";
import { FeedRow } from "./FeedRow";
import { GroupHeader } from "./GroupHeader";
import { NeedRow } from "./NeedRow";
import { PackageRow } from "./PackageRow";
import { PullRow } from "./PullRow";
import { ReleaseRow } from "./ReleaseRow";
import { Step } from "./Step";

const noop = () => {};
const STATES = [undefined, "hover", "focus"] as const;
const LONG =
  "Server actions for nested forms, with the files that came with them and a title nobody cut short";

export default {
  title: "Components rows",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen
            title="Need row"
            note="Level: Normal, Act. State: Default, Hover, Focus, Done"
            wide
          >
            <div className="w-215">
              {([...STATES, "done"] as const).map((state) => (
                <NeedRow
                  key={state ?? "default"}
                  title="Review “Server actions for nested forms”"
                  reason="Priya Nair asked for your review. 14 files, 412 lines."
                  where="northwind/atlas"
                  age="1h"
                  done={state === "done"}
                  data-preview={state === "done" ? undefined : state}
                  href="#"
                  action={{ label: "Review", onClick: noop }}
                  onUndo={noop}
                />
              ))}
              <NeedRow
                act
                title="golang.org/x/net 0.17.0 has a known vulnerability"
                reason="High severity. 0.23.0 fixes it."
                where="northwind/atlas"
                age="3d"
                href="#"
                action={{ label: "Open", onClick: noop }}
              />
            </div>
          </Specimen>
          <Specimen title="Feed row">
            <div className="flex w-73 flex-col gap-3">
              <FeedRow
                person={{ name: "Jordan Ellis" }}
                text="Jordan Ellis merged “Cache the route manifest”"
                when="12 minutes ago in atlas"
              />
              <FeedRow text="atlas 3.4.0 was released" when="Yesterday" />
            </div>
          </Specimen>
          <Specimen title="Group header" note="Open: Yes, No. State: Default, Hover, Focus" wide>
            <div className="w-200">
              {[true, false].map((open) =>
                STATES.map((state) => (
                  <GroupHeader
                    key={`${open}-${state ?? "default"}`}
                    title="Waits for you"
                    count={4}
                    note="Your review, your reply or your merge"
                    open={open}
                    data-preview={state}
                  />
                )),
              )}
            </div>
          </Specimen>
          <Specimen title="Pull row" wide>
            <div className="w-200">
              {([...STATES, "selected"] as const).map((state) => (
                <PullRow
                  key={state ?? "default"}
                  number={2852}
                  title="Server actions for nested forms"
                  checks="passed"
                  labels={["server", "actions", "forms"]}
                  author={{ name: "Priya Nair" }}
                  lines={412}
                  reviewers={[{ name: "Maya Chen" }, { name: "Jordan Ellis" }]}
                  waiting="1h"
                  selected={state === "selected"}
                  data-preview={state === "selected" ? undefined : state}
                  href="#"
                />
              ))}
              <PullRow
                number={2851}
                title={LONG}
                checks="failed"
                author={{ name: "Kenji Watanabe" }}
                lines={61_240}
                waiting="12d"
                href="#"
              />
              <PullRow
                number={4}
                title="Remove the old polyfills"
                checks="running"
                labels={["chore"]}
                author={{ name: "J" }}
                lines={8}
                waiting="3m"
                href="#"
              />
              <PullRow
                number={2849}
                title="Typo"
                checks="none"
                author={{ name: "Ines Varga" }}
                lines={1}
                waiting="now"
                href="#"
              />
            </div>
            <div className="w-100">
              <PullRow
                number={2852}
                title={LONG}
                checks="passed"
                labels={["server"]}
                author={{ name: "Priya Nair" }}
                lines={412}
                waiting="1h"
                href="#"
              />
            </div>
          </Specimen>
          <Specimen title="Commit row" wide>
            <div className="w-175">
              {([...STATES, "selected"] as const).map((state) => (
                <CommitRow
                  key={state ?? "default"}
                  title="Cache the route manifest"
                  author={{ name: "Jordan Ellis" }}
                  folder="Performance in router"
                  pull={2851}
                  added={214}
                  removed={61}
                  time="11:28"
                  selected={state === "selected"}
                  data-preview={state === "selected" ? undefined : state}
                  href="#"
                />
              ))}
              <CommitRow
                title={LONG}
                author={{ name: "Kenji Watanabe" }}
                folder="Chore in a/very/long/folder/name"
                added={120_000}
                removed={98_000}
                time="08:31"
                href="#"
              />
            </div>
          </Specimen>
          <Specimen title="Release row" wide>
            <div className="w-214">
              {STATES.map((state) => (
                <ReleaseRow
                  key={state ?? "default"}
                  version="3.4.0"
                  what="Server actions, and a faster matcher"
                  day="28 Nov 2026"
                  gap="23 days"
                  commits={214}
                  yours={31}
                  data-preview={state}
                  href="#"
                />
              ))}
            </div>
          </Specimen>
          <Specimen title="Package row" wide>
            <div className="w-300">
              {(["act", "plan", "watch", "fine"] as const).map((need) => (
                <PackageRow
                  key={need}
                  need={need}
                  name="golang.org/x/net"
                  used="0.17.0"
                  latest="0.23.0"
                  behind="6 releases, 11 months"
                  runs="Production"
                  files="14"
                  addedBy="Jordan Ellis"
                  href="#"
                />
              ))}
              <PackageRow
                need="fine"
                name="@northwind/a-package-with-a-very-long-name-indeed"
                used="12.0.0-beta.4"
                latest={null}
                behind="Not known"
                runs="Build only"
                files="1"
                addedBy="You"
                data-preview="hover"
                href="#"
              />
              <PackageRow
                need="watch"
                name="domlite"
                used="2.1.0"
                latest="2.1.0"
                behind="No release in 14 months"
                runs="Production"
                files="3"
                addedBy="Ines Varga"
                data-preview="focus"
                href="#"
              />
            </div>
          </Specimen>
          <Specimen title="Step">
            <ol className="flex w-150">
              <Step state="done" title="Opened" when="Monday 09:12" />
              <Step state="now" title="In review" when="1 day so far" />
              <Step state="next" title="Merged" when="Not yet" last />
            </ol>
          </Specimen>
          <Specimen title="Code line" wide>
            <div className="w-205 overflow-hidden">
              <CodeLine kind="context" oldNumber={41} newNumber={41}>
                {"  const route = match(url);"}
              </CodeLine>
              <CodeLine kind="removed" oldNumber={42}>
                {"  return load(route);"}
              </CodeLine>
              <CodeLine kind="added" newNumber={42}>
                {"  return cache.get(route) ?? load(route);"}
              </CodeLine>
              <CodeFold lines={38} onOpen={noop} />
              <CodeLine kind="file" newNumber={81} blame="You, 3 weeks ago">
                {"export function match(url: URL) {"}
              </CodeLine>
            </div>
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
