import { useMemo, type ReactNode } from "react";
import type { Report } from "@commitscape/data";
import { compareEntries, CompareView, Page, PageHead } from "@commitscape/ui";

/** A Shared compare bundle: its repositories side by side, each read from its own Report in the bundle. */
export function SharedCompare({ id, reports, actions }: { id: string; reports: Report[]; actions?: ReactNode }) {
  const entries = useMemo(() => compareEntries(reports, `share:${id}`), [reports, id]);
  const names = entries.map((e) => e.name);
  return (
    <Page className="flex flex-col gap-6 pb-section">
      <PageHead
        eyebrow="A Shared comparison"
        title={names.length > 0 ? names.join(" · ") : "A comparison"}
        description="Locked on the machine that made it, with a key only its link holds. Each row marks its strongest; there is no winner overall."
        actions={actions}
      />
      <CompareView entries={entries} />
    </Page>
  );
}
