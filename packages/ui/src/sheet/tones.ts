export type Tone =
  | "violet"
  | "teal"
  | "blue"
  | "pink"
  | "orange"
  | "sky"
  | "orchid"
  | "slate"
  | "mist";

export type Mark = Tone | "brand" | "active" | "quiet" | "gone" | "nobody" | "past";

export const TONES: readonly Tone[] = [
  "violet",
  "teal",
  "blue",
  "pink",
  "orange",
  "sky",
  "orchid",
  "slate",
  "mist",
];

/** The colour a mark is filled with: a category's colour, a Presence or the Window's purple. */
export function fill(mark: Mark): string {
  switch (mark) {
    case "brand":
      return "var(--data)";
    case "active":
    case "quiet":
    case "gone":
      return `var(--presence-${mark})`;
    case "nobody":
      return "var(--presence-nobody)";
    case "past":
      return "var(--data-past)";
    default:
      return `var(--cat-${mark})`;
  }
}

/** The tint behind a badge of this mark. */
export function tint(mark: Mark): string {
  switch (mark) {
    case "brand":
      return "var(--brand-100)";
    case "active":
    case "quiet":
    case "gone":
      return `var(--presence-${mark}-bg)`;
    case "nobody":
    case "past":
      return "var(--color-bg-hover)";
    default:
      return `var(--cat-${mark}-bg)`;
  }
}

/** The text colour that reads on the mark's tint. */
export function ink(mark: Mark): string {
  switch (mark) {
    case "brand":
      return "var(--brand-700)";
    case "active":
    case "quiet":
    case "gone":
      return `var(--presence-${mark}-ink)`;
    case "nobody":
    case "past":
      return "var(--color-text-secondary)";
    default:
      return `var(--cat-${mark}-ink)`;
  }
}

export const KIND: Record<string, Tone> = {
  feature: "violet",
  feat: "violet",
  fix: "orange",
  docs: "pink",
  refactor: "teal",
  test: "sky",
  perf: "mist",
  style: "mist",
  build: "mist",
  chore: "slate",
  ci: "slate",
  revert: "mist",
  other: "mist",
};

/** A Commit Kind's colour, the same on every screen. */
export function kindTone(kind: string): Tone {
  return KIND[kind] ?? "mist";
}

export const ROLE: Record<string, Tone> = {
  code: "violet",
  source: "violet",
  test: "sky",
  docs: "blue",
  ci: "slate",
  config: "slate",
  dependencies: "slate",
  assets: "pink",
  generated: "mist",
};

/** A file Role's colour. */
export function roleTone(role: string): Tone {
  return ROLE[role.toLowerCase()] ?? "mist";
}

const LANGS: Record<string, string> = {
  typescript: "var(--lang-typescript)",
  tsx: "var(--lang-typescript)",
  javascript: "var(--lang-javascript)",
  jsx: "var(--lang-javascript)",
  rust: "var(--lang-rust)",
  go: "var(--lang-go)",
  css: "var(--lang-css)",
  scss: "var(--lang-css)",
  mdx: "var(--lang-mdx)",
  html: "var(--lang-html)",
  shell: "var(--lang-shell)",
  bash: "var(--lang-shell)",
  python: "var(--lang-python)",
  java: "#b07219",
  kotlin: "#a97bff",
  swift: "#f05138",
  ruby: "#701516",
  php: "#4f5d95",
  "c++": "#f34b7d",
  c: "#555555",
  "c#": "#178600",
  markdown: "#083fa1",
  json: "#a3a8ba",
  yaml: "#cb171e",
  toml: "#9c4221",
  vue: "#41b883",
  svelte: "#ff3e00",
  dart: "#00b4ab",
  elixir: "#6e4a7e",
  haskell: "#5e5086",
  lua: "#000080",
  scala: "#c22d40",
  zig: "#ec915c",
  nix: "#7e7eff",
};

/** A language's GitHub colour; mist for any language without one. */
export function langColour(language: string): string {
  return LANGS[language.toLowerCase()] ?? "var(--lang-other)";
}

export const PRESENCE: Record<"active" | "quiet" | "gone", Mark> = {
  active: "active",
  quiet: "quiet",
  gone: "gone",
};

export const STEP: Record<string, Tone> = {
  major: "orchid",
  minor: "violet",
  patch: "blue",
  pre: "slate",
  prerelease: "slate",
};

export const BRANCH: Record<string, Tone> = {
  flight: "blue",
  waiting: "orange",
  abandoned: "slate",
  merged: "violet",
};

export const PULL: Record<string, Mark> = {
  open: "active",
  merged: "violet",
  closed: "gone",
  draft: "slate",
};

export const PRIORITY: Record<string, Tone> = {
  act: "orange",
  plan: "blue",
  watch: "slate",
  fine: "mist",
};

export const COUPLING: Record<string, Tone> = { folder: "violet", across: "orange", test: "sky" };

const REPO_TONES: readonly Tone[] = [
  "violet",
  "teal",
  "orange",
  "blue",
  "pink",
  "sky",
  "orchid",
  "slate",
];

/** A repository's colour, fixed by its name so it is the same on every screen. */
export function repoTone(id: string): Tone {
  let h = 0;
  for (const ch of id.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return REPO_TONES[h % REPO_TONES.length] ?? "violet";
}
