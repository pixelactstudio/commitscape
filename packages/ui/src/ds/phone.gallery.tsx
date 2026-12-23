import { Map01 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { TOTAL } from "../../gallery/atlas";
import { Avatar } from "./Avatar";
import { PhoneBar } from "./PhoneBar";
import { PhoneChoice } from "./PhoneChoice";
import { PhoneField } from "./PhoneField";
import { PhoneMetric } from "./PhoneMetric";
import { PhoneOption } from "./PhoneOption";
import { PhonePlace } from "./PhonePlace";
import { PhonePullRow } from "./PhonePullRow";
import { PhoneRow } from "./PhoneRow";
import { PhoneSheetHead } from "./PhoneSheetHead";
import { PhoneTab } from "./PhoneTab";
import { RailPlace } from "./RailPlace";
import { RepositoryTile } from "./RepositoryTile";

const noop = () => {};
const tile = <RepositoryTile weeks={TOTAL.slice(-52)} size={32} />;

export default {
  title: "Components phone",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Phone bar">
            <div className="w-97.5">
              <PhoneBar
                lead={tile}
                place="northwind/atlas"
                page="Overview"
                home={{ waiting: 6 }}
                onOpen={noop}
                onSearch={noop}
              />
              <PhoneBar
                lead={tile}
                place="northwind/atlas"
                page="Overview"
                home={{ waiting: 6 }}
                open
                onOpen={noop}
                onSearch={noop}
              />
              <PhoneBar
                lead={<Avatar name="Maya Chen" login={null} size={32} />}
                place="Maya Chen"
                page="Profile"
                home={{}}
                onOpen={noop}
                onSearch={noop}
              />
              <PhoneBar
                place="27 repositories"
                page="Everything else"
                home={{ current: true, waiting: 6 }}
                onOpen={noop}
                onSearch={noop}
              />
              <PhoneBar
                lead={tile}
                place="northwind/atlas"
                page="Overview"
                home={null}
                onOpen={noop}
                onSearch={noop}
              />
            </div>
          </Specimen>
          <Specimen title="Phone place">
            <div className="grid w-90 grid-cols-2">
              <PhonePlace icon={Map01} label="Overview" current />
              <PhonePlace icon={Map01} label="Pull requests" count={47} />
              <PhonePlace icon={Map01} label="Dependencies" count={3} />
              <PhonePlace icon={Map01} label="Terrain" />
            </div>
          </Specimen>
          <Specimen title="Phone row">
            <div className="w-97.5">
              <PhoneRow
                title="Server actions for nested forms"
                reason="Priya Nair asked for your review. 14 files, 412 lines."
                where="atlas"
                age="1h"
                href="#"
              />
              <PhoneRow
                level="act"
                title="golang.org/x/net 0.17.0 has a known vulnerability"
                reason="High severity. 0.23.0 fixes it."
                where="atlas"
                age="3d"
                href="#"
              />
              <PhoneRow
                level="watch"
                title="2 packages have had no release in a year"
                reason="domlite and mdx-press, both in production."
                href="#"
              />
              <PhoneRow
                person={{ name: "Jordan Ellis" }}
                title="Jordan Ellis merged “Cache the route manifest”"
                reason="12 minutes ago"
                href="#"
              />
            </div>
          </Specimen>
          <Specimen title="Phone pull row">
            <div className="w-97.5">
              {(["passed", "failed", "running", "none"] as const).map((checks) => (
                <PhonePullRow
                  key={checks}
                  number={2852}
                  title="Server actions for nested forms, and the files that came with them in one go"
                  author="Priya"
                  lines={412}
                  checks={checks}
                  waiting="1h"
                  href="#"
                />
              ))}
            </div>
          </Specimen>
          <Specimen title="Phone metric and tab">
            <div className="grid w-97.5 grid-cols-2">
              <PhoneMetric label="Commits" value="2,184" change="+12%" current />
              <PhoneMetric label="People" value="24" change="+3" />
              <PhoneMetric label="Releases" value={null} />
              <PhoneMetric label="Lines added" value="61k" />
            </div>
            <div className="flex gap-4 overflow-x-auto">
              <PhoneTab label="Waits for you" count={4} current />
              <PhoneTab label="Open" count={47} />
              <PhoneTab label="Merged" />
            </div>
          </Specimen>
          <Specimen title="Phone sheet head, option, choice and field">
            <div className="w-97.5 rounded-xl border border-line-strong bg-surface-raised">
              <PhoneSheetHead title="Share this page" onClose={noop} />
              <div className="flex flex-col gap-2 px-4 pb-4">
                <PhoneOption
                  name="phone-who"
                  title="Anybody with the link"
                  reason="Without an account."
                  defaultChecked
                />
                <PhoneOption
                  name="phone-who"
                  title="Only people who can open it"
                  reason="Signed in with GitHub."
                />
                <PhoneChoice
                  label="View"
                  value="folders"
                  options={[
                    { value: "folders", label: "Folders" },
                    { value: "hotspots", label: "Hotspots" },
                  ]}
                  onChange={noop}
                />
                <PhoneField value="" onChange={noop} label="Find a file by name" />
                <PhoneField value="rout" onChange={noop} label="Find a file by name" />
              </div>
            </div>
          </Specimen>
          <Specimen title="Rail place">
            <RailPlace icon={Map01} label="Overview" current />
            <RailPlace icon={Map01} label="Pull requests" count={47} />
            <RailPlace icon={Map01} label="Dependencies" count={3} />
            <RailPlace icon={Map01} label="Activity" data-preview="hover" />
            <RailPlace icon={Map01} label="Activity" data-preview="focus" />
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
