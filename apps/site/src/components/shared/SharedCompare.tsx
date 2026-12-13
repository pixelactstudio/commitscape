import { useMemo, type ReactNode } from "react";
import type { Report } from "@commitscape/data";
import { compareEntries, CompareView } from "@commitscape/ui";
import { Sheet } from "@commitscape/ui/sheet";
import { SharedHead } from "./SharedHead";

/** A Shared compare bundle: its repositories side by side, each read from its own Report in the bundle. */
export function SharedCompare({
  id,
  reports,
  actions,
}: {
  id: string;
  reports: Report[];
  actions?: ReactNode;
}) {
  const entries = useMemo(() => compareEntries(reports, `share:${id}`), [reports, id]);
  const names = entries.map((e) => e.name);
  return (
    <Sheet>
      <SharedHead
        eyebrow="A Shared comparison"
        title={names.length > 0 ? names.join(" · ") : "A comparison"}
        words="Locked on the machine that made it, with a key only its link holds. The same measures for each repository, none combined into a score."
        actions={actions}
      />
      <CompareView entries={entries} />
    </Sheet>
  );
}
