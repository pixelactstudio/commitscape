import { FILE_INFO, type Atlas } from "@commitscape/data/universe";

const SHOWN = 8;
const MOSTLY = 0.5;
const OTHERS = "Others";

const DOCS = "Docs";
const STYLES = "Styles";
const DATA = "Config and data";
const PICTURES = "Pictures and fonts";

const FAMILIES: Record<string, string> = {
  TSX: "TypeScript",
  JSX: "JavaScript",
  Markdown: DOCS,
  MDX: DOCS,
  CSS: STYLES,
  SCSS: STYLES,
  Sass: STYLES,
  Less: STYLES,
  Stylus: STYLES,
  JSON: DATA,
  YAML: DATA,
  TOML: DATA,
  XML: DATA,
};

const ENDINGS: Record<string, string> = Object.fromEntries(
  (
    [
      [DOCS, "md mdx markdown txt rst adoc license"],
      [DATA, "json jsonl ndjson json5 yaml yml toml lock ini cfg conf env xml csv properties"],
      [
        PICTURES,
        "svg png jpg jpeg gif webp avif ico icns bmp mp4 webm ttf otf woff woff2 eot psd pdf",
      ],
    ] as const
  ).flatMap(([kind, ends]) => ends.split(" ").map((e) => [e, kind])),
);

/** What a file is written in; for one that is in no language, what it holds, read from its name. */
export function kindOf(language: string | null, name: string): string {
  if (language) return FAMILIES[language] ?? language;
  const low = name.toLowerCase();
  const end = low.slice(low.lastIndexOf(".") + 1).replace(/^license.*/, "license");
  return Object.hasOwn(ENDINGS, end) ? (ENDINGS[end] as string) : OTHERS;
}

/** The kinds some files fall in, those with the most lines first and the rest as others. Where one language has at least half of the lines, its tests are a kind of their own. `own` is how many have a colour of their own. */
export function kindsOf(
  atlas: Atlas,
  names: readonly string[] | null,
  files: readonly number[],
  test: number,
): { names: string[]; own: number; rowOf: (file: number) => number } {
  const { language, lines, info } = atlas.files;
  const basic = (f: number) =>
    kindOf(atlas.languages[(language[f] as number) - 1] ?? null, names?.[f] ?? "");
  const count = (of: (f: number) => string): [string, number][] => {
    const by = new Map<string, number>();
    for (const f of files)
      by.set(of(f), (by.get(of(f)) ?? 0) + Math.max(0, lines[f] as number) + 1);
    return [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  };
  const total = files.reduce((n, f) => n + Math.max(0, lines[f] as number) + 1, 0);
  const [first] = count(basic).filter(([k]) => k !== OTHERS);
  const split = first && first[1] >= total * MOSTLY ? first[0] : null;
  const full = (f: number): string => {
    const kind = basic(f);
    return kind === split && ((info[f] as number) & FILE_INFO.role) === test
      ? `${kind} tests`
      : kind;
  };
  const ranked = count(full).filter(([k]) => k !== OTHERS);
  const shown = ranked.slice(0, SHOWN).map(([k]) => k);
  const at = new Map(shown.map((k, i) => [k, i]));
  return {
    names: [...shown, OTHERS],
    own: shown.length,
    rowOf: (f) => at.get(full(f)) ?? shown.length,
  };
}
