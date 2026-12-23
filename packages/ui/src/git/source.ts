import { createContext, useContext, type ReactNode } from "react";
import type { Route } from "../route";
import type {
  CodeBlame,
  CodeLog,
  CodeStory,
  CommitDetail,
  CommitPatch,
  FolderLast,
  GitBranchDetail,
  GitBranchInsight,
  GitBranches,
  GitCoupling,
  GitPull,
  GitStatus,
  GitTree,
  PathHistory,
  PullAsk,
  PullAuthor,
  PullHeader,
  PullInsight,
  PullLabel,
  PullList,
  PullStats,
  PullStatsAsk,
  GitConflictsAcross,
  IssueAsk,
  IssueDetail,
  IssueList,
  IssueStats,
  FileReviewers,
  ReviewedFiles,
  PullBoard,
  PullLive,
  PullWaits,
  ReviewPairs,
  ReviewTrend,
} from "@commitscape/data";

export interface GitSource {
  readonly id: string;
  readonly github: string;
  readonly status: GitStatus;
  tree(): Promise<GitTree>;
  coupling(): Promise<GitCoupling>;
  text(sha: string): Promise<string>;
  history(path: string): Promise<PathHistory>;
  lastIn(path: string): Promise<FolderLast>;
  story(path: string): Promise<CodeStory>;
  log(path: string, page: number): Promise<CodeLog>;
  commit(sha: string): Promise<CommitDetail>;
  patch?(sha: string): Promise<CommitPatch>;
  blame(path: string): Promise<CodeBlame>;
  branches(): Promise<GitBranches>;
  branch(index: number): Promise<GitBranchDetail>;
  branchInsight(index: number): Promise<GitBranchInsight>;
  branchConflicts?(): Promise<GitConflictsAcross>;
  forkPulls?(): Promise<number>;
  pulls(ask: PullAsk): Promise<PullList>;
  pull(number: number): Promise<PullHeader>;
  pullStats(ask: PullStatsAsk): Promise<PullStats>;
  pullWaits?(ask: PullStatsAsk): Promise<PullWaits>;
  pullAuthors(q: string): Promise<PullAuthor[]>;
  pullLabels(): Promise<(PullLabel & { pulls: number })[]>;
  pullInsight(number: number): Promise<PullInsight>;
  pullBoard(): Promise<PullBoard>;
  pullWaits(ask: PullStatsAsk): Promise<PullWaits>;
  pullLive(number: number): Promise<PullLive>;
  reviewPairs(ask: PullStatsAsk): Promise<ReviewPairs>;
  pullGit(number: number): Promise<GitPull>;
  issues?(ask: IssueAsk): Promise<IssueList>;
  issueStats?(ask: IssueAsk): Promise<IssueStats>;
  issue?(number: number): Promise<IssueDetail>;
  fileReviewers?(path: string): Promise<FileReviewers>;
  reviewedFiles?(login: string): Promise<ReviewedFiles>;
  reviewTrend?(): Promise<ReviewTrend>;
  conversation(number: number, part: "description" | "talk"): ReactNode;
  rawUrl(sha: string): string;
  href(change: Partial<Route>): string;
}

export const GitContext = createContext<GitSource | null>(null);

/** The git data of the repository on screen, when the Site has it. */
export function useGitOptional(): GitSource | null {
  return useContext(GitContext);
}

/** The git data of the repository on screen. */
export function useGit(): GitSource {
  const git = useContext(GitContext);
  if (!git) throw new Error("No git source: wrap the app in <GitContext value={…}>.");
  return git;
}

export const gitKeyOf = (id: string, ...parts: (string | number)[]) =>
  ["git", id, ...parts] as const;

export const gitKey = (source: Pick<GitSource, "id">, ...parts: (string | number)[]) =>
  gitKeyOf(source.id, ...parts);
