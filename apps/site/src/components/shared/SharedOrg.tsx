import type { ReactNode } from "react";
import { worthALook, type Org } from "@commitscape/data";
import { OrgView } from "@commitscape/ui";
import { Sheet } from "@commitscape/ui/sheet";
import { Notice } from "#/components/Notice";
import { SharedHead } from "./SharedHead";

/** A Shared org bundle: an organisation's repositories as the machine that made it read them, with who keeps them going and what is worth a look. */
export function SharedOrg({ org, actions }: { org: Org | null; actions?: ReactNode }) {
  if (!org)
    return (
      <Notice
        eyebrow="A Shared organisation"
        title="This link holds no repositories"
        words="It was made without an organisation in it. Make it again with commitscape org --share."
        actions={actions}
      />
    );
  const worth = worthALook(
    org.rows.flatMap((r) =>
      r.vitals ? [{ repo: r.remote ?? r.name, name: r.name, vitals: r.vitals }] : [],
    ),
    org.read_at,
  );
  return (
    <Sheet>
      <SharedHead
        eyebrow="A Shared organisation"
        title={org.owner}
        words="Locked on the machine that made it, with a key only its link holds. Each repository was read there, from its own clone."
        actions={actions}
      />
      <OrgView org={org} worth={worth} />
    </Sheet>
  );
}
