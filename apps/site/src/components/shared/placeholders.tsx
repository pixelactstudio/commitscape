import type { ReactNode } from "react";
import type { Report } from "@commitscape/data";
import { Notice } from "#/components/Notice";

/** A Shared compare bundle, named but not yet drawn: `CompareView` takes its place. */
export function ComparePlaceholder({ reports, actions }: { reports: Report[]; actions?: ReactNode }) {
  const names = reports.map((r) => r.meta.name).filter(Boolean);
  return <Notice eyebrow="A Shared comparison" title={names.length > 0 ? names.join(" · ") : "A comparison"} words={`It compares ${names.length} repositories. This Site cannot draw comparisons yet.`} actions={actions} />;
}

/** A Shared org bundle, named but not yet drawn: `OrgView` takes its place. */
export function OrgPlaceholder({ org, actions }: { org: unknown; actions?: ReactNode }) {
  const owner = typeof org === "object" && org !== null && "owner" in org && typeof org.owner === "string" ? org.owner : null;
  return <Notice eyebrow="A Shared organisation" title={owner ?? "An organisation"} words="It lists an organisation’s repositories. This Site cannot draw organisations yet." actions={actions} />;
}
