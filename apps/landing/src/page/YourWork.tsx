import { Button } from "@astryxdesign/core/Button";
import { GitHubMark } from "@commitscape/ui/sheet";
import { app, SIGN_IN } from "../env";
import { Frame, StandShot, YearShot } from "../shots/Shots";
import { SectionHead } from "./layout";
import { Tile } from "./Report";
import { ThemedCard } from "./ThemedCard";

const SIGN_IN_YOU = `${SIGN_IN}?next=%2Fyou`;

/** The developer side: your year, where you stand in each repository, and the Cards, Versus and Proof of Work made from it. */
export function YourWork() {
  const signIn = (
    <Button
      label="Sign in with GitHub"
      variant="secondary"
      size="lg"
      href={SIGN_IN_YOU}
      icon={<GitHubMark size={16} aria-hidden />}
    />
  );
  return (
    <section
      id="you"
      aria-labelledby="you-title"
      className="flex scroll-mt-16 flex-col gap-7 border-t border-line bg-panel px-(--frame-inset) py-16 sm:gap-12 sm:py-24"
    >
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead
          id="you-title"
          kicker="For you"
          title="Your work, across every repository"
          lead="Sign in with GitHub to see your year: pull requests merged, reviews given, the lines of yours still running, and where you rank in each repository."
        />
        <span className="max-sm:hidden">{signIn}</span>
      </div>
      <div className="grid gap-6 rounded-2xl border border-rule bg-canvas pt-6 max-sm:hidden lg:grid-cols-[353px_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5 px-7 lg:pt-2">
          <h3 className="m-0 text-[18px] leading-[24px] font-semibold tracking-[-0.01em] text-ink">
            Your year, a square a day
          </h3>
          <p className="m-0 t-body text-ink-2">
            Every commit, pull request, review and issue GitHub counts, day by day. One huge day
            never washes out the rest.
          </p>
        </div>
        <Frame
          label="Home's calendar: a square a day of your year"
          className="self-end rounded-tl-xl border-e-0 border-b-0 max-lg:mx-7 max-lg:rounded-t-xl max-lg:border-e"
        >
          <YearShot />
        </Frame>
      </div>
      <div className="grid gap-6 lg:grid-cols-[816fr_360fr]">
        <Tile
          plain
          className="max-sm:hidden"
          title="Where you stand"
          words="Your rank in each repository you work in: lines still running, pull requests merged, reviews, each ranked on its own."
        >
          <Frame
            label="Home's Where you stand: your rank in each repository you work in"
            className="rounded-t-xl border-b-0"
          >
            <StandShot />
          </Frame>
        </Tile>
        <Tile
          plain
          title="Cards, Versus and Proof of Work"
          words="Your numbers as an image for your README, you against anyone view by view, every merged pull request as a PDF."
        >
          <a href={app("/u/gaearon/cards")} className="block px-4 pb-6 sm:px-0">
            <ThemedCard
              src={app("/api/cards/u/gaearon/numbers")}
              alt="gaearon in numbers: pull requests merged, reviews, lines that still run and contributions"
              width={480}
              height={240}
            />
          </a>
        </Tile>
      </div>
      <span className="sm:hidden [&>*]:w-full">{signIn}</span>
    </section>
  );
}
