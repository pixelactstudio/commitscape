import type { BuildProgress, Monday } from "@commitscape/data";
import type { ReactNode } from "react";
import { ArrowUpRight } from "@untitledui/icons";
import type { Gallery, Story } from "../../gallery/story";
import { DAYS_OF_YEAR } from "../../gallery/atlas";
import { ChooseHome } from "./ChooseHome";
import type { Choosable } from "./chooseGroups";
import { DeadEnd } from "./DeadEnd";
import { FirstRead, type FirstReadProps } from "./FirstRead";
import { LinkClosed } from "./LinkClosed";
import { MondayLetter } from "./MondayLetter";
import { NoRepository } from "./NoRepository";
import { PrivateSharePanel, SharePanel } from "./SharePanel";
import { SignInScreen } from "./SignIn";
import { SignInPrompt } from "./SignInPrompt";
import { signInWords, type Place, type SignInProblem } from "./signInWords";
import { Button } from "../ds/Button";
import { Command } from "../ds/Command";

const noop = () => {};

const phone = 390;
const desktop = 1440;

const both = (name: string, node: ReactNode, height?: number): Story[] => [
  { name, width: desktop, node, ...(height ? { height } : {}) },
  { name: `${name}, phone`, width: phone, node },
];

const REPOSITORY: Place = { kind: "repository", owner: "northwind", name: "loom" };
const ELSEWHERE: Place = { kind: "other", where: null };

const signIn = (place: Place, problem: SignInProblem | null = null) => (
  <SignInScreen
    place={place}
    words={signInWords(place, problem)}
    problem={problem}
    onSignIn={noop}
    links={{ source: "#", privacy: "#", back: "#", connect: "#" }}
  />
);

const days = (from: number, share: number) =>
  DAYS_OF_YEAR.map((n, i) => Math.round(n * share * (i > from ? 1 : 0)));

const choice = (over: Partial<Choosable> & { name: string }): Choosable => ({
  id: `northwind/${over.name}`,
  owner: "northwind",
  account: "northwind",
  installed: true,
  state: "ready",
  progress: null,
  days: days(0, 1),
  yours: days(0, 0.2),
  commits: 1840,
  yourCommits: 212,
  followed: true,
  ...over,
});

const CHOICES: Choosable[] = [
  choice({ name: "atlas" }),
  choice({ name: "atlas-cli", commits: 240, yourCommits: 240, days: days(80, 0.3) }),
  choice({
    name: "ledger",
    state: "reading",
    progress: 62,
    days: null,
    yours: null,
    commits: null,
  }),
  choice({
    name: "loom",
    state: "unread",
    days: null,
    yours: null,
    commits: null,
    followed: false,
  }),
  choice({
    name: "a-repository-with-a-very-long-name-that-must-not-break-the-row",
    state: "failed",
    days: null,
    yours: null,
    commits: null,
    followed: false,
  }),
];

const choose = (repositories: Choosable[], error?: string) => (
  <ChooseHome
    name="Maya Chen"
    login={null}
    repositories={repositories}
    install="#"
    error={error}
    onFollow={noop}
    onLater={noop}
  />
);

const PROGRESS: BuildProgress = {
  state: "running",
  ahead: 0,
  steps: [
    { id: "history", state: "done", percent: null, found: { commits: 8900 }, seconds: 41 },
    { id: "code", state: "done", percent: null, found: { codeLines: 214_000 }, seconds: 6 },
    { id: "lines", state: "running", percent: 34, found: null, seconds: null },
    { id: "hotspots", state: "waiting", percent: null, found: null, seconds: null },
    { id: "github", state: "waiting", percent: null, found: null, seconds: null },
  ],
} as BuildProgress;

const READ: FirstReadProps = {
  name: "northwind/loom",
  description: "A small framework for long documents.",
  facts: [
    { value: "8,900", label: "commits" },
    { value: "41", label: "people" },
  ],
  about: [
    { name: "Created", value: "March 2019", detail: "GitHub says so" },
    { name: "Default branch", value: "main", detail: "GitHub says so" },
  ],
  progress: PROGRESS,
  busy: true,
  left: "About 2 minutes",
};

const panel = (link: string | null, more: Partial<Parameters<typeof SharePanel>[0]> = {}) => (
  <div className="mx-auto max-w-140 bg-surface-raised pb-5">
    <SharePanel
      title={<h2 className="type-heading-20 text-primary">Share this page</h2>}
      reason="The link opens a copy as it is today, with public work only."
      onClose={noop}
      link={link}
      onCopy={noop}
      asSeen={{ checked: false, detail: "The last 90 days, on People.", onChange: noop }}
      image="#"
      pdf="#"
      {...more}
    />
  </div>
);

const MONDAY: Monday = {
  from: Date.UTC(2026, 10, 30) / 1000,
  to: Date.UTC(2026, 11, 6) / 1000 + 86_399,
  login: "maya",
  waits: [
    {
      kind: "hotspot",
      key: "h",
      repo: "northwind/atlas",
      path: "server/auth/session.ts",
      owner: "Tomás Ruiz",
      ownerLast: null,
      yours: 6,
      commits: 22,
      at: null,
    },
  ],
  waitsMore: 0,
  waitsIn: 1,
  repositories: [
    {
      owner: "northwind",
      name: "atlas",
      private: false,
      commits: 60,
      bots: 0,
      people: 8,
      merged: 19,
      yours: 2,
      releases: [],
    },
    {
      owner: "quarry-labs",
      name: "ledger",
      private: true,
      commits: 8,
      bots: 0,
      people: 4,
      merged: 0,
      yours: 0,
      releases: ["v2.4.0"],
    },
    {
      owner: "northwind",
      name: "atlas-cli",
      private: false,
      commits: 2,
      bots: 0,
      people: 2,
      merged: 1,
      yours: 1,
      releases: [],
    },
  ],
  yours: { commits: 4, merged: 1, reviewed: 3 },
};

const monday = (data: Monday, address: string | null = null) => (
  <MondayLetter monday={data} feed={{ address, making: false, failed: null, onMake: noop }} />
);

export default {
  title: "Arriving",
  stories: [
    ...both("Sign in to read a repository", signIn(REPOSITORY), 900),
    ...both("Sign in", signIn(ELSEWHERE), 900),
    ...both("Sign in cancelled", signIn(REPOSITORY, "cancelled"), 900),
    {
      name: "Sign in, not connected",
      width: desktop,
      height: 900,
      node: signIn(ELSEWHERE, "not_configured"),
    },
    {
      name: "Sign in pop-up",
      width: 520,
      node: (
        <div className="bg-surface-raised">
          <SignInPrompt
            title={<h2 className="type-heading-20 text-primary">Sign in with GitHub to go on</h2>}
            onSignIn={noop}
            onClose={noop}
          />
        </div>
      ),
    },
    ...both("Choose what Home follows", choose(CHOICES), 900),
    ...both("Choose with nothing", choose([]), 900),
    {
      name: "Choose could not be saved",
      width: desktop,
      height: 900,
      node: choose(CHOICES.slice(0, 1), "Your choice could not be saved. Try again."),
    },
    ...both(
      "Choose among very many",
      choose(Array.from({ length: 80 }, (_, i) => choice({ name: `service-${i + 1}` }))),
      900,
    ),
    ...both("First read", <FirstRead {...READ} />),
    ...both(
      "First read, queued",
      <FirstRead {...READ} progress={{ state: "queued", ahead: 3 } as BuildProgress} left={null} />,
    ),
    ...both(
      "First read failed",
      <FirstRead
        {...READ}
        busy={false}
        progress={null}
        problem={{
          kind: "failed",
          words: "The Build failed. Nothing changed on your side.",
          action: { label: "Try again", onClick: noop },
        }}
      />,
    ),
    { name: "Share, link not made", width: 720, node: panel(null) },
    { name: "Share, link made", width: 720, node: panel("https://commitscape.com/c/8fk2m1") },
    {
      name: "Share failed",
      width: 720,
      node: panel(null, { error: "The link could not be made. Try again." }),
    },
    { name: "Share, phone", width: phone, node: panel(null, { onSend: noop }) },
    ...both(
      "Share a private repository",
      <div className="mx-auto max-w-140 bg-surface-raised pb-5">
        <PrivateSharePanel
          title={<h2 className="type-heading-20 text-primary">Share this page</h2>}
          name="ledger"
          owner="quarry-labs"
          address="https://commitscape.com/gh/quarry-labs/ledger"
          onCopy={noop}
          onClose={noop}
        />
      </div>,
    ),
    ...both(
      "A link that ended",
      <LinkClosed
        title="This link has closed"
        words="This Shared Report has expired. What it opened is deleted. Ask whoever sent it for a new one."
      />,
      900,
    ),
    ...both(
      "No repository here",
      <NoRepository
        address="northwind/atlas-client"
        owner="northwind"
        install="#"
        close={[
          {
            href: "#cli",
            name: "northwind/atlas-cli",
            words: "The command line tool. You opened it yesterday",
          },
          { href: "#atlas", name: "northwind/atlas", words: "The framework" },
        ]}
      />,
    ),
    ...both(
      "Everything failed",
      <DeadEnd
        title="commitscape does not answer"
        words="The fault is on our side. It is not your connection and not GitHub, and nothing in your repositories is touched."
        actions={
          <>
            <Button variant="primary" size="lg">
              Try again
            </Button>
            <Button variant="tertiary" size="lg" trailing={ArrowUpRight}>
              Tell us
            </Button>
          </>
        }
        note="If you tell us, add 14:26 and 5f2c. It lets us find what broke."
        aside={
          <>
            <h2 className="type-heading-20 text-primary">What still works</h2>
            <p className="type-body-14 text-secondary">
              On your own machine, in any folder with git in it. It reads there and needs nothing
              from us until you share.
            </p>
            <Command text="npx commitscape" />
          </>
        }
      />,
      900,
    ),
    ...both("Monday", monday(MONDAY)),
    ...both(
      "Monday with a feed",
      monday(MONDAY, "https://commitscape.com/api/feeds/-/monday?t=abc123&key=0123456789abcdef"),
    ),
    ...both("A quiet Monday", monday({ ...MONDAY, waits: [], waitsIn: 0, repositories: [] })),
  ],
} satisfies Gallery;
