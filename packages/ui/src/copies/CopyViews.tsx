import type { ReactNode } from "react";
import { Globe01, Link01 } from "@untitledui/icons";
import type { CopiedReport } from "@commitscape/data";
import { Button, cx, Frame, PageBar, type FrameNav } from "../ds";
import { ProfileTheirs } from "../person/profile/ProfileTheirs";
import { VersusView } from "../versus/VersusView";
import { copiedTwelve, copyFoot, type CopyOf } from "./model";

/** The frame a Copy stands in for whoever has its link: its name, the link to take along, and what it holds. */
export function CopyShell({
  nav,
  title,
  onCopyLink,
  foot,
  narrow = false,
  children,
}: {
  nav: FrameNav;
  title: string;
  onCopyLink: () => void;
  /** Said under a page that does not say it itself. */
  foot?: string;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <Frame nav={nav}>
      <PageBar
        title={title}
        phoneActions={false}
        actions={
          <Button icon={Link01} onClick={onCopyLink}>
            Copy link
          </Button>
        }
      />
      <div
        className={cx(
          "mx-auto flex w-full flex-1 flex-col",
          narrow ? "max-w-300" : "max-w-[1198px]",
        )}
      >
        {children}
        {foot && (
          <p className="flex items-center justify-center gap-2 px-6 py-5 type-body-14 text-tertiary max-sm:px-4">
            <Globe01 size={16} aria-hidden className="shrink-0" />
            <span>{foot}</span>
          </p>
        )}
      </div>
    </Frame>
  );
}

/** A Profile as it was the day its link was made, drawn like anybody else's. */
export function ProfileCopy({
  copy,
  onCopyLink,
}: {
  copy: CopyOf<"profile">;
  onCopyLink: () => void;
}) {
  const { profile, traits, days, engine } = copy;
  const read = new Set(engine.repos.map((r) => `${r.owner}/${r.name}`.toLowerCase()));
  return (
    <ProfileTheirs
      identity={profile.identity}
      calendar={profile.calendar}
      years={profile.years}
      now={copy.at}
      twelve={copiedTwelve(copy)}
      checks={traits.checks ?? []}
      days={days}
      viewer={null}
      together={null}
      mergedLast={null}
      built={(owner, name) => read.has(`${owner}/${name}`.toLowerCase())}
      missing={profile.read.missing}
      onShare={onCopyLink}
      footnote={copyFoot(copy)}
    />
  );
}

/** A Versus as it was the day its link was made. */
export function VersusCopy({ copy }: { copy: CopyOf<"versus"> }) {
  return (
    <VersusView
      v={copy.versus}
      you={null}
      span="1y"
      now={copy.at}
      together={copy.together}
      picker={<span className="type-body-14 text-secondary">12 months</span>}
      footnote={copyFoot(copy)}
    />
  );
}

/** A comparison whose numbers were not kept: each repository's own Report instead. */
export function ComparisonNotKept({ reports }: { reports: CopiedReport[] }) {
  return (
    <div className="flex flex-col items-start gap-3 px-6 py-10 max-sm:px-4">
      <h2 className="type-heading-20 text-primary">These numbers were not kept</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {reports.map((r) => (
          <li key={`${r.owner}/${r.name}`}>
            <a
              href={`/gh/${r.owner}/${r.name}`}
              className="type-body-14 text-primary underline max-sm:flex max-sm:min-h-11 max-sm:items-center"
            >
              {`Open the Report of ${r.owner}/${r.name}`}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
