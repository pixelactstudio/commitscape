import type { ReactNode } from "react";
import { FILES } from "@commitscape/ui/atlas";
import { ATLAS_LAND, HEAT_TONES } from "@commitscape/ui/atlas/drawings";
import { PageBar, PaneHeader, SearchField } from "@commitscape/ui/ds";
import { FilesLand } from "@commitscape/ui/drawings";
import { compact, grouped } from "@commitscape/ui/format";
import activity from "@commitscape/ui/stories/activity/activity";
import branches from "@commitscape/ui/stories/branches/BranchesView";
import commits from "@commitscape/ui/stories/commits/commits";
import pulls from "@commitscape/ui/stories/pulls/pulls";
import releases from "@commitscape/ui/stories/releases/Releases";
import deps from "@commitscape/ui/stories/screens/deps/Deps";
import people from "@commitscape/ui/stories/screens/people/people";
import risk from "@commitscape/ui/stories/screens/risk/Risk";
import { TERRAIN } from "@commitscape/ui/words";
import { LINES } from "./atlas";
import { Identity, Look } from "./Overview";

const LAND = ATLAS_LAND.filter((_, i) => i % 5 === 0);

function story(
  gallery: { title: string; stories: { name: string; node: ReactNode }[] },
  name: string,
): ReactNode {
  const found = gallery.stories.find((s) => s.name === name);
  if (!found) throw new Error(`No story "${name}" in ${gallery.title}`);
  return found.node;
}

function Sheet({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="h-full w-182 rounded-t-xl bg-surface-canvas pt-2 max-sm:w-full max-sm:rounded-xl max-sm:pt-0 xl:w-300">
      <div className="h-full overflow-hidden rounded-t-xl border border-line-default bg-surface-sheet max-sm:rounded-xl max-sm:border-line-strong">
        <div className="max-sm:hidden">
          <PageBar as="div" title={title} actions={actions} />
        </div>
        {children}
      </div>
    </div>
  );
}

/** A story that brings its own frame, its sidebar left out of the desktop picture. */
function Framed({ children }: { children: ReactNode }) {
  return (
    <div className="h-full w-182 overflow-hidden max-sm:w-full min-[68.75rem]:-ml-58 min-[68.75rem]:w-240 xl:w-360">
      {children}
    </div>
  );
}

/** The picture beside each question: the top of its page, drawn by the page itself. */
export const PICTURES: Record<string, ReactNode> = {
  overview: (
    <Sheet title="Overview">
      <Identity />
      <Look />
    </Sheet>
  ),
  pulls: <Framed>{story(pulls, "The list")}</Framed>,
  terrain: (
    <Sheet title={TERRAIN}>
      <div className="px-6 pt-6 pb-4">
        <PaneHeader
          lead
          title={`${compact(LINES)} lines in ${grouped(FILES.length)} files, in 10 folders`}
          note="An island is a folder and a column a file, higher with more lines."
        />
      </div>
      <div className="w-182 px-6 xl:w-225 [&_svg]:h-auto [&_svg]:w-full">
        <FilesLand
          label="Every file of atlas as land"
          files={LAND}
          width={852}
          height={540}
          rise={34}
          top={20}
          bottom={20}
          layout={{ turn: 5.7, gap: 3 }}
          tone={(i, l) => HEAT_TONES[LAND[l.columns[i]!.files[0]!]!.heat]!}
          describe={() => ({ title: "" })}
          names={(island, l) => ({ name: l.islands[island]!.name })}
        />
      </div>
    </Sheet>
  ),
  people: <Sheet title="People">{story(people, "First twelve")}</Sheet>,
  activity: <Sheet title="Activity">{story(activity, "Lines")}</Sheet>,
  commits: <Sheet title="Commits">{story(commits, "List")}</Sheet>,
  branches: (
    <Sheet
      title="Branches"
      actions={<SearchField value="" onChange={() => {}} label="Find a branch" className="mr-20" />}
    >
      {story(branches, "Atlas")}
    </Sheet>
  ),
  releases: <Sheet title="Releases">{story(releases, "Atlas")}</Sheet>,
  risk: <Sheet title="Risk">{story(risk, "Without Jordan")}</Sheet>,
  deps: <Sheet title="Dependencies">{story(deps, "126 packages")}</Sheet>,
};
