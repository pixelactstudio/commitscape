import type { PersonDays, PersonRepositoryDays } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { DAY, END, rnd } from "../../gallery/atlas";
import { betweenWords } from "./seen";
import { DeleteAccountDialog, MakeTokenDialog, NewTokenDialog } from "./SettingsDialogs";
import { SettingsScreen, type SettingsScreenProps } from "./SettingsScreen";
import { AsOthersSee, SettingsSkeleton } from "./SettingsView";

const noop = () => {};
const NOW = END / 1000;
const AGO = (days: number) => NOW - (days * DAY) / 1000;

const daysOf = (seed: number, busy: number) => {
  const r = rnd(seed);
  return Array.from({ length: 365 }, () => (r() < busy ? Math.round(r() * 9) : 0));
};

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

const work = (name: string, seed: number, busy: number, isPrivate = false) => {
  const made = daysOf(seed, busy);
  const reviewed = daysOf(seed + 1, busy / 3);
  return {
    owner: "northwind",
    name,
    private: isPrivate,
    made,
    reviewed,
    total: sum(made) + sum(reviewed),
    place: null,
  } satisfies PersonRepositoryDays;
};

const person = (scope: PersonDays["scope"], repositories: PersonRepositoryDays[]): PersonDays => ({
  login: "mayachen",
  scope,
  firstDay: Math.floor(END / DAY) - 364,
  made: daysOf(1, 0).map((_, i) => sum(repositories.map((r) => r.made[i]!))),
  reviewed: daysOf(1, 0).map((_, i) => sum(repositories.map((r) => r.reviewed[i]!))),
  before: null,
  repositories,
  others: { repositories: 0, made: 0, reviewed: 0 },
  unnamed: { repositories: 0, made: 0, reviewed: 0 },
  source: "github",
  readAt: NOW,
});

const PUBLIC = [work("atlas", 3, 0.8), work("atlas-cli", 7, 0.4), work("lumen", 11, 0.2)];
const THEIRS = person("public", PUBLIC);
const YOURS = person("self", [...PUBLIC, work("ledger", 13, 0.15, true)]);

const PREVIEW = (
  <AsOthersSee
    name="Maya Chen"
    login="mayachen"
    theirs={THEIRS}
    yours={YOURS}
    between={betweenWords(THEIRS, YOURS, "hidden")}
  />
);

const FULL: SettingsScreenProps = {
  now: NOW,
  saved: "versus",
  privacy: {
    show: "hidden",
    values: { versus: true, listed: true, showLocation: true, hidden: false },
    preview: PREVIEW,
    onShow: noop,
    onChoice: noop,
  },
  opens: {
    start: "home",
    span: "1y",
    mode: "system",
    clock: { mode: "commits", zone: null },
    onStart: noop,
    onSpan: noop,
    onMode: noop,
    onClock: noop,
  },
  mail: {
    email: "maya@mayachen.dev",
    digest: "weekly",
    buildDone: false,
    onDigest: noop,
    onBuildDone: noop,
  },
  reads: {
    install: "https://github.com/apps/commitscape/installations/new",
    tokenLost: false,
    allowance: { remaining: 4_212, limit: 5_000, resets: "14:00" },
    accounts: [
      {
        account: "northwind",
        own: false,
        repositories: 18,
        private: 2,
        manage: "https://github.com",
      },
      {
        account: "quarry-labs",
        own: false,
        repositories: 4,
        private: 1,
        manage: "https://github.com",
      },
      { account: "mayachen", own: true, repositories: 5, private: 0, manage: "https://github.com" },
    ],
  },
  tokens: {
    list: [
      { id: "1", name: "maya-laptop", createdAt: AGO(270), usedAt: AGO(1) },
      { id: "2", name: "Editor, over MCP", createdAt: AGO(38), usedAt: AGO(0) },
      { id: "3", name: "old-desktop", createdAt: AGO(420), usedAt: null },
    ],
    revoking: null,
    onRevoke: noop,
    onMake: noop,
  },
  copies: {
    list: [
      {
        id: "1",
        kind: "report",
        title: "northwind/atlas",
        path: "/s/atlas",
        at: AGO(3),
        ended: false,
      },
      {
        id: "2",
        kind: "work",
        title: "Proof of Work of Maya Chen",
        path: "/s/work",
        at: AGO(90),
        ended: true,
      },
    ],
    deleting: null,
    onDelete: noop,
  },
  account: {
    name: "Maya Chen",
    login: "mayachen",
    joined: AGO(1000),
    signingOut: false,
    analytics: { on: true, onChange: noop },
    onSignOut: noop,
    onDelete: noop,
  },
};

const EMPTY: SettingsScreenProps = {
  ...FULL,
  saved: null,
  privacy: {
    ...FULL.privacy,
    values: { versus: true, listed: true, showLocation: true, hidden: true },
    preview: (
      <p className="type-body-14 text-secondary">
        Nobody else sees your page: you stay out altogether.
      </p>
    ),
  },
  mail: { ...FULL.mail, email: null, digest: "off" },
  reads: {
    install: FULL.reads.install,
    tokenLost: true,
    accounts: [],
    allowance: { lost: true },
  },
  tokens: { ...FULL.tokens, list: [], error: "That token could not be revoked." },
  copies: { ...FULL.copies, list: [] },
  account: { ...FULL.account, analytics: null },
};

const screen = (props: SettingsScreenProps) => (
  <div className="bg-surface-sheet">
    <SettingsScreen {...props} />
  </div>
);

export default {
  title: "Settings",
  stories: [
    { name: "Desktop", width: 1180, node: screen(FULL) },
    { name: "Narrow", width: 760, node: screen(FULL) },
    { name: "Phone", width: 390, node: screen(FULL) },
    { name: "Nothing yet", width: 1180, node: screen(EMPTY) },
    { name: "Nothing yet, phone", width: 390, node: screen(EMPTY) },
    { name: "Loading", width: 1180, node: <SettingsSkeleton /> },
    {
      name: "Make a token",
      width: 1180,
      height: 720,
      node: <MakeTokenDialog open onOpenChange={noop} busy={false} onMake={noop} />,
    },
    {
      name: "The token, once",
      width: 1180,
      height: 720,
      node: <NewTokenDialog token="csp_7Qm2vX9tKd4RzL8wNf3HsB6yJc1PgA" onDone={noop} />,
    },
    {
      name: "Delete your account",
      width: 1180,
      height: 720,
      node: (
        <DeleteAccountDialog
          open
          onOpenChange={noop}
          word="mayachen"
          tokens={3}
          busy={false}
          onDelete={noop}
        />
      ),
    },
    {
      name: "Delete your account, phone",
      width: 390,
      height: 844,
      node: (
        <DeleteAccountDialog
          open
          onOpenChange={noop}
          word="mayachen"
          tokens={1}
          busy={false}
          onDelete={noop}
        />
      ),
    },
  ],
} satisfies Gallery;
