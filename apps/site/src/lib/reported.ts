import { useQuery } from "@tanstack/react-query";
import type { ReportHref } from "@commitscape/ui";
import { reportedQuery } from "./queries";

/** Where each dependency's repository has its Report on this Site, for those that have one; asked once for every repository on screen. */
export function useReportedHref(repos: readonly string[]): ReportHref {
  const known = useQuery({ ...reportedQuery(repos), enabled: repos.length > 0 }).data;
  return (repo) => (known?.includes(repo.toLowerCase()) ? `/gh/${repo}` : undefined);
}
