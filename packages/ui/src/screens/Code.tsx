import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileCode2 } from "lucide-react";
import type { File as FileData, Meta, Risk } from "@commitscape/data";
import { useLazyData } from "../data";
import { useShortcuts } from "../keys";
import { useGitOptional, type GitSource } from "../git/source";
import { SectionState, Skel } from "../sheet/states";
import { codeLink, codePath, isFolderPath, openingFile } from "../code/address";
import { CodeApp } from "../code/CodeApp";
import { CodeContext, type CodeCtx } from "../code/context";
import { storyQuery, treeQuery } from "../code/data";
import { riskAsked, windowOf, type Go, type Route } from "../route";
import type { ScreenProps } from "./props";

const SPAN_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The start of the Window on view, in seconds: what Blame and the size chart draw in purple. */
function sinceOf(route: Route, meta: Meta): number {
  if (route.from !== undefined) return route.from * 86_400;
  const days = SPAN_DAYS[windowOf({ screen: "overview", window: route.window }, meta)];
  return days === undefined ? Number.NEGATIVE_INFINITY : meta.anchor - days * 86_400;
}

/** The Code screen: it opens straight to the source. The file tree with its Hotspots, the file at HEAD with Blame for the lines in view, and a strip with its facts, owners, the files it changes with and its size over time; its History a click away. A folder shows what is inside it, who holds each part and its latest commits; the top of the repository opens on its read-me. Where it is lives in the address (`code`, `line`). */
export function CodeScreen({ meta, route, go }: ScreenProps) {
  const git = useGitOptional();
  if (!git)
    return (
      <SectionState
        icon={FileCode2}
        title="No files yet"
        text="This repository's files are read at its next Build."
      />
    );
  return <Space git={git} meta={meta} route={route} go={go} />;
}

function Space({ git, meta, route, go }: { git: GitSource; meta: Meta; route: Route; go: Go }) {
  const path = codePath(route);
  const tree = useQuery(treeQuery(git));
  const story = useQuery(storyQuery(git, path));
  const folder = isFolderPath(path) || story.data?.kind === "folder";
  const file = useLazyData<FileData>(!folder && story.data?.kind === "file" ? "/api/file" : null, {
    window: "all",
    path,
  });
  const risk = useLazyData<Risk>(
    "/api/risk",
    riskAsked({}, { window: windowOf({ screen: "risk" }, meta) }),
  );
  const hot = useMemo(
    () => new Map((risk.data?.hotspots ?? []).map((h, i) => [h.path, i + 1])),
    [risk.data],
  );
  const first = tree.data && path === "" ? openingFile(tree.data.paths, [...hot.keys()]) : null;
  useEffect(() => {
    if (first) go(codeLink(route, first), true);
  }, [first, go, route]);
  const field = useRef<HTMLInputElement>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const find = () => {
    setFilesOpen(true);
    requestAnimationFrame(() => field.current?.focus());
  };
  useShortcuts({ t: find });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setFilesOpen(true);
        requestAnimationFrame(() => field.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const link = useMemo(() => (r: Route) => git.href(r), [git]);
  const ctx = useMemo<CodeCtx>(
    () => ({
      git,
      route,
      go,
      repo: meta.name,
      path,
      tree: tree.data,
      raw: story.data?.raw ?? tree.data?.raw ?? null,
      head: story.data?.head ?? tree.data?.head ?? git.status.head,
      open: (p, line) => go({ ...codeLink(route, p, line), view: undefined }),
      href: (p, line) => link(codeLink(route, p, line)),
      link,
    }),
    [git, route, go, meta.name, path, tree.data, story.data, link],
  );
  return (
    <CodeContext value={ctx}>
      <CodeApp
        story={story.data}
        failed={story.isError ? () => void story.refetch() : null}
        treeFailed={tree.isError ? () => void tree.refetch() : null}
        path={path}
        folder={folder}
        line={route.line}
        onLine={(line) => go({ line }, true)}
        hot={hot}
        risk={risk.data ?? undefined}
        file={file.data}
        fileFailed={file.error !== null}
        since={sinceOf(route, meta)}
        field={field}
        filesOpen={filesOpen}
        setFilesOpen={setFilesOpen}
      />
    </CodeContext>
  );
}

/** The Code screen while it loads: the tree, the file bar and lines of text, and the strip, in their places. */
export function CodeSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col lg:h-[calc(100dvh-53px)] lg:flex-row">
      <div className="hidden flex-col gap-3 bg-panel px-2.5 py-3 lg:flex lg:w-[264px]">
        <Skel h={28} />
        {Array.from({ length: 14 }, (_, i) => (
          <Skel key={i} w={`${40 + ((i * 23) % 40)}%`} h={11} />
        ))}
      </div>
      <div className="hidden w-px bg-rule lg:block" />
      <div className="flex min-w-0 flex-1 flex-col gap-3 px-4 py-4">
        <Skel w={160} h={16} />
        {Array.from({ length: 18 }, (_, i) => (
          <Skel key={i} w={`${15 + ((i * 41) % 60)}%`} h={10} />
        ))}
      </div>
      <div className="hidden w-px bg-rule lg:block" />
      <div className="hidden flex-col gap-3 px-[18px] py-4 lg:flex lg:w-[256px]">
        {Array.from({ length: 6 }, (_, i) => (
          <Skel key={i} h={12} />
        ))}
      </div>
    </div>
  );
}
