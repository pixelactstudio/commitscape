import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Binary,
  FileQuestion,
  FileWarning,
  Files,
  Link2,
  PackageOpen,
  Scale,
  type LucideProps,
} from "lucide-react";
import { FILE_BINARY, FILE_BYTES_MAX, FILE_LINK, rawPath, type CodeStory } from "@commitscape/data";
import { Button } from "../sheet/controls";
import { GitHubMark } from "../sheet/icons";
import { Skel } from "../sheet/states";
import { find } from "../git/tree";
import { nameOf, repoPathOf } from "./address";
import { useCode } from "./context";
import { bytes, isImage, lfsOf, SHOW_MAX, textQuery } from "./data";
import { LINE_HEIGHT, Source, type Blame } from "./Source";

/** What the Code screen shows in place of a file's text, and why: a tile with an icon, a title, one line, and what can be done instead. */
function Plain({
  icon: Icon,
  title,
  children,
  actions,
  tone = "empty",
}: {
  icon: ComponentType<LucideProps>;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  tone?: "empty" | "error";
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-10 text-center"
    >
      <span
        className={`grid size-10 place-items-center rounded-[10px] ${tone === "error" ? "bg-presence-gone-bg text-presence-gone-ink" : "bg-sunken text-ink-2"}`}
      >
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex max-w-md flex-col items-center gap-0.5">
        <span className="t-body-m text-ink">{title}</span>
        {children && <span className="t-small text-ink-3 text-pretty">{children}</span>}
      </span>
      {actions && <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

function GitHubButton({ path }: { path: string }) {
  const { git, head } = useCode();
  return (
    <Button
      size="sm"
      icon={GitHubMark}
      href={`${git.github}/blob/${head}/${rawPath(path)}`}
      external
    >
      Open on GitHub
    </Button>
  );
}

/** The file's lines while its text is on its way, laid out as the text will be. */
export function TextSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden pt-2"
      role="status"
      aria-busy="true"
      aria-label="Loading the file"
    >
      {Array.from({ length: 32 }, (_, i) => (
        <div key={i} className="flex items-center" style={{ height: LINE_HEIGHT }}>
          <span className="w-14 flex-none" />
          {(i * 37) % 9 !== 0 && <Skel w={`${18 + ((i * 41) % 58)}%`} h={10} />}
        </div>
      ))}
    </div>
  );
}

function Gone({ path }: { path: string }) {
  const { tree, head, open, href } = useCode();
  const near = useMemo(
    () => (tree ? find(tree.paths, nameOf(path), 5).map((i) => tree.paths[i] ?? "") : []),
    [tree, path],
  );
  return (
    <Plain
      icon={FileQuestion}
      title={`There is no ${nameOf(path) || "such file"} at ${head.slice(0, 7)}`}
      actions={
        <Button size="sm" onClick={() => open("")}>
          Open the top of the repository
        </Button>
      }
    >
      It may have moved or been deleted since the link was made.
      {near.length > 0 && (
        <span className="mt-3 flex flex-col items-center gap-1">
          <span>Files with a name like it</span>
          {near.map((p) => (
            <a
              key={p}
              href={href(p)}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                open(p);
              }}
              className="t-small-m text-ink no-underline hover:underline"
            >
              {p}
            </a>
          ))}
        </span>
      )}
    </Plain>
  );
}

function Picture({ src, alt }: { src: string; alt: string }) {
  const [size, setSize] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (failed)
    return <Plain icon={FileWarning} title="The picture could not be loaded" tone="error" />;
  return (
    <figure className="m-0 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6">
      <div
        className="grid max-h-full max-w-full place-items-center rounded-md border border-rule bg-canvas bg-(image:--dots) bg-size-[12px_12px] p-4"
        style={{ colorScheme: "light" }}
      >
        <img
          src={src}
          alt={alt}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) =>
            setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} px`)
          }
          onError={() => setFailed(true)}
          className="block h-auto max-h-[min(60dvh,40rem)] max-w-full object-contain"
        />
      </div>
      <figcaption className="h-4 t-small text-ink-3 tabular-nums">{size ?? ""}</figcaption>
    </figure>
  );
}

/** A file at HEAD on the Code screen: its text in the sheet's ink, a picture, or a plain account of why there is nothing to read here. */
export function FileBody({
  story,
  path,
  line,
  onLine,
  blame,
  onShown,
}: {
  story: CodeStory | undefined;
  path: string;
  line: number | undefined;
  onLine: (n: number | undefined) => void;
  blame: Blame | null;
  onShown: (from: number, to: number, of: number) => void;
}) {
  const ctx = useCode();
  const file = story?.kind === "file" ? story.file : null;
  const raw = story?.raw ?? ctx.raw;
  const limit = raw ? SHOW_MAX : FILE_BYTES_MAX;
  const binary = !!file && (file.flags & FILE_BINARY) !== 0;
  const big = !!file && !binary && file.bytes > limit;
  const wanted = !!file && !binary && !big;
  const text = useQuery({ ...textQuery(ctx.git, raw, path, file?.sha ?? ""), enabled: wanted });
  if (!story) return <TextSkeleton />;
  if (story.kind === "missing" || !file) return <Gone path={path} />;
  if (binary) {
    if (isImage(path) && raw) return <Picture src={`${raw}${rawPath(path)}`} alt={nameOf(path)} />;
    return (
      <Plain
        icon={Binary}
        title={`A binary file of ${bytes(file.bytes)}`}
        actions={<GitHubButton path={path} />}
      >
        It holds no text to read here.
      </Plain>
    );
  }
  if (big)
    return (
      <Plain
        icon={Scale}
        title={`Too large to show here: ${bytes(file.bytes)}`}
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              href={raw ? `${raw}${rawPath(path)}` : ctx.git.rawUrl(file.sha)}
              external
            >
              Raw
            </Button>
            <GitHubButton path={path} />
          </>
        }
      >
        The Code screen reads files up to {bytes(limit)}. Its{" "}
        {file.lines > 0 ? `${file.lines.toLocaleString("en-US")} lines are` : "text is"} on GitHub.
      </Plain>
    );
  if (text.isError)
    return (
      <Plain
        icon={FileWarning}
        tone="error"
        title="The file's text could not be read"
        actions={
          <>
            <Button size="sm" onClick={() => void text.refetch()}>
              Try again
            </Button>
            <GitHubButton path={path} />
          </>
        }
      >
        {text.error instanceof Error ? text.error.message : "Neither GitHub nor the Site answered."}
      </Plain>
    );
  if (text.data === undefined) return <TextSkeleton />;
  const lfs = lfsOf(text.data);
  if (lfs)
    return (
      <Plain icon={PackageOpen} title="Stored with Git LFS" actions={<GitHubButton path={path} />}>
        The repository holds a pointer to a file of {bytes(lfs.size)}, kept outside git.
      </Plain>
    );
  if ((file.flags & FILE_LINK) !== 0) {
    const target = repoPathOf(path, text.data.trim());
    return (
      <Plain
        icon={Link2}
        title="A symbolic link"
        actions={
          target !== null ? (
            <Button size="sm" onClick={() => ctx.open(target)}>
              Open what it points to
            </Button>
          ) : undefined
        }
      >
        It points to {text.data.trim()}.
      </Plain>
    );
  }
  if (text.data === "")
    return (
      <Plain icon={Files} title="This file is empty">
        It has no text at {ctx.head.slice(0, 7)}.
      </Plain>
    );
  return (
    <Source
      key={file.sha}
      text={text.data}
      lang={file.lang}
      line={line}
      onLine={onLine}
      lineHref={(n) => ctx.href(path, n)}
      label={`${nameOf(path)}, its text`}
      blame={blame}
      onShown={onShown}
    />
  );
}
