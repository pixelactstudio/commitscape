import { createContext } from "react";

export type ReportHref = (repo: string) => string | undefined;

/** A hook the Site passes in: given the repositories (`owner/name`) on screen, where each one's commitscape Report is, for those that have one. */
export type UseReportHref = (repos: readonly string[]) => ReportHref;

export const ReportHrefContext = createContext<UseReportHref | null>(null);

const NONE: ReportHref = () => undefined;

/** The hook used when nothing is passed in: no dependency links to a Report. */
export function useNoReportHref(_repos: readonly string[]): ReportHref {
  return NONE;
}
