import type { ReactNode } from "react";
import {
  Code2,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  HeartPulse,
  Package,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { Frame, HoldsShot, HoldsSummary, IslandsShot, KindsShot, PeopleShot } from "../shots/Shots";
import { SectionHead } from "./layout";

const REST: [LucideIcon, string][] = [
  [GitCommitHorizontal, "Commits"],
  [GitPullRequest, "Pull requests"],
  [GitBranch, "Branches"],
  [Tag, "Releases"],
  [Code2, "Code"],
  [Package, "Dependencies"],
  [HeartPulse, "Vitals"],
];

/** A tile of a section: its title, one line of what the shot under it shows, and the shot. */
export function Tile({
  title,
  words,
  children,
  className = "",
  plain = false,
}: {
  title: string;
  words: string;
  children: ReactNode;
  className?: string;
  plain?: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 flex-col gap-4 overflow-hidden rounded-2xl border border-rule pt-6 sm:gap-5 ${plain ? "bg-canvas" : "bg-panel"} ${className}`}
    >
      <div className="flex flex-col gap-1.5 px-4 sm:px-7">
        <h3 className="m-0 text-[18px] leading-[24px] font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h3>
        <p className="m-0 max-w-140 t-body text-ink-2">{words}</p>
      </div>
      <div className="flex flex-1 flex-col justify-end sm:px-7">{children}</div>
    </div>
  );
}

/** The repository side of the product: four views of a Report, each answering one question, and the rest of the Report by name. */
export function Report() {
  return (
    <section
      id="report"
      aria-labelledby="report-title"
      className="flex scroll-mt-16 flex-col gap-10 border-t border-line px-(--frame-inset) py-16 sm:gap-12 sm:py-24"
    >
      <SectionHead
        id="report-title"
        kicker="For any repository"
        title="Its whole story, in one Report"
        lead="Activity, people, risk, code and releases. Each view answers one question, with numbers you can check against the history."
      />
      <div className="grid gap-6 lg:grid-cols-[690fr_486fr]">
        <Tile
          title="Where the code is fragile"
          words="Every folder sized by its code and coloured by whether the people who wrote it are still around. Red is code whose owners have left."
        >
          <Frame
            label="Risk's Who holds the code: folders sized by their code, coloured by whether their owners are still around"
            className="flex min-h-90 flex-1 flex-col rounded-t-xl border-b-0 max-sm:hidden"
          >
            <HoldsShot />
          </Frame>
          <Frame
            label="Risk's whole repository: how much code has no Active owner, and whose it was"
            className="border-x-0 border-b-0 sm:hidden"
          >
            <HoldsSummary />
          </Frame>
        </Tile>
        <Tile
          title="Every file it ever had, replayed"
          words="A hexagon per file, grouped by folder. Press play to watch the code grow from the first commit."
        >
          <Frame
            label="The Universe: a hexagon per file, grouped by folder into islands"
            className="rounded-t-xl border-b-0 max-sm:rounded-none max-sm:border-x-0"
          >
            <div className="sm:hidden">
              <IslandsShot count={4} />
            </div>
            <div className="max-sm:hidden">
              <IslandsShot />
            </div>
          </Frame>
        </Tile>
      </div>
      <div className="grid gap-6 max-sm:hidden lg:grid-cols-[486fr_690fr]">
        <Tile
          title="What the work was"
          words="Features, fixes, refactors and the rest, read from each commit's own message."
        >
          <Frame
            label="Activity's What the work was: commits by Commit Kind"
            className="rounded-t-xl border-b-0"
          >
            <KindsShot />
          </Frame>
        </Tile>
        <Tile
          title="Who built it, and who is still here"
          words="Everyone's commits month by month, and the few people most of the work rests on."
        >
          <Frame
            label="Overview's Who built it: the Bus Factor set and the people the work rests on"
            className="rounded-t-xl border-b-0"
          >
            <PeopleShot />
          </Frame>
        </Tile>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 max-sm:hidden">
        <span className="pe-1.5 t-small text-ink-3">Also in every Report</span>
        {REST.map(([Icon, label]) => (
          <span
            key={label}
            className="flex h-8 items-center gap-1.5 rounded-full border border-rule bg-surface px-3 t-small-m text-ink-2"
          >
            <Icon size={16} aria-hidden />
            {label}
          </span>
        ))}
      </div>
    </section>
  );
}
