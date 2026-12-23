import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { Fact } from "./Fact";
import { Finding } from "./Finding";
import { Metric } from "./Metric";
import { PaneHeader } from "./PaneHeader";

export default {
  title: "Components panes",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Metric" note="Default, Hover, Current, Focus, Loading, Counting, None">
            <div className="flex w-full">
              <Metric label="Commits" value="2,184" change="+12%" />
              <Metric label="Commits" value="2,184" change="+12%" data-preview="hover" />
              <Metric label="Commits" value="2,184" change="+12%" current />
              <Metric label="Commits" value="2,184" change="+12%" data-preview="focus" />
              <Metric label="Commits" loading />
              <Metric label="Lines added" counted={41} />
              <Metric label="Releases" />
              <Metric label="Lines added" value="61k" change="−4%" />
            </div>
          </Specimen>
          <Specimen title="Pane header" wide>
            <div className="w-160">
              <PaneHeader
                lead
                title="Three people made 82% of the commits"
                note="Commits in 12 months, by person."
                link={{ label: "All 24 people", href: "#" }}
              />
            </div>
            <div className="w-160">
              <PaneHeader
                title="Three people made 82% of the commits"
                note="Commits in 12 months, by person."
                link={{ label: "All 24 people", href: "#" }}
              />
            </div>
            <div className="w-100">
              <PaneHeader
                title="A finding whose words run on long enough that it has to take a second line"
                note="And the line under it, which says what is drawn and at what scale, wraps too."
              />
            </div>
          </Specimen>
          <Specimen title="Fact">
            <dl className="w-75">
              <Fact name="Bus Factor" value="3" detail="Jordan, you and Priya" />
            </dl>
            <dl className="w-75">
              <Fact name="Licence" value="MIT" />
            </dl>
          </Specimen>
          <Specimen title="Finding" note="Level: Act, Watch, Good. State: Default, Hover, Focus">
            {([undefined, "hover", "focus"] as const).map((state) => (
              <div key={state ?? "default"} className="w-85">
                <Finding
                  level="act"
                  title="server/auth has no Active owner"
                  reason="Tomás Ruiz made 67% of its commits and has gone. 38 commits changed it since."
                  action="See who knows it next"
                  href="#"
                  data-preview={state}
                />
                <Finding
                  level="watch"
                  title="2 packages have had no release in a year"
                  reason="domlite and mdx-press, both in production."
                  action="Open dependencies"
                  href="#"
                  data-preview={state}
                />
                <Finding
                  level="good"
                  title="First reviews come in 3h 40m"
                  reason="It was 9h in the 12 months before."
                  action="Open pull requests"
                  href="#"
                  data-preview={state}
                />
              </div>
            ))}
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
