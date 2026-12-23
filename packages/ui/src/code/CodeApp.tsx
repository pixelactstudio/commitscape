import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Crosshair,
  FileCode2,
  FolderTree,
  Folder as FolderIcon,
  GitBranch,
} from "lucide-react";
import { rawPath, type CodeStory, type File as FileData, type Risk } from "@commitscape/data";
import { cx } from "../sheet/atoms";
import { Button, Toggle } from "../sheet/controls";
import { GitHubMark } from "../sheet/icons";
import { Skel } from "../sheet/states";
import { grouped, many } from "../format";
import { gitKey } from "../git/source";
import { ancestorsOf, nodesOf } from "../git/tree";
import { screenRoute } from "../route";
import { crumbsOf, isFolderPath, nameOf } from "./address";
import { useCode } from "./context";
import { FileBody } from "./FileBody";
import { FolderStrip, FolderView } from "./Folder";
import { FileStrip } from "./Strip";
import { Tree } from "./Tree";
import { TERRAIN } from "../words";

const modified = (e: MouseEvent) =>
  e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

function TreeSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2.5"
      role="status"
      aria-busy="true"
      aria-label="Loading the files"
    >
      <Skel h={28} />
      <div className="flex flex-col gap-[13px] pt-1.5">
        {Array.from({ length: 18 }, (_, i) => (
          <div
            key={i}
            className="flex items-center gap-2"
            style={{ paddingInlineStart: 8 + ((i * 7) % 3) * 16 }}
          >
            <Skel w={14} h={14} />
            <Skel w={`${30 + ((i * 29) % 45)}%`} h={11} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Files({
  path,
  hot,
  field,
  onPicked,
  failed,
}: {
  path: string;
  hot: ReadonlyMap<string, number>;
  field: RefObject<HTMLInputElement | null>;
  onPicked: () => void;
  failed: (() => void) | null;
}) {
  const { tree, open: openPath, href, route, link } = useCode();
  const root = useMemo(() => (tree ? nodesOf(tree.paths) : null), [tree]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!root) return;
    const want = [...ancestorsOf(root, path), ...(isFolderPath(path) && path !== "" ? [path] : [])];
    setOpen((now) => (want.every((p) => now.has(p)) ? now : new Set([...now, ...want])));
  }, [root, path]);
  if (failed)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
        <p className="m-0 t-small text-ink-3">The list of files could not be read.</p>
        <Button size="sm" onClick={failed}>
          Try again
        </Button>
      </div>
    );
  if (!tree || !root) return <TreeSkeleton />;
  return (
    <Tree
      tree={tree}
      root={root}
      selected={path}
      open={open}
      setOpen={setOpen}
      hot={hot}
      field={field}
      onPick={(p) => {
        openPath(p);
        if (!isFolderPath(p)) onPicked();
      }}
      href={href}
      lead={
        <Button
          size="sm"
          icon={GitBranch}
          href={link(screenRoute(route, "branches"))}
          className="max-w-[96px] [&_svg]:shrink-0"
        >
          <span className="truncate">{tree.branch}</span>
        </Button>
      }
    />
  );
}

function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={copied ? Check : Copy}
        label={copied ? "Path copied" : "Copy the path"}
        onClick={() =>
          void navigator.clipboard?.writeText(path === "" ? "/" : path).then(() => setCopied(true))
        }
      />
      <span className="sr-only" role="status">
        {copied ? "Path copied" : ""}
      </span>
    </>
  );
}

function Where({ path, folder }: { path: string; folder: boolean }) {
  const { open, href, repo } = useCode();
  const crumbs = crumbsOf(path).slice(0, -1);
  const Icon = folder ? FolderIcon : FileCode2;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <Icon size={16} strokeWidth={1.75} aria-hidden className="flex-none text-ink-3" />
      <h2 className="m-0 min-w-0 truncate t-body-m text-ink" title={path || "/"}>
        {path === "" ? repo.split("/").pop() : nameOf(path)}
      </h2>
      {crumbs.length > 0 && (
        <nav
          aria-label="The folders it is in"
          className="hidden min-w-0 truncate t-small text-ink-3 sm:block"
          dir="rtl"
        >
          <span dir="ltr">
            {crumbs.map((c, i) => (
              <span key={c.path}>
                {i > 0 && " / "}
                <a
                  href={href(c.path)}
                  onClick={(e) => {
                    if (modified(e)) return;
                    e.preventDefault();
                    open(c.path);
                  }}
                  className="text-ink-3 no-underline hover:text-ink hover:underline"
                >
                  {c.name}
                </a>
              </span>
            ))}
          </span>
        </nav>
      )}
    </span>
  );
}

function FileBar({
  path,
  folder,
  story,
  shown,
  blame,
  onBlame,
  blameNote,
  onFiles,
  filesOpen,
}: {
  path: string;
  folder: boolean;
  story: CodeStory | undefined;
  shown: { from: number; to: number; of: number } | null;
  blame: boolean;
  onBlame: (on: boolean) => void;
  blameNote: ReactNode;
  onFiles: () => void;
  filesOpen: boolean;
}) {
  const { git, head, tree, go } = useCode();
  const file = story?.kind === "file" ? story.file : null;
  const text = !!file;
  const inside = useMemo(() => {
    if (!folder || !tree) return null;
    const base = isFolderPath(path) ? path : `${path}/`;
    const dirs = new Set<string>();
    let files = 0;
    for (const p of tree.paths) {
      if (!p.startsWith(base)) continue;
      const cut = p.indexOf("/", base.length);
      if (cut < 0) files++;
      else dirs.add(p.slice(base.length, cut));
    }
    return `${many(dirs.size, "folder", "folders")}, ${many(files, "file", "files")}`;
  }, [folder, tree, path]);
  return (
    <div className="flex min-h-12 flex-none flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-1.5">
      <Button
        variant="ghost"
        size="sm"
        icon={FolderTree}
        label={filesOpen ? "Hide the files" : "Show the files"}
        onClick={onFiles}
        className="lg:hidden"
      />
      <Where path={path} folder={folder} />
      {inside && <span className="hidden t-small text-ink-3 md:inline">{inside}</span>}
      {text && shown && shown.of > 0 && (
        <span className="hidden t-small text-ink-3 tabular-nums md:inline">
          lines {grouped(shown.from)}–{grouped(shown.to)} of {grouped(shown.of)}
        </span>
      )}
      {text && (
        <span className="flex items-center gap-2">
          <Toggle label="Blame" checked={blame} onChange={onBlame} hideLabel={false} />
          {blameNote}
        </span>
      )}
      {text && <span aria-hidden className="h-4 w-px bg-rule" />}
      {folder && path !== "" && (
        <Button
          variant="ghost"
          size="sm"
          icon={Crosshair}
          label={`Focus Commits, Risk and ${TERRAIN} on this folder`}
          onClick={() => go({ folder: path.replace(/\/$/, "") }, true)}
        />
      )}
      <CopyPath path={path} />
      <Button
        variant="ghost"
        size="sm"
        icon={GitHubMark}
        label="Open on GitHub"
        href={`${git.github}/${folder ? "tree" : "blob"}/${head}/${rawPath(path)}`}
        external
      />
    </div>
  );
}

export type CodeAppProps = {
  story: CodeStory | undefined;
  failed: (() => void) | null;
  treeFailed: (() => void) | null;
  path: string;
  folder: boolean;
  line: number | undefined;
  onLine: (n: number | undefined) => void;
  hot: ReadonlyMap<string, number>;
  risk: Risk | undefined;
  file: FileData | null;
  fileFailed: boolean;
  since: number;
  field: RefObject<HTMLInputElement | null>;
  filesOpen: boolean;
  setFilesOpen: (open: boolean) => void;
};

/** The Code screen's three columns: the file tree with its Hotspots, the source with its file bar and Blame, and the strip with what the Report knows of the file. */
export function CodeApp({
  story,
  failed,
  treeFailed,
  path,
  folder,
  line,
  onLine,
  hot,
  risk,
  file,
  fileFailed,
  since,
  field,
  filesOpen,
  setFilesOpen,
}: CodeAppProps) {
  const { git } = useCode();
  const [seen, setSeen] = useState<{ path: string; from: number; to: number; of: number } | null>(
    null,
  );
  const onShown = useCallback(
    (from: number, to: number, of: number) =>
      setSeen((now) =>
        now && now.path === path && now.from === from && now.to === to && now.of === of
          ? now
          : { path, from, to, of },
      ),
    [path],
  );
  const shown = seen && seen.path === path ? seen : null;
  const [blameOn, setBlameOn] = useState(false);
  const blameAsked = blameOn && !folder && story?.kind === "file";
  const blame = useQuery({
    queryKey: gitKey(git, "blame", path),
    queryFn: () => git.blame(path),
    enabled: blameAsked,
    staleTime: Infinity,
    retry: 1,
  });
  const blameNote = !blameAsked ? null : blame.isError ? (
    <span
      className="t-small text-presence-gone-ink"
      title={blame.error instanceof Error ? blame.error.message : undefined}
    >
      could not be read
    </span>
  ) : blame.isPending ? (
    <span className="t-small text-ink-3">reading…</span>
  ) : null;
  const blamed =
    blameAsked && blame.data && story
      ? { ranges: blame.data.ranges, now: story.anchor, since, solo: story.people <= 2 }
      : null;
  const fileHere = file && file.path === path ? file : null;
  const rank = hot.get(path);
  return (
    <div className="flex w-full flex-col lg:h-[calc(100dvh-53px)] lg:flex-row">
      <aside
        aria-label="Files"
        className={cx(
          "flex-col gap-2.5 border-b border-rule bg-panel px-2.5 py-3 lg:flex lg:w-[264px] lg:flex-none lg:border-b-0",
          filesOpen ? "flex h-[55dvh]" : "hidden",
        )}
      >
        <Files
          path={path}
          hot={hot}
          field={field}
          onPicked={() => setFilesOpen(false)}
          failed={treeFailed}
        />
      </aside>
      <div aria-hidden className="hidden w-px flex-none bg-rule lg:block" />
      <div className="flex h-[72dvh] min-w-0 flex-1 flex-col lg:h-auto">
        <FileBar
          path={path}
          folder={folder}
          story={story}
          shown={shown}
          blame={blameOn}
          onBlame={setBlameOn}
          blameNote={blameNote}
          onFiles={() => setFilesOpen(!filesOpen)}
          filesOpen={filesOpen}
        />
        <div aria-hidden className="h-px w-full flex-none bg-rule" />
        <div className="flex min-h-0 flex-1 flex-col" role="region" aria-label="Code">
          {failed ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
              role="alert"
            >
              <span className="t-body-m text-ink">This could not be read</span>
              <span className="t-small text-ink-3">
                The Site did not answer. Check the connection, then try again.
              </span>
              <Button size="sm" onClick={failed}>
                Try again
              </Button>
            </div>
          ) : folder ? (
            <FolderView path={path} hot={hot} risk={risk} now={story?.anchor ?? 0} />
          ) : (
            <FileBody
              story={story}
              path={path}
              line={line}
              onLine={onLine}
              blame={blamed}
              onShown={onShown}
            />
          )}
        </div>
      </div>
      <div aria-hidden className="hidden w-px flex-none bg-rule lg:block" />
      {story?.kind !== "missing" && (
        <aside
          aria-label={folder ? "About this folder" : "About this file"}
          className="flex flex-col gap-[18px] border-t border-rule px-4 py-4 sm:px-[18px] lg:w-[256px] lg:flex-none lg:overflow-y-auto lg:border-t-0"
        >
          {folder ? (
            <FolderStrip path={path} story={story} hot={hot} risk={risk} />
          ) : (
            <FileStrip
              file={fileHere}
              story={story}
              rank={rank}
              failed={fileFailed}
              since={since}
            />
          )}
        </aside>
      )}
    </div>
  );
}
