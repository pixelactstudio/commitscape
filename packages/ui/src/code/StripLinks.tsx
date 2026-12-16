import { useQuery } from "@tanstack/react-query";
import { GitPullRequest, Tag } from "lucide-react";
import type { CodePull, File as FileData } from "@commitscape/data";
import { gitKey } from "../git/source";
import { EntityLink, PersonLink } from "../kit/link";
import { many } from "../format";
import * as to from "../to";
import { useCode } from "./context";

const PULLS_SHOWN = 5;
const RELEASES_SHOWN = 4;

/** The pull requests that last changed a file, newest first, each once. */
export function pullsOf(commits: readonly { pull: CodePull | null }[]): CodePull[] {
  const seen = new Set<number>();
  const out: CodePull[] = [];
  for (const c of commits)
    if (c.pull && !seen.has(c.pull.number)) {
      seen.add(c.pull.number);
      out.push(c.pull);
    }
  return out;
}

/** The releases a file's latest commits shipped in, newest first, each once. */
export function releasesOf(commits: readonly { released: string | null }[]): string[] {
  return [...new Set(commits.flatMap((c) => (c.released ? [c.released] : [])))];
}

/** The pull requests that changed a file lately, each a link to it. */
export function FilePulls({ path }: { path: string }) {
  const { git } = useCode();
  const log = useQuery({
    queryKey: gitKey(git, "log", path, 1),
    queryFn: () => git.log(path, 1),
    staleTime: Infinity,
    retry: 1,
  });
  const pulls = pullsOf(log.data?.commits ?? []).slice(0, PULLS_SHOWN);
  if (!log.data) return null;
  if (pulls.length === 0)
    return <p className="m-0 t-small text-ink-3">No pull request named in its last commits.</p>;
  return (
    <div className="flex flex-col">
      {pulls.map((p) => (
        <EntityLink
          key={p.number}
          to={to.pull(p.number)}
          title={p.title ?? undefined}
          className="row-hover -mx-1 flex h-7 items-center gap-1.5 rounded-md px-1 no-underline"
        >
          <GitPullRequest
            size={14}
            strokeWidth={1.75}
            aria-hidden
            className="flex-none text-ink-3"
          />
          <span className="t-small-m text-ink-2 tabular-nums">#{p.number}</span>
          <span className="min-w-0 flex-1 truncate t-small text-ink">{p.title ?? ""}</span>
        </EntityLink>
      ))}
    </div>
  );
}

/** The releases a file's latest commits shipped in, each a link to the release. */
export function FileReleases({ file }: { file: FileData }) {
  const tags = releasesOf(file.commits).slice(0, RELEASES_SHOWN);
  if (tags.length === 0)
    return <p className="m-0 t-small text-ink-3">Its latest commits are not in a release yet.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <EntityLink
          key={tag}
          to={to.release(tag)}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-sunken px-1.5 t-small text-ink-2 no-underline hover:text-ink"
        >
          <Tag size={12} aria-hidden className="text-ink-3" />
          {tag}
        </EntityLink>
      ))}
    </div>
  );
}

/** The people who left review comments on a file, or under a folder, over the last year, each a link to them. */
export function FileReviewersList({ path }: { path: string }) {
  const { git } = useCode();
  const asked = useQuery({
    queryKey: gitKey(git, "file-reviewers", path),
    queryFn: () =>
      git.fileReviewers ? git.fileReviewers(path) : Promise.reject(new Error("Not kept.")),
    enabled: !!git.fileReviewers,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const found = asked.data;
  if (!git.fileReviewers || !found) return null;
  if (found.reviewers.length === 0)
    return (
      <p className="m-0 t-small text-ink-3">
        {found.read
          ? "No review comments on it in the last year."
          : "Review comments not read yet."}
      </p>
    );
  return (
    <div className="flex flex-col">
      {found.reviewers.slice(0, PULLS_SHOWN).map((r) => (
        <span key={r.login} className="flex h-7 items-center gap-1.5">
          <PersonLink login={r.login} className="min-w-0 flex-1 truncate t-small-m text-ink">
            {r.login}
          </PersonLink>
          <EntityLink
            to={to.reviewedBy(r.login)}
            className="t-small text-ink-3 tabular-nums hover:underline"
          >
            {many(r.comments, "comment", "comments")}, {many(r.pulls, "pull", "pulls")}
          </EntityLink>
        </span>
      ))}
    </div>
  );
}
