import { RefreshCw01, Plus } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { Button, type ButtonVariant } from "./Button";
import { Checkbox } from "./Checkbox";
import { Choice } from "./Choice";
import { Command } from "./Command";
import { Crumb } from "./Crumb";
import { Filter } from "./Filter";
import { IconButton } from "./IconButton";
import { Key } from "./Key";
import { Label, MoreLabels } from "./Label";
import { PersonChip } from "./PersonChip";
import { SearchField } from "./SearchField";
import { Shortcut } from "./Shortcut";
import { Switch } from "./Switch";

const noop = () => {};
const VARIANTS: ButtonVariant[] = ["primary", "secondary", "tertiary", "harm"];
const STATES = [undefined, "hover", "focus"] as const;

export default {
  title: "Components controls",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen
            title="From the kit: buttons"
            note="Default, hover, focus, disabled, loading"
            wide
          >
            {VARIANTS.map((variant) => (
              <div key={variant} className="flex items-center gap-6">
                <span className="w-24 type-small-13 text-tertiary">{variant}</span>
                {STATES.map((state) => (
                  <Button key={state ?? "default"} variant={variant} data-preview={state}>
                    Read again
                  </Button>
                ))}
                <Button variant={variant} disabled>
                  Read again
                </Button>
                <Button variant={variant} loading>
                  Reading
                </Button>
              </div>
            ))}
            <div className="flex items-center gap-3">
              <Button size="xs" icon={RefreshCw01}>
                Compare
              </Button>
              <Button size="sm" icon={RefreshCw01}>
                Compare
              </Button>
              <Button size="md" icon={RefreshCw01}>
                Compare
              </Button>
              <Button size="lg" variant="primary">
                Show it
              </Button>
              <Button href="#" variant="secondary">
                A link drawn as a button
              </Button>
            </div>
            <div className="flex items-center gap-3">
              <IconButton icon={Plus} label="Add" />
              <IconButton icon={Plus} label="Add" data-preview="hover" />
              <IconButton icon={Plus} label="Add" data-preview="focus" />
              <IconButton icon={Plus} label="Add" disabled />
              <IconButton icon={Plus} label="Add" variant="secondary" />
              <IconButton icon={Plus} label="Add" size="xs" />
            </div>
            <div className="flex items-center gap-6">
              {[false, true].map((on) => (
                <div key={String(on)} className="flex items-center gap-3">
                  <Switch checked={on} onChange={noop} label="Weekly digest" hideLabel />
                  <Switch
                    checked={on}
                    onChange={noop}
                    label="Weekly digest"
                    hideLabel
                    data-preview="hover"
                  />
                  <Switch
                    checked={on}
                    onChange={noop}
                    label="Weekly digest"
                    hideLabel
                    data-preview="focus"
                  />
                  <Switch checked={on} onChange={noop} label="Weekly digest" hideLabel disabled />
                </div>
              ))}
              <Switch checked onChange={noop} label="With its words" />
            </div>
            <div className="flex items-center gap-6">
              {[false, true].map((on) => (
                <div key={String(on)} className="flex items-center gap-3">
                  <Checkbox checked={on} onChange={noop} label="Show bots" hideLabel />
                  <Checkbox
                    checked={on}
                    onChange={noop}
                    label="Show bots"
                    hideLabel
                    data-preview="hover"
                  />
                  <Checkbox
                    checked={on}
                    onChange={noop}
                    label="Show bots"
                    hideLabel
                    data-preview="focus"
                  />
                  <Checkbox checked={on} onChange={noop} label="Show bots" hideLabel disabled />
                </div>
              ))}
              <Checkbox checked onChange={noop} label="With its words" />
            </div>
          </Specimen>
          <Specimen title="Search field">
            <SearchField value="" onChange={noop} label="Find a person" />
            <SearchField value="" onChange={noop} label="Find a person" data-preview="hover" />
            <SearchField value="rout" onChange={noop} label="Find a person" />
          </Specimen>
          <Specimen title="Filter" note="Default, Hover, Set, Focus">
            <Filter name="Author" />
            <Filter name="Author" data-preview="hover" />
            <Filter name="Author" value="Priya Nair" onClear={noop} />
            <Filter name="Author" data-preview="focus" />
            <Filter
              name="Label"
              value="a very long label name that has to stop somewhere"
              onClear={noop}
            />
          </Specimen>
          <Specimen title="Choice">
            <Choice
              label="View"
              value="folders"
              options={[
                { value: "folders", label: "Folders" },
                { value: "hotspots", label: "Hotspots" },
                { value: "coupled", label: "Coupled", preview: "hover" },
              ]}
              onChange={noop}
            />
          </Specimen>
          <Specimen title="Person chip">
            <PersonChip name="Jordan Ellis" />
            <PersonChip name="Jordan Ellis" data-preview="hover" />
            <PersonChip name="Jordan Ellis" current />
            <PersonChip name="Jordan Ellis" data-preview="focus" />
            <PersonChip name="Bartholomew Featherstonehaugh-Kowalczyk" />
            <PersonChip name="Nobody" face={false} />
            <PersonChip name="Nobody" face={false} current />
          </Specimen>
          <Specimen title="Crumb">
            <Crumb page="Pull requests" href="#" />
            <Crumb page="Pull requests" href="#" data-preview="hover" />
            <Crumb page="Pull requests" href="#" data-preview="focus" />
          </Specimen>
          <Specimen title="Command">
            <Command text="npx commitscape share" />
            <Command text="cargo install commitscape --locked && commitscape report --window 1y --out report.json" />
          </Specimen>
          <Specimen title="Shortcut, Key and Label">
            <Shortcut>/</Shortcut>
            <Shortcut>⌘K</Shortcut>
            <Key tone="amount">Everybody</Key>
            <Key tone="you">You</Key>
            <Key tone="rest">Everybody else</Key>
            <Key tone="line">Commits a week</Key>
            <Key tone="act">Gone</Key>
            <Label name="performance" />
            <Label name="a label with a very long name indeed" />
            <MoreLabels names={["docs", "router", "server", "i18n", "build", "ci"]} />
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
