import { useMemo, type ReactNode } from "react";
import type { Report } from "@commitscape/data";
import { CompareView, sideOfReport } from "@commitscape/ui";
import { SharedFrame } from "./SharedFrame";

const YEARS_OLD = 3;

/** A Shared compare bundle: its repositories side by side, each read from its own Report in the bundle. */
export function SharedCompare({ reports, actions }: { reports: Report[]; actions?: ReactNode }) {
  const sides = useMemo(() => reports.map(sideOfReport), [reports]);
  const at = Math.max(0, ...reports.map((r) => r.meta.anchor));
  return (
    <SharedFrame
      title={sides.length > 0 ? sides.map((s) => s.id).join(" · ") : "A comparison"}
      actions={actions}
    >
      {sides.length >= 2 && (
        <CompareView
          sides={sides}
          at={at}
          oldBefore={new Date(at * 1000).getUTCFullYear() - YEARS_OLD}
        />
      )}
    </SharedFrame>
  );
}
