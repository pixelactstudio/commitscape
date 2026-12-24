import { useContext, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import {
  TOP_MAX,
  type FileTable,
  type FolderFacts,
  type Folders,
  type Risk,
  type Yours,
} from "@commitscape/data";
import { dataQuery, sectionOf, useLazyData, useSection, useSource } from "../data";
import type { GitSource } from "../git/source";
import { LoginsContext, useIsReader, useReader } from "../reader";
import { useTo } from "../entityLink";
import { useReportClock } from "../ds/now";
import { codeLink, codePath, isFolderPath } from "../code/address";
import { treeQuery } from "../code/data";
import type { ScreenProps } from "../screens/props";
import { person } from "../to";
import { count, num } from "../drawings/format";
import { FilesView, RowsLoading, type FilesViewProps } from "./FilesView";
import {
  filesSize,
  filesTitle,
  foldersAbove,
  foundFiles,
  narrowed,
  stripOf,
  treeRows,
  type Found,
  type Opened,
} from "./model";
import { columnWords, languageName, spanWords, windowStart } from "./words";

const EVERY_FILE = 1000;
const HOTSPOTS_PAGE = 200;
const ROLES = [
  { value: "code", label: "Code" },
  { value: "test", label: "Test" },
  { value: "docs", label: "Docs" },
  { value: "ci", label: "CI" },
  { value: "dependencies", label: "Dependencies" },
];

const folderCode = (path: string) => (path === "" ? "/" : path);

/** A failed or unreadable part of the list, said where the list stands. */
function Instead({ words, retry }: { words: string; retry?: () => void }) {
  return (
    <div role="row" className="flex min-h-24 items-center gap-4 px-6">
      <span role="gridcell" className="flex items-center gap-4">
        <span className="type-body-14 text-secondary">{words}</span>
        {retry && (
          <button
            type="button"
            onClick={retry}
            className="min-h-8 cursor-pointer type-body-14 text-primary hov:underline"
          >
            Try again
          </button>
        )}
      </span>
    </div>
  );
}

/** The Files page: the strip, the tree of folders, what a search or a filter finds, and the Hotspots. */
export function Files({ git, meta, route, go, params }: ScreenProps & { git: GitSource }) {
  const source = useSource();
  const logins = useContext(LoginsContext);
  const isYou = useIsReader();
  const { id: reader } = useReader();
  const to = useTo();
  const { now } = useReportClock();
  const path = codePath(route);
  const told = useSection<Folders>("/api/folders", params);
  const folders = told.data;

  const [open, setOpen] = useState<ReadonlySet<string>>(() => openedBy(path));
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (path) setOpen((now) => new Set([...now, ...openedBy(path)]));
  }, [path]);

  const tree = useQuery(treeQuery(git));
  const mode = route.view === "hotspots" ? "hotspots" : "folders";
  const narrow = {
    q: route.find ?? "",
    who: route.who ?? null,
    lang: route.lang ?? null,
    role: route.roles ?? null,
  };
  const searching = narrowed(narrow) || told.missing;
  const table = useLazyData<FileTable>(searching ? "/api/files" : null, {
    window: params.window,
    from: params.from,
    to: params.to,
    list: "files",
    sort: "-churn",
    top: EVERY_FILE,
    roles: narrow.role ?? "all",
  });
  const [hotShown, setHotShown] = useState(HOTSPOTS_PAGE);
  const risk = useLazyData<Risk>(mode === "hotspots" && !searching ? "/api/risk" : null, {
    window: params.window,
    from: params.from,
    to: params.to,
    list: "hotspots",
    top: hotShown,
  });
  const yours = useLazyData<Yours>(reader === null ? null : "/api/yours", {
    ...params,
    ...(reader === null ? {} : { id: reader }),
  });
  const folderParams = (folder: string) => ({
    ...params,
    path: folder,
    ...(reader === null ? {} : { id: reader }),
  });
  const list = [...open];
  const asked = useQueries({
    queries: list.map((folder) =>
      dataQuery<FolderFacts>(source, "/api/folder", folderParams(folder)),
    ),
  });
  const top = useQuery({
    ...dataQuery<FolderFacts>(source, "/api/folder", folderParams("")),
    enabled: !!folders && mode === "folders" && !searching,
    placeholderData: keepPreviousData,
  });
  const opened = new Map<string, Opened>(
    list.map((folder, i) => [folder, openedAs(asked[i]?.data)]),
  );

  const rows =
    folders && !top.isLoading
      ? treeRows({
          told: folders,
          open,
          opened,
          all,
          yours: yours.data,
          root: top.data ? openedAs(top.data) : null,
          head: tree.data,
        })
      : null;

  const address = (change: Parameters<typeof go>[0]) => go(change, true);
  const toggle = (folder: string, on: boolean) => {
    setOpen((now) => {
      const next = new Set(now);
      if (on) for (const p of [...foldersAbove(folder), folder]) next.add(p);
      else for (const p of now) if (p.startsWith(folder)) next.delete(p);
      return next;
    });
    const above = foldersAbove(folder).at(-1) ?? "";
    address({ code: folderCode(on ? folder : above), line: undefined });
  };

  const owners = useMemo(() => {
    const seen = new Map<number, string>();
    for (const f of folders?.folders ?? [])
      if (f.main) seen.set(f.main.person.id, f.main.person.name);
    for (const f of table.data?.files ?? [])
      if (f.owner) seen.set(f.owner.person.id, f.owner.person.name);
    return [...seen].map(([id, name]) => ({ value: String(id), label: name }));
  }, [folders, table.data]);
  const languages = useMemo(() => {
    const used = new Set(tree.data?.lang.map((i) => tree.data?.langs[i] ?? "") ?? []);
    return [...used]
      .filter(Boolean)
      .map((value) => ({ value, label: languageName(value) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [tree.data]);

  const span =
    route.from !== undefined || route.to !== undefined ? "range" : (params.window as string);
  const periods = folders?.periods.step === "month" ? "month" : "week";

  let found: FilesViewProps["found"] = null;
  let instead: FilesViewProps["instead"] = null;
  let per: FilesViewProps["per"] = periods;
  let busy = false;
  const waiting = (): void => {
    if (rows) busy = true;
    else instead = <RowsLoading rows={8} />;
  };
  if (searching) {
    if (tree.isError)
      instead = (
        <Instead words="The list of files could not be read." retry={() => void tree.refetch()} />
      );
    else if (!tree.data || (!table.data && !table.error)) waiting();
    else {
      const match = foundFiles(tree.data, table.data?.files ?? [], narrow);
      found = {
        rows: match.rows.map((r) => ({ ...r, counts: null })),
        total: match.total,
        words: foundWords(match.total, match.rows.length, table.data?.lists.files?.total ?? 0),
      };
    }
  } else if (mode === "hotspots") {
    per = risk.data?.periods.step === "month" ? "month" : "week";
    if (risk.error) instead = <Instead words="The Hotspots could not be read." />;
    else if (!risk.data) waiting();
    else {
      const hot = risk.data.hotspots.map((h): Found & { counts: number[] } => ({
        path: h.path,
        lines: h.lines,
        commits: h.churn,
        last: h.last_touched,
        owner: h.owner,
        hot: false,
        counts: h.churn_by,
      }));
      const total = risk.data.lists.hotspots?.total ?? hot.length;
      const which =
        hot.length < total
          ? `The first ${num(hot.length)} of ${count(total, "Hotspot")}`
          : count(total, "Hotspot");
      busy = risk.stale;
      found = {
        rows: hot,
        total,
        words: total
          ? `${which}, long code files that keep changing ${spanWords(span)}.`
          : `No file is a Hotspot ${spanWords(span)}.`,
        more:
          hot.length < total && hotShown < TOP_MAX
            ? () => setHotShown((n) => Math.min(n + HOTSPOTS_PAGE, TOP_MAX))
            : null,
      };
    }
  } else if (told.error) instead = <Instead words="The folders could not be read." />;
  else if (told.gathering || !rows) instead = <RowsLoading />;

  return (
    <FilesView
      title={
        folders ? filesTitle(folders) : tree.data ? count(tree.data.paths.length, "file") : "Files"
      }
      note={
        folders
          ? filesSize(folders)
          : told.missing
            ? "This Report was written before commitscape counted folders."
            : ""
      }
      strip={folders ? stripOf(folders) : null}
      place={folders?.place ?? ""}
      selected={path || null}
      mode={mode}
      onMode={(m) => address({ view: m === "folders" ? undefined : m, find: undefined })}
      hotspots={folders?.hotspots ?? null}
      q={narrow.q}
      onFind={(q) => address({ find: q || undefined })}
      filters={{
        who: {
          name: "Main owner",
          value: narrow.who === null ? null : String(narrow.who),
          options: owners.length ? owners : [],
        },
        lang: { name: "Language", value: narrow.lang, options: languages },
        role: { name: "Role", value: narrow.role, options: ROLES },
      }}
      onFilter={(name, value) =>
        address(
          name === "who"
            ? { who: value === null ? undefined : Number(value) }
            : name === "lang"
              ? { lang: value ?? undefined }
              : { roles: value ?? undefined },
        )
      }
      rows={rows}
      found={found}
      instead={instead}
      columns={columnWords(span)}
      per={per}
      now={now}
      since={windowStart(
        span,
        meta.anchor,
        route.from === undefined ? undefined : route.from * 86_400,
      )}
      busy={busy}
      isYou={(p) => isYou({ id: p.id, login: p.login ?? logins.get(p.id) ?? null })}
      onOpenFolder={toggle}
      onMore={(folder) => setAll((now) => new Set([...now, folder]))}
      onRetry={(folder) => {
        if (folder === "") void top.refetch();
        else void asked[list.indexOf(folder)]?.refetch();
      }}
      onFile={(file) => go({ ...codeLink(route, file), find: undefined, view: undefined })}
      folderHref={(folder) => git.href(codeLink(route, folder))}
      fileHref={(file) => git.href({ ...codeLink(route, file), find: undefined, view: undefined })}
      personHref={(id) => to.href(person(id))}
    />
  );
}

const openedBy = (path: string): Set<string> =>
  new Set(path && isFolderPath(path) ? [...foldersAbove(path), path] : []);

const openedAs = (answer: Parameters<typeof sectionOf<FolderFacts>>[0]): Opened => {
  const s = sectionOf<FolderFacts>(answer);
  if (s.data) return { state: "ready", facts: s.data };
  if (s.missing) return { state: "missing" };
  if (s.error) return { state: "failed", error: s.error };
  return { state: "loading" };
};

const foundWords = (total: number, shown: number, inTable: number) => {
  if (total === 0) return "No file matches. Take a filter off, or type less of the name.";
  const head =
    shown < total
      ? `The first ${count(shown, "file")} of ${count(total, "match", "matches")}.`
      : `${count(total, "file")}.`;
  return inTable > EVERY_FILE
    ? `${head} Commits and owners are known for the ${count(EVERY_FILE, "file")} that change most.`
    : head;
};
