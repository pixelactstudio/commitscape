import type { ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import type { Report, Shared } from "@commitscape/data";
import { Notice } from "#/components/Notice";
import { ComparePlaceholder, OrgPlaceholder } from "./placeholders";

export const NEWER_SITE = "This link needs a newer commitscape Site";

/** What an unlocked share upload shows, by its kind: a Report through `report`, the other kinds on their own, and a note for a kind this Site does not know. */
export function SharedBundle({ shared, report, actions }: { shared: Shared; report: (report: Report) => ReactNode; actions?: ReactNode }) {
  switch (shared.kind) {
    case "report":
      return report(shared.report);
    case "compare":
      return <ComparePlaceholder reports={shared.reports} actions={actions} />;
    case "org":
      return <OrgPlaceholder org={shared.org} actions={actions} />;
    default:
      return (
        <Notice
          eyebrow="A Shared Report"
          title={NEWER_SITE}
          words={`It holds a kind of share this Site does not know yet (“${shared.named}”). Open it on a Site that runs a newer commitscape.`}
          actions={
            <>
              <Button label="Go home" variant="primary" href="/" />
              {actions}
            </>
          }
        />
      );
  }
}
