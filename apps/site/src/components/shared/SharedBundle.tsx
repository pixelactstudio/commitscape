import type { ReactNode } from "react";
import type { Report, Shared } from "@commitscape/data";
import { DeadEnd } from "@commitscape/ui/arriving";
import { Button } from "@commitscape/ui/ds";
import { SharedCompare } from "./SharedCompare";
import { SharedOrg } from "./SharedOrg";

export const NEWER_SITE = "This link needs a newer commitscape Site";

/** What an unlocked share upload shows, by its kind: a Report through `report`, the other kinds on their own, and a note for a kind this Site does not know. */
export function SharedBundle({
  id,
  shared,
  report,
  actions,
}: {
  id: string;
  shared: Shared;
  report: (report: Report) => ReactNode;
  actions?: ReactNode;
}) {
  switch (shared.kind) {
    case "report":
      return report(shared.report);
    case "compare":
      return <SharedCompare id={id} reports={shared.reports} actions={actions} />;
    case "org":
      return <SharedOrg org={shared.org} actions={actions} />;
    default:
      return (
        <DeadEnd
          title={NEWER_SITE}
          words={`It holds a kind of share this Site does not know yet (“${shared.named}”). Open it on a Site that runs a newer commitscape.`}
          actions={
            <>
              <Button variant="primary" size="lg" href="/">
                Go home
              </Button>
              {actions}
            </>
          }
        />
      );
  }
}
