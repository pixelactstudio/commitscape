import type {
  AchievementCardData,
  ArchetypeCardData,
  HallOfFameData,
  ProfileCardData,
  RepoActivityData,
  StandingCardData,
  VersusCardData,
} from "@commitscape/data";

const days = Array.from({ length: 400 }, (_, i) => ((i * 7) % 11 === 0 ? 0 : (i * 13) % 9));

export const PROFILE: ProfileCardData = {
  identity: { login: "alice", name: "Alice Example" },
  totals: {
    prsOpened: 640,
    prsMerged: 597,
    prsClosed: 20,
    prsOpen: 23,
    reviews: 212,
    commits: 4883,
    issues: 41,
    hidden: 0,
    linesAdded: 182_000,
    linesRemoved: 66_300,
    hoursToMerge: 2.5,
    activeDays: 407,
    longestStreak: 33,
    currentStreak: 3,
    contributions: 5384,
  },
  repositories: [
    {
      owner: "acme",
      name: "rocket",
      private: false,
      stars: 1200,
      language: "TypeScript",
      colour: "#3178c6",
      commits: 271,
      prsOpened: 30,
      prsMerged: 28,
      reviews: 1,
      linesAdded: 1,
      linesRemoved: 1,
      first: null,
      last: null,
    },
    {
      owner: "acme",
      name: "engine",
      private: false,
      stars: 3,
      language: "Rust",
      colour: "#dea584",
      commits: 158,
      prsOpened: 11,
      prsMerged: 11,
      reviews: 1,
      linesAdded: 1,
      linesRemoved: 1,
      first: null,
      last: null,
    },
    {
      owner: "alice",
      name: "dots",
      private: false,
      stars: 0,
      language: "Shell",
      colour: "#89e051",
      commits: 81,
      prsOpened: 3,
      prsMerged: 3,
      reviews: 0,
      linesAdded: 1,
      linesRemoved: 1,
      first: null,
      last: null,
    },
  ],
  years: [
    {
      year: 2024,
      commits: 300,
      prs: 10,
      reviews: 2,
      issues: 0,
      hidden: 0,
      languages: [{ name: "TypeScript", colour: null, commits: 300 }],
    },
    {
      year: 2025,
      commits: 900,
      prs: 80,
      reviews: 20,
      issues: 4,
      hidden: 0,
      languages: [
        { name: "TypeScript", colour: null, commits: 800 },
        { name: "Rust", colour: null, commits: 100 },
      ],
    },
    {
      year: 2026,
      commits: 3683,
      prs: 550,
      reviews: 190,
      issues: 37,
      hidden: 0,
      languages: [
        { name: "TypeScript", colour: null, commits: 2600 },
        { name: "Rust", colour: null, commits: 700 },
        { name: "Nix", colour: null, commits: 300 },
        { name: "Shell", colour: null, commits: 83 },
      ],
    },
  ],
  calendar: { firstDay: 20_000, days },
  engine: { surviving: 41_200, added: 120_400, repositories: 3, of: 7 },
  spread: { commits: { repositories: 9, total: 640 }, prsMerged: { repositories: 4, total: 44 } },
  at: 1_790_000_000,
};

export const STANDING: StandingCardData = {
  identity: { login: "alice", name: "Alice Example" },
  repo: { owner: "facebook", name: "react" },
  places: [
    { view: "surviving", place: 4, of: 120, value: 22_213 },
    { view: "prsMerged", place: 12, of: 1_890, value: 340 },
    { view: "reviews", place: 7, of: 640, value: 910 },
    { view: "commits", place: 12, of: 1_950, value: 1_200 },
  ],
  people: 1_950,
  top: "Top 1% of facebook/react's 1,950 contributors by commits",
  numbers: { surviving: 22_213, prsMerged: 340, reviews: 910, commits: 1_200 },
};

export const HALL: HallOfFameData = {
  repo: {
    owner: "BurntSushi",
    name: "ripgrep",
    stars: 68_826,
    forks: 2_412,
    description:
      "ripgrep recursively searches directories for a regex pattern while respecting your gitignore",
    language: "Rust",
  },
  people: [
    {
      login: "BurntSushi",
      name: "Andrew Gallant",
      surviving: 61_148,
      prsMerged: 106,
      commits: 1_551,
    },
    { login: "dana", name: "dana", surviving: 893, prsMerged: 33, commits: 56 },
    { login: "lucas", name: "Lucas Trzesniewski", surviving: 656, prsMerged: 4, commits: 5 },
    { login: "behnam", name: "Behnam Esfahbod", surviving: 519, prsMerged: 2, commits: 3 },
    { login: "tmccombs", name: "Thayne McCombs", surviving: 271, prsMerged: 5, commits: 5 },
    { login: "epage", name: "Ed Page", surviving: 172, prsMerged: 3, commits: 4 },
    { login: null, name: "Igor Gnatenko", surviving: null, prsMerged: null, commits: 10 },
  ],
  total: 478,
  stats: { commits: 2_265, codeLines: 69_120, maintainers: 2, busFactor: 1, commits30d: 14 },
};

export const VERSUS: VersusCardData = {
  a: { identity: { login: "alice", name: "Alice Example" } },
  b: { identity: { login: "bob", name: "Bob Example" } },
  rows: [
    { view: "surviving", label: "Lines that still run", a: 41_200, b: 12_000, winner: "a" },
    { view: "prsMerged", label: "Pull requests merged", a: 597, b: 811, winner: "b" },
    { view: "reviews", label: "Reviews given", a: 212, b: 212, winner: "tie" },
    { view: "commits", label: "Commits", a: 4_883, b: 2_100, winner: "a" },
    { view: "linesAdded", label: "Lines added, merged", a: 182_000, b: null, winner: null },
    { view: "activeDays", label: "Active days", a: 407, b: 512, winner: "b" },
    { view: "longestStreak", label: "Longest streak", a: 33, b: 21, winner: "a" },
    { view: "hoursToMerge", label: "Time to merge", a: 2.5, b: 0.4, winner: "b" },
  ],
};

export const ARCHETYPE: ArchetypeCardData = {
  identity: { login: "alice", name: "Alice Example" },
  archetype: {
    id: "reviewer",
    title: "Reviewer",
    rule: "Gave more reviews than they opened pull requests, and at least 20 reviews.",
  },
  also: ["Marathoner", "Builder"],
};

export const ACHIEVEMENT: AchievementCardData = {
  identity: { login: "alice", name: "Alice Example" },
  achievement: {
    id: "star-10k",
    title: "Merged into a 10k-star repository",
    rule: "A pull request of theirs merged into a repository with 10,000 stars or more, as it has now.",
    earned: true,
    at: "2024-03-02",
    detail: "facebook/react#28411",
  },
};

const MONTH_STARTS = Array.from({ length: 12 }, (_, i) => Date.UTC(2025, i, 1) / 1000);

export const ACTIVITY: RepoActivityData = {
  repo: HALL.repo,
  months: MONTH_STARTS.map((start, i) => ({
    start,
    commits: 20 + ((i * 37) % 60),
    merged: 5 + ((i * 11) % 14),
  })),
  commits: MONTH_STARTS.reduce((n, _, i) => n + 20 + ((i * 37) % 60), 0),
  merged: MONTH_STARTS.reduce((n, _, i) => n + 5 + ((i * 11) % 14), 0),
  issues: { answered: 87, asked: 100 },
  people: HALL.people.slice(0, 6).map((p) => ({
    login: p.login,
    name: p.name,
    commits: p.commits ?? 0,
  })),
  busFactor: 2,
};
