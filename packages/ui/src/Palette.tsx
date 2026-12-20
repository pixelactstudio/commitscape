import { useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  CircleDot,
  FileCode2,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Package,
  Search,
  Swords,
  Tag,
  type LucideIcon,
} from "lucide-react";
import {
  isShaPrefix,
  TOP_MAX,
  type CommitPage,
  type DataSource,
  type Dependencies,
  type IssueRow,
  type MapBlock,
  type MapLevel,
  type People,
  type Presence,
  type PullRow,
  type Releases,
} from "@commitscape/data";
import { Face } from "./components/Face";
import { date, grouped } from "./format";
import { dataQuery, useSource } from "./data";
import { jumpSource, type Jump, type JumpSource } from "./jump";
import { codeLink } from "./code/address";
import { treeQuery } from "./code/data";
import { gitKey, useGitOptional, type GitSource } from "./git/source";
import { SCREENS, TITLES, type Route, type Screen } from "./route";
import * as to from "./to";
import { SCREEN_VIEWS } from "./screens/registry";
import { CommandMenu, CommandMenuGroup, CommandMenuRow } from "./sheet/command";
import { SiteSearchContext, type SiteHit } from "./shell/search";

const ABOUT: Record<Screen, string> = {
  overview: "The Report at a glance",
  activity: "Commits, kinds of work, week rhythm",
  people: "Who writes it",
  universe: "The whole history as a map",
  commits: "Every commit, newest first",
  pulls: "Open, merged and closed",
  issues: "Opened, closed and the backlog",
  branches: "In flight, waiting, abandoned",
  releases: "Every release and Unreleased work",
  digest: "One week: commits, newcomers, merges, releases",
  code: "The source at HEAD",
  risk: "Hotspots, owners, coupling",
  deps: "Direct dependencies and what to act on",
  vitals: "Is it kept, how it ships, how it answers",
};

const PRESENCE_WORD: Record<Presence, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

const SHOWN: Record<string, number> = {
  Files: 5,
  Folders: 4,
  People: 5,
  "Pull requests": 4,
  Issues: 4,
  Releases: 3,
  Branches: 3,
  Dependencies: 3,
  Screens: 12,
};

const ORDER = [
  "Files",
  "Folders",
  "People",
  "Pull requests",
  "Issues",
  "Commits",
  "Releases",
  "Branches",
  "Dependencies",
  "Screens",
] as const;

const ICONS: Record<string, LucideIcon> = {
  "Pull requests": GitPullRequest,
  Issues: CircleDot,
  Releases: Tag,
  Branches: GitBranch,
  Dependencies: Package,
};

const LABEL: Record<string, string> = { Screens: "Go to" };

const SITE_SHOWN = 5;

type CommitHit = { sha: string; subject: string; who: string | null; at: number };

/** The Report's command menu, with the Site's repositories and people beside it: its files, folders, people, pull requests, commits (by words or the start of a hash), releases, branches, dependencies and screens, one keystroke away. */
export function Palette({
  isOpen,
  onOpenChange,
  window,
  go,
  route,
  screens,
  scope,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  window: string;
  go: (change: Partial<Route>) => void;
  route: Route;
  screens?: readonly Screen[];
  scope?: string;
}) {
  const source = useSource();
  const git = useGitOptional();
  const client = useQueryClient();
  const code = git !== null;
  const list = screens ?? SCREENS;
  const items = useMemo(
    () => (isOpen ? jumps(source, window, list, git, client) : Promise.resolve([])),
    [isOpen, source, window, list, git, client],
  );
  const finder = useMemo(() => jumpSource(items), [items]);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ finder: JumpSource | null; asked: string; list: Jump[] }>({
    finder: null,
    asked: "",
    list: [],
  });
  const [commits, setCommits] = useState<{ asked: string; rows: CommitHit[] }>({
    asked: "",
    rows: [],
  });
  const [pulls, setPulls] = useState<{ asked: string; rows: Jump[] }>({ asked: "", rows: [] });
  const [issues, setIssues] = useState<{ asked: string; rows: Jump[] }>({ asked: "", rows: [] });
  const site = useContext(SiteSearchContext);
  const [elsewhere, setElsewhere] = useState<{ asked: string; rows: SiteHit[] }>({
    asked: "",
    rows: [],
  });
  const asked = query.trim();
  const found = result.list;
  const loading = result.finder !== finder || result.asked !== asked;
  const hits = useMemo(() => (commits.asked === asked ? commits.rows : []), [commits, asked]);
  const pullHits = useMemo(() => (pulls.asked === asked ? pulls.rows : []), [pulls, asked]);
  const issueHits = useMemo(() => (issues.asked === asked ? issues.rows : []), [issues, asked]);

  const change = (open: boolean) => {
    if (!open) setQuery("");
    onOpenChange(open);
  };

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    void (asked ? finder.search(asked) : finder.bootstrap()).then(
      (list) => live && setResult({ finder, asked, list }),
    );
    return () => {
      live = false;
    };
  }, [finder, asked, isOpen]);

  useEffect(() => {
    if (!isOpen || !site) return;
    let live = true;
    void Promise.resolve(asked ? site.search(asked) : site.bootstrap())
      .catch(() => [] as SiteHit[])
      .then((rows) => live && setElsewhere({ asked, rows }));
    return () => {
      live = false;
    };
  }, [site, asked, isOpen]);

  const siteGroups = useMemo(() => {
    const by = new Map<string, SiteHit[]>();
    for (const h of elsewhere.asked === asked ? elsewhere.rows : [])
      by.set(h.group, [...(by.get(h.group) ?? []), h]);
    return [...by.entries()].map(([group, rows]) => ({ group, rows: rows.slice(0, SITE_SHOWN) }));
  }, [elsewhere, asked]);

  useEffect(() => {
    if (!isOpen || asked.length < 2) return;
    let live = true;
    const wait = setTimeout(() => {
      const byHash =
        git && isShaPrefix(asked)
          ? git.commit(asked.toLowerCase()).then(
              (c): CommitHit[] => [
                { sha: c.sha, subject: c.subject, who: c.person?.name ?? null, at: c.at },
              ],
              () => [],
            )
          : Promise.resolve([]);
      Promise.all([byHash, source.commits({ q: asked, mainline: 1, limit: 3 }).then(commitHits)])
        .then(
          ([exact, worded]) =>
            live &&
            setCommits({
              asked,
              rows: [...exact, ...worded.filter((w) => !exact.some((e) => e.sha === w.sha))],
            }),
        )
        .catch(() => undefined);
      if (git)
        git
          .pulls({ q: asked.replace(/^#/, ""), state: "all", window: "all" })
          .then((page) => live && setPulls({ asked, rows: page.rows.map(pullJump) }))
          .catch(() => undefined);
      if (git?.issues)
        git
          .issues({ q: asked.replace(/^#/, ""), window: "all" })
          .then((page) => live && setIssues({ asked, rows: page.rows.map(issueJump) }))
          .catch(() => undefined);
    }, 160);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [source, git, asked, isOpen]);

  const groups = useMemo(() => {
    const by = new Map<string, Jump[]>();
    const number = /^#?(\d{1,7})$/.exec(asked)?.[1];
    const typed: Jump[] =
      git && number && !pullHits.some((p) => p.id === `pull:${number}`)
        ? [
            {
              id: `pull:${number}`,
              label: `Pull request #${number}`,
              auxiliaryData: { group: "Pull requests", to: to.pull(Number(number)) },
            },
          ]
        : [];
    const typedIssue: Jump[] =
      git?.issues && number && !issueHits.some((p) => p.id === `issue:${number}`)
        ? [
            {
              id: `issue:${number}`,
              label: `Issue #${number}`,
              auxiliaryData: { group: "Issues", to: to.issue(Number(number)) },
            },
          ]
        : [];
    for (const j of [...typed, ...pullHits, ...typedIssue, ...issueHits, ...found]) {
      const g = j.auxiliaryData?.group ?? "Screens";
      by.set(g, [...(by.get(g) ?? []), j]);
    }
    return ORDER.map((g) => ({ group: g, rows: (by.get(g) ?? []).slice(0, SHOWN[g] ?? 6) })).filter(
      (g) => g.rows.length > 0 || (g.group === "Commits" && hits.length > 0),
    );
  }, [found, hits, pullHits, issueHits, git, asked]);

  const pick = (id: string, mod: boolean) => {
    change(false);
    if (id.startsWith("site:")) {
      const hit = siteGroups.flatMap((g) => g.rows).find((h) => `site:${h.id}` === id);
      if (hit && site) site.open(hit.href);
      return;
    }
    if (id.startsWith("commits:"))
      return go({
        screen: "commits",
        q: id.slice("commits:".length),
        id: undefined,
        file: undefined,
      });
    const hit = id.startsWith("commit:") ? hits.find((h) => `commit:${h.sha}` === id) : undefined;
    if (hit)
      return go(
        code
          ? to.routeTo(route, to.commit(hit.sha))
          : { screen: "commits", q: hit.sha.slice(0, 12), id: undefined, file: undefined },
      );
    const jump = groups.flatMap((g) => g.rows).find((j) => j.id === id)?.auxiliaryData;
    if (!jump) return;
    if (jump.file && mod) go(codeLink(route, jump.file));
    else go(to.routeTo(route, jump.to));
  };

  return (
    <CommandMenu
      open={isOpen}
      onOpenChange={change}
      title={site ? "Search this Report, other repositories and people" : "Search this Report"}
      placeholder={
        site
          ? "Files, people, pull requests, commits, or another repository"
          : "Files, people, pull requests, issues, commits, releases, branches, dependencies"
      }
      scope={scope ? `in ${scope}` : undefined}
      query={query}
      onQueryChange={setQuery}
      onAction={(value, details) => {
        const e = details.event as KeyboardEvent | MouseEvent | undefined;
        pick(value, !!e && (e.metaKey || e.ctrlKey));
      }}
      hints={code ? [{ keys: ["⌘ ↵"], label: "open in the Code window", wide: true }] : []}
      loading={loading && found.length === 0}
      empty={
        site
          ? "Nothing by that name in this Window or on GitHub."
          : "Nothing by that name in this Window."
      }
    >
      {groups.map(({ group, rows }) => (
        <CommandMenuGroup key={group} label={LABEL[group] ?? group}>
          {group === "Commits" &&
            hits.map((h) => (
              <CommandMenuRow
                key={h.sha}
                value={`commit:${h.sha}`}
                icon={GitCommitHorizontal}
                name={h.subject}
                meta={h.who ?? undefined}
                right={date(h.at)}
              />
            ))}
          {rows.map((j) => (
            <JumpRow key={j.id} jump={j} screens={list} />
          ))}
        </CommandMenuGroup>
      ))}
      {siteGroups.map(({ group, rows }) => (
        <CommandMenuGroup key={`site:${group}`} label={group}>
          {rows.map((h) => (
            <SiteRow key={h.id} hit={h} />
          ))}
        </CommandMenuGroup>
      ))}
    </CommandMenu>
  );
}

function SiteRow({ hit }: { hit: SiteHit }) {
  const repo = hit.kind === "repo";
  const [owner, name] = hit.label.split("/");
  return (
    <CommandMenuRow
      value={`site:${hit.id}`}
      lead={
        hit.face && hit.kind !== "versus" ? (
          <Face
            login={hit.face}
            name={hit.face}
            size={20}
            shape={repo ? "rounded" : "circle"}
            decorative
          />
        ) : undefined
      }
      icon={hit.kind === "versus" ? Swords : Search}
      name={
        repo && name ? (
          <>
            <span className="font-normal text-ink-3">{owner} / </span>
            {name}
          </>
        ) : (
          hit.label
        )
      }
      meta={hit.hint}
    />
  );
}

function JumpRow({ jump, screens }: { jump: Jump; screens: readonly Screen[] }) {
  const a = jump.auxiliaryData;
  const group = a?.group;
  if (group === "People")
    return (
      <CommandMenuRow
        value={jump.id}
        lead={<Face login={a?.login} name={jump.label} size={20} decorative />}
        name={jump.label}
        meta={a?.meta}
        right={a?.hint}
      />
    );
  if (group === "Files" || group === "Folders") {
    const parts = jump.label.replace(/\/$/, "").split("/");
    return (
      <CommandMenuRow
        value={jump.id}
        icon={group === "Files" ? FileCode2 : Folder}
        name={parts.at(-1) ?? jump.label}
        meta={a?.meta}
        right={a?.hint}
      />
    );
  }
  const icon = group ? ICONS[group] : undefined;
  if (icon)
    return (
      <CommandMenuRow
        value={jump.id}
        icon={icon}
        name={jump.label}
        meta={a?.meta}
        right={a?.hint}
      />
    );
  if (group === "Commits")
    return (
      <CommandMenuRow
        value={jump.id}
        icon={GitCommitHorizontal}
        name={jump.label}
        meta="on the Commits screen"
      />
    );
  const screen = a?.to.screen;
  const screenIcon: LucideIcon | undefined = screen ? SCREEN_VIEWS[screen].icon : undefined;
  const place = screen ? screens.indexOf(screen) : -1;
  return (
    <CommandMenuRow
      value={jump.id}
      icon={screenIcon}
      name={jump.label}
      meta={a?.meta}
      right={place >= 0 && place < 9 ? String(place + 1) : undefined}
    />
  );
}

function commitHits(page: CommitPage): CommitHit[] {
  return page.rows.slice(0, 3).map((r) => ({
    sha: r.sha,
    subject: r.subject,
    who: page.people[String(r.personId)]?.name ?? null,
    at: r.at,
  }));
}

function fileMeta(b: MapBlock, parent: string | undefined): string {
  const parts = [parent, b.role ?? undefined].filter(Boolean) as string[];
  const facts: string[] = [];
  if (b.hotspots > 0) facts.push("Hotspot");
  if (b.owner)
    facts.push(
      b.owner_state && b.owner_state !== "active"
        ? `${b.owner.name}, ${PRESENCE_WORD[b.owner_state]}`
        : b.owner.name,
    );
  return [...parts, facts.join(", ")].filter(Boolean).join(" · ");
}

function pullJump(p: PullRow): Jump {
  return {
    id: `pull:${p.number}`,
    label: p.title,
    auxiliaryData: {
      group: "Pull requests",
      to: to.pull(p.number),
      meta: `#${p.number}${p.author ? ` by ${p.author}` : ""}`,
      hint: p.state === "merged" ? "Merged" : p.state === "closed" ? "Closed" : "Open",
      words: `#${p.number} ${p.number} ${p.author ?? ""}`,
    },
  };
}

function issueJump(i: IssueRow): Jump {
  return {
    id: `issue:${i.number}`,
    label: i.title,
    auxiliaryData: {
      group: "Issues",
      to: to.issue(i.number),
      meta: `#${i.number}${i.author ? ` by ${i.author}` : ""}`,
      hint: i.state === "open" ? "Open" : "Closed",
      words: `#${i.number} ${i.number} ${i.author ?? ""}`,
    },
  };
}

const plural = (n: number, one: string, many: string) => `${grouped(n)} ${n === 1 ? one : many}`;

async function jumps(
  source: DataSource,
  window: string,
  screens: readonly Screen[],
  git: GitSource | null,
  client: QueryClient,
): Promise<Jump[]> {
  const soft = <T,>(p: Promise<T>) => p.catch(() => null);
  const kept = <T,>(path: string, params: Record<string, string | number>) =>
    client.fetchQuery(dataQuery<T>(source, path, params)).then((a) => a.data);
  const [people, everyone, map, tree, releases, branches, deps] = await Promise.all([
    kept<People>("/api/people", { window }),
    window === "all" ? null : kept<People>("/api/people", { window: "all" }),
    kept<MapLevel>("/api/map", { window }),
    git ? soft(client.fetchQuery(treeQuery(git))) : null,
    kept<Releases>("/api/releases", { top: TOP_MAX }),
    git
      ? soft(
          client.fetchQuery({
            queryKey: gitKey(git, "branches"),
            queryFn: () => git.branches(),
            staleTime: Infinity,
          }),
        )
      : null,
    kept<Dependencies>("/api/deps", { top: TOP_MAX }),
  ]);
  const out: Jump[] = screens.map((s) => ({
    id: `screen:${s}`,
    label: TITLES[s],
    auxiliaryData: {
      group: "Screens",
      to: { screen: s, id: undefined, file: undefined },
      meta: s === "people" && people ? `${grouped(people.people.length)} in the Window` : ABOUT[s],
    },
  }));
  const inWindow = new Set((people?.people ?? []).map((p) => p.person.id));
  for (const [p, here] of [
    ...(people?.people ?? []).map((p) => [p, true] as const),
    ...(everyone?.people ?? [])
      .filter((p) => !inWindow.has(p.person.id))
      .map((p) => [p, false] as const),
  ]) {
    out.push({
      id: `person:${p.person.id}`,
      label: p.person.name,
      auxiliaryData: {
        group: "People",
        to: to.person(p.person.id),
        login: p.person.login,
        meta:
          [p.state ? PRESENCE_WORD[p.state] : undefined, here ? undefined : "before the Window"]
            .filter(Boolean)
            .join(", ") || undefined,
        hint: plural(p.commits, "commit", "commits"),
        words: p.person.login ?? undefined,
      },
    });
  }
  const files = new Map<string, MapBlock>();
  for (const b of map?.children ?? []) {
    for (const c of [b, ...b.inside]) {
      const parent = c.path.replace(/\/$/, "").split("/").slice(-2, -1)[0];
      if (c.file) files.set(c.path, c);
      else if (!tree)
        out.push({
          id: `folder:${c.path}`,
          label: c.path,
          auxiliaryData: {
            group: "Folders",
            to: to.folder(c.path),
            meta: parent ? `${parent} /` : undefined,
            hint: plural(c.files, "file", "files"),
          },
        });
    }
  }
  for (const d of tree?.dirs ?? []) {
    if (d.path === "" || d.path === "/") continue;
    const path = d.path.endsWith("/") ? d.path : `${d.path}/`;
    const parent = path.replace(/\/$/, "").split("/").slice(-2, -1)[0];
    out.push({
      id: `folder:${path}`,
      label: path,
      auxiliaryData: {
        group: "Folders",
        to: to.folder(path),
        meta: parent ? `${parent} /` : undefined,
        hint: plural(d.files, "file", "files"),
      },
    });
  }
  const paths = tree ? tree.paths : [...files.keys()];
  for (const f of paths) {
    const parent = f.split("/").slice(-2, -1)[0];
    const b = files.get(f);
    out.push({
      id: `file:${f}`,
      label: f,
      auxiliaryData: {
        group: "Files",
        to: to.file(f),
        meta: b ? fileMeta(b, parent) : parent ? `${parent} /` : undefined,
        hint: b ? `${grouped(b.lines)} lines` : undefined,
        ...(git ? { file: f } : {}),
      },
    });
  }
  for (const r of releases?.tags ?? [])
    out.push({
      id: `release:${r.name}`,
      label: r.name,
      auxiliaryData: {
        group: "Releases",
        to: to.release(r.name),
        meta: date(r.time),
        hint: plural(r.commits, "commit", "commits"),
      },
    });
  for (const b of branches?.branches ?? [])
    out.push({
      id: `branch:${b.name}`,
      label: b.name,
      auxiliaryData: {
        group: "Branches",
        to: to.branch(b.pull?.number),
        meta: b.pull ? `#${b.pull.number} ${b.pull.title}` : b.author,
        hint: date(b.at),
        words: b.login ?? undefined,
      },
    });
  for (const d of deps?.packages ?? [])
    out.push({
      id: `dep:${d.ecosystem}:${d.name}`,
      label: d.name,
      auxiliaryData: {
        group: "Dependencies",
        to: to.dep(d.ecosystem, d.name),
        meta: d.ecosystem,
        hint: d.resolved ?? d.wanted,
      },
    });
  return out;
}
