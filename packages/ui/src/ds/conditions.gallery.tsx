import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { AddressField } from "./AddressField";
import { ChartTooltip } from "./ChartTooltip";
import { NoMatch } from "./NoMatch";
import { NotReadYet } from "./NotReadYet";
import { Notice, type NoticeKind } from "./Notice";
import { ReasonToSignIn } from "./ReasonToSignIn";
import { SkeletonRow } from "./SkeletonRow";
import { Swatch } from "./Swatch";
import { Toast } from "./Toast";
import { WhatIsThis } from "./WhatIsThis";

const noop = () => {};
const NOTICES: [NoticeKind, string, string | undefined][] = [
  ["reading", "Reading the history: 41% of 61,240 commits", undefined],
  ["partial", "Lines are still being counted", undefined],
  ["old", "Read 3 days ago", "Read again"],
  ["offline", "No connection. What you see was read at 11:28.", "Try again"],
  ["failed", "The last read did not finish", "Try again"],
  ["private", "This repository is private now", "Sign in"],
  [
    "renamed",
    "northwind/atlas-router is northwind/atlas now. Old links, Cards and pins go on working.",
    "Copy the new address",
  ],
];

export default {
  title: "Components conditions",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Notice" wide>
            <div className="w-215">
              {NOTICES.map(([kind, words, action]) => (
                <Notice
                  key={kind}
                  kind={kind}
                  action={action ? { label: action, onClick: noop } : undefined}
                >
                  {words}
                </Notice>
              ))}
            </div>
          </Specimen>
          <Specimen title="No match" wide>
            <NoMatch
              className="w-200"
              title="No pull request matches"
              reason="Nothing is open with the label “i18n” by Priya Nair."
              onClear={noop}
              elsewhere={{ label: "Look in the merged ones", href: "#" }}
            />
          </Specimen>
          <Specimen title="Skeleton row" wide>
            <div className="w-200">
              <SkeletonRow />
              <SkeletonRow shape="two" />
              <SkeletonRow shape="chart" />
            </div>
          </Specimen>
          <Specimen title="Not read yet">
            {(["hills", "river", "strata", "land"] as const).map((shape) => (
              <div key={shape} className="w-90">
                <NotReadYet shape={shape} />
              </div>
            ))}
          </Specimen>
          <Specimen title="Toast">
            <Toast text="Link copied" action={{ label: "Undo", onClick: noop }} />
            <Toast
              kind="working"
              text="Making the picture"
              action={{ label: "Hide", onClick: noop }}
            />
            <Toast
              kind="failed"
              text="Three are pinned already"
              action={{ label: "Choose one to unpin", onClick: noop }}
            />
            <Toast phone text="Link copied" action={{ label: "Undo", onClick: noop }} />
          </Specimen>
          <Specimen title="Chart tooltip">
            <ChartTooltip
              title="Week of 17 August"
              rows={[{ tone: "amount", label: "Commits", value: "38" }]}
            />
            <ChartTooltip
              title="Week of 17 August"
              rows={[
                { tone: "you", label: "You", value: "12" },
                { tone: "rest", label: "Everybody else", value: "26" },
              ]}
            />
          </Specimen>
          <Specimen title="Swatch">
            {(["land", "sea", "ink"] as const).map((ramp) => (
              <div key={ramp} className="flex gap-3">
                <Swatch ramp={ramp} />
                <Swatch ramp={ramp} data-preview="hover" />
                <Swatch ramp={ramp} chosen />
                <Swatch ramp={ramp} data-preview="focus" />
              </div>
            ))}
          </Specimen>
          <Specimen title="Address field" wide>
            <AddressField size="lg" value="" onChange={noop} onOpen={noop} />
            <AddressField value="" onChange={noop} onOpen={noop} />
            <AddressField value="northwind/atlas" onChange={noop} onOpen={noop} />
            <AddressField value="northwind/atlas" onChange={noop} onOpen={noop} busy />
            <AddressField
              value="northwind/atlsa"
              onChange={noop}
              onOpen={noop}
              error="GitHub has no repository with this name."
            />
          </Specimen>
          <Specimen title="What is this and Reason to sign in">
            <div className="w-52">
              <WhatIsThis href="#" />
            </div>
            <div className="w-52">
              <ReasonToSignIn repository="atlas" onSignIn={noop} />
            </div>
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
