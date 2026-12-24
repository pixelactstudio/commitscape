import type { ReactNode } from "react";
import type { Org } from "@commitscape/data";
import { orgOfBundle, OrgView } from "@commitscape/ui";
import { DeadEnd } from "@commitscape/ui/arriving";
import { useNotify } from "@commitscape/ui/ds";
import { SharedFrame } from "./SharedFrame";

/** A Shared org bundle: an organisation's repositories as the machine that made it read them, and whether somebody looks after each. */
export function SharedOrg({ org, actions }: { org: Org | null; actions?: ReactNode }) {
  const notify = useNotify();
  if (!org)
    return (
      <DeadEnd
        title="This link holds no repositories"
        words="It was made without an organisation in it. Make it again with commitscape org --share."
        actions={actions}
      />
    );
  return (
    <SharedFrame title={org.owner} actions={actions}>
      <OrgView
        data={orgOfBundle(org)}
        linked={false}
        onCopy={(text) =>
          void navigator.clipboard?.writeText(text).then(
            () => notify({ text: "Question copied" }),
            () => notify({ kind: "failed", text: "Could not copy" }),
          )
        }
      />
    </SharedFrame>
  );
}
