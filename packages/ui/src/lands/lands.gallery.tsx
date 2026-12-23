import {
  ELEVEN_REPOS,
  END_DAY,
  ESTATE,
  JORDAN_REPOS,
  MANY_REPOS,
  PULL_LAND,
} from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import type { YearRepo } from "../drawings/year-islands";
import { OrgLand, type LandProject } from "../org/OrgLand";
import { PullLand } from "./PullLand";
import { YearIslands, type YearRepository } from "./YearIslands";

const repositories = (repos: readonly YearRepo[]): YearRepository[] =>
  repos.map((r) => ({
    owner: "northwind",
    name: r.name,
    made: r.days,
    reviewed: r.days.map(() => 0),
  }));

const JORDAN = repositories(JORDAN_REPOS);
const ELEVEN = repositories(ELEVEN_REPOS);
const MANY = repositories(MANY_REPOS);
const NONE: YearRepository[] = [];

const PROJECTS: LandProject[] = ESTATE.map((p) => ({
  name: p.name,
  sizeKb: p.lines / 20,
  columns: Math.max(2, Math.min(24, Math.round(p.lines / 4_000))),
  changes: p.changes,
  keepers: p.owners,
  bot: null,
}));

const year = (id: string, repos: YearRepository[], height: number) => (
  <YearIslands
    id={id}
    label="Where Jordan worked in 12 months"
    repositories={repos}
    end={END_DAY}
    height={height}
  />
);

export default {
  title: "Small lands",
  stories: [
    { name: "A year", width: 1155, height: 556, node: year("a year", JORDAN, 556) },
    { name: "A year phone", width: 390, height: 330, node: year("phone", JORDAN, 330) },
    { name: "Eleven commits", width: 800, height: 400, node: year("eleven", ELEVEN, 400) },
    { name: "223 repositories", width: 1155, height: 556, node: year("many", MANY, 556) },
    { name: "Nothing", width: 800, height: 300, node: year("nothing", NONE, 300) },
    {
      name: "Projects",
      width: 1198,
      height: 460,
      node: <OrgLand id="projects" label="Northwind's projects" projects={PROJECTS} height={460} />,
    },
    {
      name: "One pull request",
      width: 804,
      height: 432,
      node: <PullLand label="Where 2852 lands" files={PULL_LAND} height={432} />,
    },
    {
      name: "One pull request phone",
      width: 390,
      height: 360,
      node: <PullLand label="Where 2852 lands on a phone" files={PULL_LAND} height={360} />,
    },
  ],
} satisfies Gallery;
