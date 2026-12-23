import type { ReactNode } from "react";
import type { Org } from "@commitscape/data";
import { orgOfBundle, OrgView } from "@commitscape/ui";
import { useToast } from "#/lib/toast";
import { SharedFrame } from "./SharedFrame";

/** A Shared org bundle: an organisation's repositories as the machine that made it read them, and whether somebody looks after each. */
export function SharedOrg({ org, actions }: { org: Org | null; actions?: ReactNode }) {
  const toast = useToast();
  return (
    <SharedFrame title={org?.owner ?? "A Shared organisation"} actions={actions}>
      {org ? (
        <OrgView
          data={orgOfBundle(org)}
          linked={false}
          onCopy={(text) =>
            void navigator.clipboard?.writeText(text).then(
              () => toast("Question copied"),
              () => toast("Could not copy", "error"),
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-1 px-6 py-10 max-sm:px-4">
          <h2 className="type-heading-16 text-primary">This link holds no repositories</h2>
          <p className="type-body-14 text-secondary">
            It was made without an organisation in it. Make it again with commitscape org --share.
          </p>
        </div>
      )}
    </SharedFrame>
  );
}
