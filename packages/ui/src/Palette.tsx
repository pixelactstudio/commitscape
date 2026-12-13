import { useEffect, useMemo, useState } from "react";
import { FileCode2, Folder, GitCommitHorizontal, type LucideIcon } from "lucide-react";
import type {
  CommitPage,
  DataSource,
  MapBlock,
  MapLevel,
  People,
  Presence,
} from "@commitscape/data";
import { Face } from "./components/Face";
import { date, grouped } from "./format";
import { useSource } from "./data";
import { jumpSource, type Jump, type JumpSource } from "./jump";
import { codeLink } from "./code/address";
import { useGitOptional } from "./git/source";
import { SCREENS, TITLES, type Route, type Screen } from "./route";
import { SCREEN_VIEWS } from "./screens/registry";
import { CommandMenu, CommandMenuGroup, CommandMenuRow } from "./sheet/command";

const ABOUT: Record<Screen, string> = {
  overview: "The Report at a glance",
  activity: "Commits, kinds of work, week rhythm",
  people: "Who writes it",
  universe: "The whole history as a map",
  commits: "Every commit, newest first",
  pulls: "Open, merged and closed",
  branches: "In flight, waiting, abandoned",
  releases: "Every release and Unreleased work",
  code: "The source at HEAD",
  risk: "Hotspots, owners, coupling",
  deps: "Direct dependencies and what to act on",
  vitals: "Is it kept, how it ships, how it answers",
};

const PRESENCE_WORD: Record<Presence, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

const SHOWN: Record<string, number> = { Files: 5, Folders: 4, People: 5, Screens: 12 };

const ORDER = ["Files", "Folders", "People", "Commits", "Screens"] as const;

const LABEL: Record<string, string> = { Screens: "Go to" };

type CommitHit = { sha: string; subject: string; who: string | null; at: number };

/** The Report's command menu: its files, folders, people, commits and screens, one keystroke away. */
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
  const code = useGitOptional() !== null;
  const list = screens ?? SCREENS;
  const items = useMemo(
    () => (isOpen ? jumps(source, window, list, code) : Promise.resolve([])),
    [isOpen, source, window, list, code],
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
  const asked = query.trim();
  const found = result.list;
  const loading = result.finder !== finder || result.asked !== asked;
  const hits = useMemo(() => (commits.asked === asked ? commits.rows : []), [commits, asked]);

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
    if (!isOpen || asked.length < 2) return;
    let live = true;
    const wait = setTimeout(() => {
      source
        .commits({ q: asked, mainline: 1, limit: 3 })
        .then((page) => live && setCommits({ asked, rows: commitHits(page) }))
        .catch(() => undefined);
    }, 160);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [source, asked, isOpen]);

  const groups = useMemo(() => {
    const by = new Map<string, Jump[]>();
    for (const j of found) {
      const g = j.auxiliaryData?.group ?? "Screens";
      by.set(g, [...(by.get(g) ?? []), j]);
    }
    return ORDER.map((g) => ({ group: g, rows: (by.get(g) ?? []).slice(0, SHOWN[g] ?? 6) })).filter(
      (g) => g.rows.length > 0 || (g.group === "Commits" && hits.length > 0),
    );
  }, [found, hits]);

  const pick = (id: string, mod: boolean) => {
    change(false);
    if (id.startsWith("commits:"))
      return go({
        screen: "commits",
        q: id.slice("commits:".length),
        id: undefined,
        file: undefined,
      });
    const hit = id.startsWith("commit:") ? hits.find((h) => `commit:${h.sha}` === id) : undefined;
    if (hit) return go({ screen: "commits", q: hit.subject, id: undefined, file: undefined });
    const jump = found.find((j) => j.id === id)?.auxiliaryData;
    if (!jump) return;
    if (jump.file && mod) go(codeLink(route, jump.file));
    else go(jump.to);
  };

  return (
    <CommandMenu
      open={isOpen}
      onOpenChange={change}
      title="Search this Report"
      placeholder="Files, folders, people, commits and screens"
      scope={scope ? `in ${scope}` : undefined}
      query={query}
      onQueryChange={setQuery}
      onAction={(value, details) => {
        const e = details.event as KeyboardEvent | MouseEvent | undefined;
        pick(value, !!e && (e.metaKey || e.ctrlKey));
      }}
      hints={code ? [{ keys: ["⌘ ↵"], label: "open in the Code window", wide: true }] : []}
      loading={loading && found.length === 0}
      empty="Nothing by that name in this Window."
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
    </CommandMenu>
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
  const icon: LucideIcon | undefined = screen ? SCREEN_VIEWS[screen].icon : undefined;
  const place = screen ? screens.indexOf(screen) : -1;
  return (
    <CommandMenuRow
      value={jump.id}
      icon={icon}
      name={jump.label}
      meta={a?.meta}
      right={place >= 0 && place < 9 ? String(place + 1) : undefined}
    />
  );
}

function commitHits(page: CommitPage): CommitHit[] {
  return page.rows
    .slice(0, 3)
    .map((r) => ({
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

async function jumps(
  source: DataSource,
  window: string,
  screens: readonly Screen[],
  code: boolean,
): Promise<Jump[]> {
  const soft = <T,>(p: Promise<T>) => p.catch(() => null);
  const [people, map] = await Promise.all([
    soft(source.get<People>("/api/people", { window })),
    soft(source.get<MapLevel>("/api/map", { window })),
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
  for (const p of people?.people ?? []) {
    out.push({
      id: `person:${p.person.id}`,
      label: p.person.name,
      auxiliaryData: {
        group: "People",
        to: { screen: "people", id: p.person.id },
        login: p.person.login,
        meta: p.state ? PRESENCE_WORD[p.state] : undefined,
        hint: `${grouped(p.commits)} ${p.commits === 1 ? "commit" : "commits"}`,
      },
    });
  }
  const files = new Map<string, MapBlock>();
  for (const b of map?.children ?? []) {
    for (const c of [b, ...b.inside]) {
      const parent = c.path.replace(/\/$/, "").split("/").slice(-2, -1)[0];
      if (c.file) files.set(c.path, c);
      else
        out.push({
          id: `folder:${c.path}`,
          label: c.path,
          auxiliaryData: {
            group: "Folders",
            to: { screen: "code", code: c.path },
            meta: parent ? `${parent} /` : undefined,
            hint: `${grouped(c.files)} ${c.files === 1 ? "file" : "files"}`,
          },
        });
    }
  }
  for (const [f, b] of files) {
    const parent = f.split("/").slice(-2, -1)[0];
    out.push({
      id: `file:${f}`,
      label: f,
      auxiliaryData: {
        group: "Files",
        to: { screen: "code", code: f },
        meta: fileMeta(b, parent),
        hint: `${grouped(b.lines)} lines`,
        ...(code ? { file: f } : {}),
      },
    });
  }
  return out;
}
