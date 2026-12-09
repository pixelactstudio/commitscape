import type { ReactNode } from "react";
import type { Org } from "@commitscape/data";
import { OrgView, Page, PageHead } from "@commitscape/ui";
import { Notice } from "#/components/Notice";

/** A Shared org bundle: an organisation's repositories as the machine that made it read them, with who works where. */
export function SharedOrg({ org, actions }: { org: Org | null; actions?: ReactNode }) {
  if (!org) return <Notice eyebrow="A Shared organisation" title="This link holds no repositories" words="It was made without an organisation in it. Make it again with commitscape org --share." actions={actions} />;
  return (
    <Page className="flex flex-col gap-6 pb-section">
      <PageHead eyebrow="A Shared organisation" title={org.owner} description="Locked on the machine that made it, with a key only its link holds. Each repository was read there, from its own clone." actions={actions} />
      <OrgView org={org} />
    </Page>
  );
}
