import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  FileCode01,
  Folder,
  GitBranch01,
  GitCommit,
  GitMerge,
  GitPullRequest,
  AlertCircle,
  Package,
  Tag01,
} from "@untitledui/icons";
import {
  isShaPrefix,
  TOP_MAX,
  type DataSource,
  type Dependencies,
  type MapBlock,
  type MapLevel,
  type People,
  type Releases,
} from "@commitscape/data";
import { copyText } from "../clipboard";
import { treeQuery } from "../code/data";
import { dataQuery } from "../data";
import { Avatar } from "../ds/Avatar";
import type { Icon } from "../ds/Button";
import { gitKey, type GitSource } from "../git/source";
import { date, grouped } from "../format";
import { GIT_SCREENS, TITLES, type Route, type Screen } from "../route";
import { routeTo, type Target } from "../to";
import * as to from "../to";
import { FilePreview } from "./FilePreview";
import { reportHref } from "./href";
import type { SearchHit, SearchKindId } from "./model";
import type { SearchSource } from "./source";

type Ask = {
  data: DataSource;
  git: GitSource | null;
  client: QueryClient;
  window: string;
  repo: { owner: string; name: string };
  screens: readonly Screen[];
  me: number | undefined;
  open: (target: Target) => void;
  icons: Record<Screen, Icon>;
};

const plural = (n: number, one: string) => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;
const parentOf = (path: string) => path.replace(/\/$/, "").split("/").slice(0, -1).join("/");
const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) ?? path;

type Indexed = SearchHit & { words: string };

/** Everything of a Report that is named: its files, folders, people, releases, branches and packages. */
async function index(ask: Ask): Promise<Indexed[]> {
  const { data, git, client, window, repo } = ask;
  const full = `${repo.owner}/${repo.name}`.toLowerCase();
  const soft = <T,>(p: Promise<T>) => p.catch(() => null);
  const kept = <T,>(path: string, params: Record<string, string | number>) =>
    client.fetchQuery(dataQuery<T>(data, path, params)).then((a) => a.data);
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
  const out: Indexed[] = [];
  const add = (hit: Omit<Indexed, "near" | "run" | "href" | "words"> & { words?: string }, target: Target) =>
    out.push({
      ...hit,
      near: true,
      href: reportHref(`${repo.owner}/${repo.name}`, target),
      run: () => ask.open(target),
      words: `${hit.title} ${hit.words ?? ""}`.toLowerCase(),
    });
  const active = new Set<number>();
  for (const list of [people, everyone])
    for (const p of list?.people ?? []) {
      if (active.has(p.person.id)) continue;
      active.add(p.person.id);
      add(
        {
          id: `person:${(p.person.login ?? p.person.name).toLowerCase()}`,
          kind: "person",
          title: p.person.name,
          detail: `${p.person.login ? `@${p.person.login}, ` : ""}${plural(p.commits, "commit")}`,
          word: "Person",
          lead: <Avatar name={p.person.name} login={p.person.login ?? null} size={24} />,
          words: p.person.login ?? undefined,
        },
        to.person(p.person.id),
      );
    }
  const files = new Map<string, MapBlock>();
  const folders = new Map<string, number>();
  for (const b of map?.children ?? [])
    for (const block of [b, ...b.inside])
      if (block.file) files.set(block.path, block);
      else folders.set(block.path.replace(/\/$/, ""), block.files);
  for (const d of tree?.dirs ?? [])
    if (d.path !== "" && d.path !== "/") folders.set(d.path.replace(/\/$/, ""), d.files);
  for (const [path, count] of folders) {
    const parent = parentOf(path);
    add(
      {
        id: `file:${full}:${path}`,
        kind: "file",
        title: nameOf(path),
        detail: `${parent ? `${parent}, ` : ""}${plural(count, "file")}`,
        word: "Folder",
        icon: Folder,
        words: path,
      },
      to.folder(path),
    );
  }
  for (const path of tree ? tree.paths : files.keys()) {
    const block = files.get(path);
    const open = () => ask.open(to.file(path));
    const copy = () => void copyText(path);
    const showOnMap = ask.screens.includes("universe")
      ? () => ask.open({ screen: "universe", folder: parentOf(path) || undefined })
      : undefined;
    out.push({
      id: `file:${full}:${path}`,
      kind: "file",
      title: nameOf(path),
      detail: parentOf(path) || undefined,
      word: "File",
      icon: FileCode01,
      near: true,
      href: reportHref(`${repo.owner}/${repo.name}`, to.file(path)),
      run: open,
      copy: path,
      map: showOnMap,
      preview: () => (
        <FilePreview
          source={data}
          path={path}
          window={window}
          me={ask.me}
          onMap={showOnMap}
          onCopy={copy}
        />
      ),
      words: `${path} ${block?.owner?.name ?? ""}`.toLowerCase(),
    });
  }
  for (const r of releases?.tags ?? [])
    add(
      {
        id: `release:${full}:${r.name}`,
        kind: "release",
        title: r.name,
        detail: `${date(r.time)}, ${plural(r.commits, "commit")}`,
        word: "Release",
        icon: Tag01,
      },
      to.release(r.name),
    );
  for (const b of branches?.branches ?? [])
    add(
      {
        id: `branch:${full}:${b.name}`,
        kind: "branch",
        title: b.name,
        detail: b.pull ? `#${b.pull.number} ${b.pull.title}` : `${b.author}, ${date(b.at)}`,
        word: "Branch",
        icon: GitBranch01,
        words: b.login ?? undefined,
      },
      b.pull ? to.branch(b.pull.number) : { screen: "branches", branch: b.name },
    );
  for (const d of deps?.packages ?? [])
    add(
      {
        id: `package:${d.name.toLowerCase()}`,
        kind: "package",
        title: d.name,
        detail: `${d.ecosystem} ${d.resolved ?? d.wanted}`,
        word: "Package",
        icon: Package,
      },
      to.dep(d.ecosystem, d.name),
    );
  return out;
}

async function asked(ask: Ask, q: string, kind: SearchKindId | null): Promise<SearchHit[]> {
  const { data, git, repo, open } = ask;
  const full = `${repo.owner}/${repo.name}`;
  const id = full.toLowerCase();
  const wants = (k: SearchKindId) => !kind || kind === k;
  const hit = (h: SearchHit, target: Target): SearchHit => ({
    ...h,
    near: true,
    href: reportHref(full, target),
    run: () => open(target),
  });
  const number = /^\d{1,7}$/.exec(q)?.[0];
  const long = q.length >= 2 || number !== undefined;
  const nothing = () => [] as SearchHit[];
  const pulls =
    git && long && wants("pull")
      ? git.pulls({ q, state: "all", window: "all" }).then(
          (page) =>
            page.rows.map((p) =>
              hit(
                {
                  id: `pull:${id}#${p.number}`,
                  kind: "pull",
                  title: p.title,
                  detail: `#${p.number}${p.author ? ` by ${p.author}` : ""}`,
                  word: p.state === "merged" ? "Merged" : p.state === "closed" ? "Closed" : "Open",
                  group: p.state === "merged" ? "Merged" : p.state === "closed" ? "Closed" : "Open",
                  icon: p.state === "merged" ? GitMerge : GitPullRequest,
                },
                to.pull(p.number),
              ),
            ),
          nothing,
        )
      : nothing();
  const issues =
    git?.issues && long && wants("issue")
      ? git.issues({ q, window: "all" }).then(
          (page) =>
            page.rows.map((i) =>
              hit(
                {
                  id: `issue:${id}#${i.number}`,
                  kind: "issue",
                  title: i.title,
                  detail: `#${i.number}${i.author ? ` by ${i.author}` : ""}`,
                  word: i.state === "open" ? "Open" : "Closed",
                  group: i.state === "open" ? "Open" : "Closed",
                  icon: AlertCircle,
                },
                to.issue(i.number),
              ),
            ),
          nothing,
        )
      : nothing();
  const commits =
    long && wants("commit")
      ? data.commits({ q, mainline: 1, limit: 5 }).then(
          (page) =>
            page.rows.map((c) =>
              hit(
                {
                  id: `commit:${c.sha}`,
                  kind: "commit",
                  title: c.subject,
                  detail: [
                    c.sha.slice(0, 7),
                    page.people[String(c.personId)]?.name,
                    date(c.at),
                  ]
                    .filter(Boolean)
                    .join(", "),
                  word: "Commit",
                  icon: GitCommit,
                },
                to.commit(c.sha),
              ),
            ),
          nothing,
        )
      : nothing();
  const byHash =
    git && isShaPrefix(q) && wants("commit")
      ? git.commit(q.toLowerCase()).then(
          (c): SearchHit[] => [
            hit(
              {
                id: `commit:${c.sha}`,
                kind: "commit",
                title: c.subject,
                detail: [c.sha.slice(0, 7), c.person?.name, date(c.at)].filter(Boolean).join(", "),
                word: "Commit",
                icon: GitCommit,
                far: 0,
              },
              to.commit(c.sha),
            ),
          ],
          nothing,
        )
      : nothing();
  const found = (await Promise.all([byHash, pulls, issues, commits])).flat();
  if (number && git && wants("pull") && !found.some((f) => f.id === `pull:${id}#${number}`))
    found.push(
      hit(
        {
          id: `pull:${id}#${number}`,
          kind: "pull",
          title: `Pull request #${number}`,
          word: "Open",
          far: 5,
          group: "By number",
          icon: GitPullRequest,
        },
        to.pull(Number(number)),
      ),
    );
  if (long && wants("commit"))
    found.push(
      hit(
        {
          id: `commits:${q}`,
          kind: "commit",
          title: `Commits that mention “${q}”`,
          word: "Page",
          far: 5,
          icon: GitCommit,
        },
        { screen: "commits", q, id: undefined, file: undefined },
      ),
    );
  return found;
}

/** What the one Search finds in the Report on screen: its pages, files, folders, people, pull requests, issues, commits, releases, branches and packages. */
export function useReportSearch({
  data,
  git,
  route,
  go,
  window,
  owner,
  name,
  screens,
  icons,
  logins,
  viewer,
}: {
  data: DataSource;
  git: GitSource | null;
  route: Route;
  go: (change: Partial<Route>) => void;
  window: string;
  owner: string;
  name: string;
  screens: readonly Screen[];
  icons: Record<Screen, Icon>;
  logins: ReadonlyMap<number, string>;
  viewer: string | null | undefined;
}): SearchSource {
  const client = useQueryClient();
  const now = useRef({ route, go });
  useLayoutEffect(() => {
    now.current = { route, go };
  });
  const me = useMemo(() => {
    const login = viewer?.toLowerCase();
    return login ? [...logins].find(([, l]) => l.toLowerCase() === login)?.[0] : undefined;
  }, [logins, viewer]);
  const cache = useRef<Promise<Indexed[]> | null>(null);
  useEffect(() => {
    cache.current = null;
  }, [data, git, window, me]);
  return useMemo(() => {
    const ask: Ask = {
      data,
      git,
      client,
      window,
      me,
      repo: { owner, name },
      screens,
      icons,
      open: (target) => now.current.go(routeTo(now.current.route, target)),
    };
    const kinds: SearchKindId[] = [
      "file",
      ...(git ? (["pull"] as const) : []),
      "person",
      ...(git ? (["branch"] as const) : []),
      "release",
      "commit",
      "package",
      ...(git?.issues ? (["issue"] as const) : []),
      "page",
    ];
    return {
      key: `${data.id}|${window}`,
      repo: ask.repo,
      kinds,
      pages: screens
        .filter((s) => git || !GIT_SCREENS.includes(s))
        .map((s) => ({
          id: `page:${owner}/${name}:${s}`,
          kind: "page" as const,
          title: TITLES[s],
          detail: name,
          word: "Page",
          icon: icons[s],
          near: true,
          href: reportHref(`${owner}/${name}`, { screen: s }),
          run: () => ask.open({ screen: s, id: undefined, file: undefined }),
        })),
      find: async (q, kind) => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) return [];
        cache.current ??= index(ask);
        const [named, others] = await Promise.all([
          cache.current.catch(() => {
            cache.current = null;
            return [] as Indexed[];
          }),
          asked(ask, q, kind),
        ]);
        return [
          ...named.filter(
            (h) => (!kind || h.kind === kind) && words.every((w) => h.words.includes(w)),
          ),
          ...others,
        ];
      },
    };
  }, [data, git, client, window, me, owner, name, screens, icons]);
}
