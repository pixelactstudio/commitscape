import {
  GitBranch01,
  GitCommit,
  GitMerge,
  GitPullRequest,
  FileCode01,
  Folder,
  Package,
  Tag01,
} from "@untitledui/icons";
import { SEARCH_KINDS, type Needs, type SearchKind, type SearchRow } from "@commitscape/data";
import { date, grouped, to } from "@commitscape/ui";
import { Avatar, RepositoryTile } from "@commitscape/ui/ds";
import { reportHref, type SearchHit, type SearchKindId } from "@commitscape/ui/search";
import type { PageVisit } from "#/lib/recent";

export const isSearchKind = (kind: SearchKindId | null): kind is SearchKind =>
  (SEARCH_KINDS as readonly (string | null)[]).includes(kind);

const said = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(", ") || undefined;

const plural = (n: number, one: string) => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;

export type Known = {
  /** The repository on screen, lower case. */
  here: string | null;
  needs: Needs | undefined;
  weeks: (id: string) => readonly number[] | null;
};

export const waitingIn = (needs: Needs | undefined, id: string) =>
  needs?.items.filter((item) => item.repo.toLowerCase() === id).length ?? 0;

export function waitsWords(n: number): string | undefined {
  return n === 0 ? undefined : `${grouped(n)} ${n === 1 ? "waits" : "wait"} for you`;
}

/** One row the Site's search gave, as an answer of the one Search. */
export function serverHit(row: SearchRow, { here, needs, weeks }: Known): SearchHit {
  const id = row.repo.toLowerCase();
  const near = id === here;
  const where = near ? null : `in ${row.repo}`;
  const base = { near, repo: row.repo };
  switch (row.kind) {
    case "repository":
      return {
        ...base,
        id: `repo:${id}`,
        kind: "repository",
        title: row.repo,
        detail: waitsWords(waitingIn(needs, id)) ?? row.description ?? undefined,
        word: "Repository",
        lead: <RepositoryTile weeks={weeks(id)} size={24} />,
        href: `/gh/${row.repo}`,
      };
    case "pull": {
      const mine = needs?.items.find(
        (item) =>
          item.repo.toLowerCase() === id && "number" in item && item.number === row.number,
      );
      const state = row.state === "merged" ? "Merged" : row.state === "closed" ? "Closed" : "Open";
      return {
        ...base,
        id: `pull:${id}#${row.number}`,
        kind: "pull",
        title: row.title,
        detail: said(`#${row.number}`, row.author && `by ${row.author}`, where),
        word:
          row.state !== "open"
            ? state
            : mine?.kind === "review"
              ? "Waits for you"
              : mine?.kind === "approved"
                ? "Ready"
                : state,
        group: state,
        icon: row.state === "merged" ? GitMerge : GitPullRequest,
        href: reportHref(row.repo, to.pull(row.number)),
      };
    }
    case "person":
      return {
        ...base,
        id: `person:${(row.login ?? row.name).toLowerCase()}`,
        kind: "person",
        title: row.name,
        detail: said(row.login && `@${row.login}`, plural(row.commits, "commit")),
        word: "Person",
        lead: <Avatar name={row.name} login={row.login} size={24} />,
        href: row.login ? `/u/${row.login}` : reportHref(row.repo, to.person(row.personId)),
      };
    case "branch":
      return {
        ...base,
        id: `branch:${id}:${row.name}`,
        kind: "branch",
        title: row.name,
        detail: said(`by ${row.author}`, date(row.at), where),
        word: "Branch",
        icon: GitBranch01,
        href: reportHref(row.repo, { screen: "branches", branch: row.name }),
      };
    case "release":
      return {
        ...base,
        id: `release:${id}:${row.tag}`,
        kind: "release",
        title: row.tag,
        detail: said(
          row.name !== row.tag && row.name,
          row.at !== null && date(row.at),
          where,
        ),
        word: "Release",
        icon: Tag01,
        href: reportHref(row.repo, to.release(row.tag)),
      };
    case "file": {
      const path = row.path.replace(/\/$/, "");
      const cut = path.lastIndexOf("/");
      return {
        ...base,
        id: `file:${id}:${path}`,
        kind: "file",
        title: path.slice(cut + 1),
        detail: said(path.slice(0, Math.max(0, cut)), where),
        word: row.folder ? "Folder" : "File",
        icon: row.folder ? Folder : FileCode01,
        copy: path,
        href: reportHref(row.repo, row.folder ? to.folder(path) : to.file(path)),
      };
    }
    case "commit":
      return {
        ...base,
        id: `commit:${row.sha}`,
        kind: "commit",
        title: row.subject,
        detail: said(row.sha.slice(0, 7), row.author, date(row.at), where),
        word: "Commit",
        icon: GitCommit,
        href: reportHref(row.repo, to.commit(row.sha)),
      };
    case "package":
      return {
        ...base,
        id: `package:${row.name.toLowerCase()}`,
        kind: "package",
        title: row.name,
        detail: said([row.ecosystem, row.version].filter(Boolean).join(" "), where),
        word: "Package",
        icon: Package,
        href: reportHref(row.repo, to.dep(row.ecosystem, row.name)),
      };
  }
}

const ICONS = {
  pull: GitPullRequest,
  branch: GitBranch01,
  release: Tag01,
  commit: GitCommit,
  package: Package,
  file: FileCode01,
  person: undefined,
  repository: undefined,
} as const;

const WORDS: Record<SearchKind, string> = {
  repository: "Repository",
  pull: "Pull request",
  person: "Person",
  branch: "Branch",
  release: "Release",
  file: "File",
  commit: "Commit",
  package: "Package",
};

/** A page inside a repository this browser opened lately, as an answer. */
export function visitHit(visit: PageVisit): SearchHit {
  return {
    id: `lately:${visit.href}`,
    kind: visit.kind,
    title: visit.title,
    detail: `in ${visit.repo}`,
    word: WORDS[visit.kind],
    icon: ICONS[visit.kind],
    href: visit.href,
    repo: visit.repo,
  };
}
