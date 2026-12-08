import type { ReactNode } from "react";
import { Notice } from "#/components/Notice";

/** A Shared org bundle, named but not yet drawn: `OrgView` takes its place. */
export function OrgPlaceholder({ org, actions }: { org: unknown; actions?: ReactNode }) {
  const owner = typeof org === "object" && org !== null && "owner" in org && typeof org.owner === "string" ? org.owner : null;
  return <Notice eyebrow="A Shared organisation" title={owner ?? "An organisation"} words="It lists an organisation’s repositories. This Site cannot draw organisations yet." actions={actions} />;
}
