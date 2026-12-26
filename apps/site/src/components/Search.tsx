import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Building07,
  FileCheck02,
  Globe01,
  Grid01,
  HomeLine,
  Image01,
  Link01,
  Pin01,
  Scales01,
  SearchMd,
  Settings01,
  SwitchHorizontal01,
  User01,
} from "@untitledui/icons";
import { parseTarget } from "@commitscape/data";
import { grouped as count } from "@commitscape/ui";
import { Avatar, RepositoryTile, useNotify, type Icon } from "@commitscape/ui/ds";
import {
  asked,
  grouped,
  named,
  nearAndFar,
  SearchDialog,
  type SearchGroup,
  type SearchHit,
  type SearchKindId,
  type SearchSource,
} from "@commitscape/ui/search";
import { search } from "#/functions/search";
import { usePin } from "#/lib/pins";
import {
  myOrgsQuery,
  myRepositoriesQuery,
  needsQuery,
  searchContentsQuery,
  searchNamesQuery,
} from "#/lib/queries";
import { recent, recentPages, rememberPage } from "#/lib/recent";
import { isSearchKind, serverHit, visitHit, waitsWords, type Known } from "#/lib/search-hits";

const WAIT = 120;

function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), WAIT);
    return () => clearTimeout(timer);
  }, [value]);
  return value === "" ? "" : settled;
}

const holds = (title: string, q: string) =>
  q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => title.toLowerCase().includes(word));

const page = (title: string, href: string, icon: Icon, detail?: string): SearchHit => ({
  id: `page:${href}`,
  kind: "page",
  title,
  detail,
  word: "Page",
  icon,
  href,
});

const weekly = (days: readonly number[]) =>
  Array.from({ length: 52 }, (_, week) =>
    days.slice(-364 + week * 7, -364 + week * 7 + 7 || undefined).reduce((a, b) => a + b, 0),
  );

export type SearchProps = { onClose: () => void; source: SearchSource | null };

/** The one Search of the Site, on every page: what was opened last before the first letter, then an answer to every letter from your repositories, the page on screen and GitHub. */
export function Search({ onClose, source }: SearchProps) {
  const { user } = useRouteContext({ from: "__root__" });
  const router = useRouter();
  const client = useQueryClient();
  const notify = useNotify();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SearchKindId | null>(null);
  const { q, kind: wanted } = asked(query, kind);
  const settled = useSettled(q);
  const signedIn = !!user;
  const me = user?.login ?? null;
  const repo = source ? `${source.repo.owner}/${source.repo.name}` : null;
  const here = repo?.toLowerCase() ?? null;

  const serverKind = isSearchKind(wanted) ? wanted : undefined;
  const server = signedIn && (wanted === null || serverKind !== undefined);
  const ask = { q: settled.slice(0, 120), kind: serverKind };
  const names = useQuery({ ...searchNamesQuery(ask), enabled: server });
  const contents = useQuery({
    ...searchContentsQuery(ask),
    enabled: server && settled !== "",
  });
  const namesHere = useQuery({
    ...searchNamesQuery({ ...ask, repo: repo ?? undefined }),
    enabled: server && !!repo && settled !== "",
  });
  const contentsHere = useQuery({
    ...searchContentsQuery({ ...ask, repo: repo ?? undefined }),
    enabled: server && !!repo && settled !== "",
  });
  const report = useQuery({
    queryKey: ["search-report", source?.key, settled, wanted],
    queryFn: () => source!.find(settled, wanted),
    enabled: !!source && settled !== "",
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const target = parseTarget(q);
  const github = useQuery({
    queryKey: ["search-github", settled.toLowerCase()],
    queryFn: () => search({ data: { q: settled.slice(0, 80) } }),
    enabled:
      signedIn &&
      settled.length >= 3 &&
      (wanted === null || wanted === "repository" || wanted === "person"),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const mine = useQuery({ ...myRepositoriesQuery(), enabled: signedIn }).data;
  const orgs = useQuery({ ...myOrgsQuery(), enabled: signedIn }).data;
  const needs = client.getQueryData(needsQuery().queryKey);
  const pin = usePin();
  const pinned = mine?.repositories.some((r) => r.id === here && r.pinned) ?? false;

  const known: Known = useMemo(() => {
    const days = new Map(mine?.repositories.map((r) => [r.id, r.days]) ?? []);
    return {
      here,
      needs,
      weeks: (id) => {
        const year = days.get(id);
        return year ? weekly(year) : null;
      },
    };
  }, [here, needs, mine]);

  const waiting =
    needs?.items.length ?? mine?.repositories.reduce((sum, r) => sum + r.waiting, 0) ?? 0;

  const pages: SearchHit[] = [
    ...(signedIn && me
      ? [
          page("Home", "/dashboard", HomeLine, waitsWords(waiting)),
          page(
            "Repositories",
            "/repositories",
            Grid01,
            mine ? count(mine.repositories.length) : undefined,
          ),
          page("Proof of work", `/u/${me}/work`, FileCheck02),
          page("Profile", `/u/${me}`, User01),
          page("Cards", `/u/${me}/cards`, Image01),
          page("Settings", "/me", Settings01),
        ]
      : []),
    page("Versus", "/vs", Scales01),
    page("Compare repositories", "/compare", SwitchHorizontal01),
    ...(orgs && "orgs" in orgs
      ? orgs.orgs.map((o) => page(o.login, `/org/${o.login}`, Building07, "Organisation"))
      : []),
  ];

  const commands: SearchHit[] = [
    ...(source && repo
      ? [
          {
            id: "do:compare",
            kind: "action" as const,
            title: `Compare ${source.repo.name} with another repository`,
            word: "Do",
            icon: SwitchHorizontal01,
            href: `/compare?repos=${encodeURIComponent(repo)}`,
          },
        ]
      : []),
    ...(source && mine
      ? [
          {
            id: "do:pin",
            kind: "action" as const,
            title: `${pinned ? "Unpin" : "Pin"} ${source.repo.name}`,
            word: "Do",
            icon: Pin01,
            run: () =>
              pin.mutate({ owner: source.repo.owner, name: source.repo.name, pinned: !pinned }),
          },
        ]
      : []),
    {
      id: "do:copy",
      kind: "action",
      title: "Copy a link to this page",
      word: "Do",
      icon: Link01,
      run: () =>
        void navigator.clipboard
          .writeText(window.location.href)
          .then(() => notify({ text: "Link copied" }))
          .catch(() =>
            notify({ text: "Could not copy here. Copy the address bar.", kind: "failed" }),
          ),
    },
  ];

  const ofTheseWords = (answer: { isPlaceholderData: boolean }) =>
    settled === q && !answer.isPlaceholderData;
  const still = (answer: { isPlaceholderData: boolean }, hits: SearchHit[]) =>
    ofTheseWords(answer)
      ? hits
      : hits.filter((h) => holds(`${h.title} ${h.detail ?? ""} ${h.repo ?? ""}`, q));

  const answered: SearchHit[] =
    settled === ""
      ? []
      : [
          ...still(report, report.data ?? []),
          ...[namesHere, contentsHere, names, contents].flatMap((answer) =>
            still(
              answer,
              answer.data?.groups.flatMap((g) => g.rows.map((row) => serverHit(row, known))) ?? [],
            ),
          ),
        ];
  const yours = (mine?.repositories ?? [])
    .map((r): SearchHit => ({
      id: `repo:${r.id}`,
      kind: "repository",
      title: `${r.owner}/${r.name}`,
      word: "Repository",
      near: r.id === here,
      lead: <RepositoryTile weeks={known.weeks(r.id)} size={24} />,
      href: `/gh/${r.owner}/${r.name}`,
    }))
    .filter((hit) => named(hit, q) < 9);
  const found: SearchHit[] =
    q === ""
      ? []
      : [
          ...answered,
          ...yours,
          ...[...(source?.pages ?? []), ...pages, ...commands].filter((hit) => holds(hit.title, q)),
        ];

  const local = found.filter((hit) => hit.kind !== "page" && hit.kind !== "action");
  const outside: SearchHit[] = [];
  if (signedIn && q !== "") {
    const marked = query.trim().startsWith("@");
    const few = local.length < 3;
    if (target?.kind === "repository") {
      const full = `${target.owner}/${target.name}`;
      const listed = github.data?.repositories.find(
        (r) => `${r.owner}/${r.name}`.toLowerCase() === full.toLowerCase(),
      );
      const ready = mine?.repositories.some(
        (r) => r.id === full.toLowerCase() && r.state === "ready",
      );
      outside.push({
        id: `repo:${full.toLowerCase()}`,
        kind: "github",
        title: full,
        detail: listed ? `public, ${count(listed.stars)} stars` : undefined,
        word: ready ? "Open" : "Read it",
        enter: ready ? "open" : "read it",
        icon: Globe01,
        href: `/gh/${full}`,
      });
    }
    if (target?.kind === "person" && (marked || few)) {
      outside.push({
        id: `person:${target.login.toLowerCase()}`,
        kind: "github",
        title: `@${target.login}`,
        word: "Profile",
        lead: <Avatar name={target.login} login={target.login} size={24} />,
        href: `/u/${target.login}`,
      });
      if (me && me.toLowerCase() !== target.login.toLowerCase())
        outside.push({
          id: `versus:${target.login.toLowerCase()}`,
          kind: "github",
          title: `You versus @${target.login}`,
          word: "Do",
          icon: Scales01,
          href: `/vs/${me}/${target.login}`,
        });
    }
    if (marked || few || target?.kind === "repository" || wanted === "repository") {
      const fresh = ofTheseWords(github);
      const people = github.data?.people.filter((p) => fresh || holds(p.login, q)) ?? [];
      const repositories =
        github.data?.repositories.filter((r) => fresh || holds(`${r.owner}/${r.name}`, q)) ?? [];
      for (const p of people.slice(0, 3))
        outside.push({
          id: `person:${p.login.toLowerCase()}`,
          kind: "github",
          title: p.login,
          detail: p.organization ? "Organisation" : undefined,
          word: p.organization ? "Organisation" : "Person",
          lead: <Avatar name={p.login} login={p.login} size={24} />,
          href: p.organization ? `/org/${p.login}` : `/u/${p.login}`,
        });
      for (const r of repositories.slice(0, 3))
        outside.push({
          id: `repo:${r.owner}/${r.name}`.toLowerCase(),
          kind: "github",
          title: `${r.owner}/${r.name}`,
          detail: `${count(r.stars)} stars${r.language ? `, ${r.language}` : ""}`,
          word: "Repository",
          icon: Globe01,
          href: `/gh/${r.owner}/${r.name}`,
        });
    }
  }

  const busy =
    q !== settled ||
    (q !== "" &&
      [report, names, contents, namesHere, contentsHere, github].some((a) => a.isFetching));

  const lately = (): SearchHit[] => {
    const opened = (names.data?.groups ?? [])
      .flatMap((g) => g.rows)
      .filter((row) => row.kind === "repository" && row.repo.toLowerCase() !== here)
      .slice(0, 2)
      .map((row) => serverHit(row, known));
    const person = recent()
      .filter((v) => v.kind === "person")
      .slice(0, 1)
      .map((v): SearchHit => ({
        id: `person:${v.id.toLowerCase()}`,
        kind: "person",
        title: v.id,
        detail: `@${v.id}`,
        word: "Person",
        lead: <Avatar name={v.id} login={v.id} size={24} />,
        href: `/u/${v.id}`,
      }));
    const repositories =
      opened.length > 0
        ? opened
        : recent()
            .filter((v) => v.kind === "repo")
            .slice(0, 2)
            .map((v): SearchHit => ({
              id: `repo:${v.id.toLowerCase()}`,
              kind: "repository",
              title: v.id,
              word: "Repository",
              lead: <RepositoryTile weeks={known.weeks(v.id.toLowerCase())} size={24} />,
              href: `/gh/${v.id}`,
            }));
    return [...recentPages().slice(0, 2).map(visitHit), ...repositories, ...person].slice(0, 4);
  };

  const first: SearchGroup[] = wanted
    ? [
        {
          id: "kind",
          label: "Lately",
          hits: (wanted === "page" ? [...(source?.pages ?? []), ...pages] : lately()).filter(
            (hit) => hit.kind === wanted,
          ),
        },
      ]
    : [
        { id: "lately", label: "Lately", hits: lately() },
        { id: "here", label: "On this page", hits: commands },
        {
          id: "go",
          label: "Go to",
          hits: signedIn ? pages.slice(0, 3) : [...(source?.pages ?? [])],
        },
      ];

  const lifted = wanted ? [] : outside.filter((hit) => named(hit, q) < 9);
  const nearby = q === "" ? [] : grouped([...found, ...lifted], q, wanted);
  const beyond = grouped(
    outside.filter((hit) => !lifted.includes(hit)),
    q,
    "github",
  ).map((g) => ({
    ...g,
    hits: g.hits.filter((hit) => !found.some((f) => f.id === hit.id)),
  }));
  const none = q !== "" && !busy && local.length === 0 && target?.kind !== "repository";
  const late = [names, contents, namesHere, contentsHere].some((a) => a.data?.late.length);
  const close = names.data?.close ?? namesHere.data?.close ?? null;
  const ways: SearchHit[] = none
    ? [
        ...(close
          ? [
              {
                id: `close:${close}`,
                kind: "action" as const,
                title: `Search for “${close}” instead`,
                word: "Do",
                icon: SearchMd,
                copy: close,
              },
            ]
          : []),
        ...(repo
          ? [
              {
                id: "do:inside",
                kind: "action" as const,
                title: `Search inside the files of ${source!.repo.name} on GitHub`,
                word: "Opens GitHub",
                enter: "search GitHub",
                icon: ArrowUpRight,
                href: `https://github.com/${repo}/search?q=${encodeURIComponent(settled)}&type=code`,
                external: true,
              },
            ]
          : []),
      ]
    : [];
  const groups: SearchGroup[] = (
    q === ""
      ? first
      : [...nearby, ...(ways.length > 0 ? [{ id: "ways", label: "", hits: ways }] : []), ...beyond]
  ).filter((g) => g.hits.length > 0);

  const where = source
    ? signedIn
      ? `${source.repo.name} or your other repositories`
      : source.repo.name
    : "your repositories";

  const kinds: SearchKindId[] = signedIn
    ? [
        "file",
        "pull",
        "person",
        "branch",
        "release",
        "commit",
        ...(source ? (["package"] as const) : []),
        "repository",
        ...(source?.kinds.includes("issue") ? (["issue"] as const) : []),
        "page",
      ]
    : [...(source?.kinds ?? [])];

  const pick = (hit: SearchHit, newTab: boolean) => {
    if (hit.id.startsWith("close:")) {
      setQuery(hit.copy ?? "");
      return;
    }
    const inside = hit.repo ?? (hit.near ? repo : null);
    if (hit.href && inside && isSearchKind(hit.kind) && hit.kind !== "repository")
      rememberPage({ kind: hit.kind, href: hit.href, title: hit.title, repo: inside });
    if (newTab && hit.href) {
      window.open(hit.href, "_blank", "noopener,noreferrer");
      return;
    }
    onClose();
    if (hit.run) hit.run();
    else if (hit.href && hit.external) window.open(hit.href, "_blank", "noopener,noreferrer");
    else if (hit.href) router.history.push(hit.href);
  };

  return (
    <SearchDialog
      open
      onOpenChange={(next) => !next && onClose()}
      query={query}
      onQuery={setQuery}
      typed={q}
      kind={kind}
      onKind={setKind}
      kinds={kinds}
      groups={groups}
      phoneGroups={source && q !== "" ? nearAndFar(groups, source.repo.name) : undefined}
      busy={busy}
      nothing={
        none && late
          ? {
              title: `“${settled}” took too long to look for`,
              text: `The search stopped before it had gone through ${where}, so it may still be there. Type more of the name.`,
            }
          : none
            ? {
                title: `Nothing in ${where} is called “${settled}”`,
                text: "Names of files, people, pull requests, commits, releases, branches and packages were searched, not the text inside files.",
              }
            : null
      }
      preview={q !== "" && groups.some((g) => g.hits.some((h) => h.preview))}
      note={
        late && q !== "" ? (
          "Not everything was searched: it took too long"
        ) : repo && q !== "" ? (
          <a
            href={`https://github.com/${repo}/search?q=${encodeURIComponent(settled)}&type=code`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-tertiary no-underline hover:underline"
          >
            Names only. GitHub searches inside files
          </a>
        ) : undefined
      }
      onPick={pick}
    />
  );
}
