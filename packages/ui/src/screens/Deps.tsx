import { type Dependencies } from "@commitscape/data";
import { useContext } from "react";
import { useSection } from "../data";
import { Notice, NotReadYet, SkeletonRow } from "../ds";
import { ReportHrefContext, useNoReportHref } from "../reportHref";
import { useTo } from "../entityLink";
import { DepsView } from "./deps/DepsView";
import type { ScreenProps } from "./props";
import { useReload } from "./reload";

/** What a repository's manifests depend on: what needs somebody now, how far behind everything is and who added it. */
export function DepsScreen({ meta, route, go }: ScreenProps) {
  const { data, error, gathering, missing } = useSection<Dependencies>("/api/deps", {});
  const reload = useReload();
  if (gathering)
    return (
      <Loading note="Asking the package registries, OSV and GitHub about its dependencies. The page fills in by itself." />
    );
  if (error)
    return (
      <Notice kind="failed" action={{ label: "Try again", onClick: reload }}>
        {`The dependencies could not be read. ${error}`}
      </Notice>
    );
  if (missing || !data)
    return (
      <Empty
        title="This Report was written without its dependencies"
        note="Dependencies are read from the package registries and GitHub when a Report is shared. Share it again without --offline to add them."
      />
    );
  if (!("summary" in data) || !("history" in data))
    return (
      <Empty
        title="These dependencies were read by an older commitscape"
        note="They were read before commitscape ranked them. A hosted Report reads them again within a day."
      />
    );
  if (data.packages.length === 0)
    return (
      <Empty
        title="This repository names no packages"
        note="There is no package.json, Cargo.toml, go.mod or other manifest at HEAD that lists one."
      />
    );
  return <Ready data={data} anchor={meta.anchor} route={route} go={go} />;
}

function Ready({
  data,
  anchor,
  route,
  go,
}: {
  data: Dependencies;
  anchor: number;
  route: ScreenProps["route"];
  go: ScreenProps["go"];
}) {
  const useReportHref = useContext(ReportHrefContext) ?? useNoReportHref;
  const reportHref = useReportHref(data.packages.flatMap((d) => (d.repo ? [d.repo] : [])));
  const links = useTo();
  return (
    <DepsView
      deps={data}
      anchor={anchor}
      filter={{
        prio: route.prio,
        eco: route.eco,
        level: route.level,
        use: route.use,
        find: route.find,
        status: route.status,
      }}
      all={route.view === "all"}
      page={Math.max(1, route.page ?? 1)}
      reportHref={reportHref}
      href={links.href}
      onFilter={(change) => go(change, true)}
    />
  );
}

function Empty({ title, note }: { title: string; note: string }) {
  return (
    <section className="flex flex-col gap-1 px-6 pt-7 pb-6 max-sm:px-4">
      <h2 className="type-title-28 text-balance text-primary">{title}</h2>
      <p className="type-body-14 text-secondary">{note}</p>
      <NotReadYet shape="strata" className="mt-6" />
    </section>
  );
}

function Loading({ note }: { note?: string }) {
  return (
    <div aria-busy className="flex flex-col">
      {note && <Notice kind="reading">{note}</Notice>}
      <div aria-hidden className="flex flex-col gap-3 px-6 pt-7 pb-6">
        <span className="h-7 w-90 max-w-full rounded-sm bg-data-track" />
        <span className="h-3.5 w-140 max-w-full rounded-sm bg-data-track" />
      </div>
      <div
        aria-hidden
        className="grid divide-line-default border-y border-line-default max-lg:divide-y max-sm:hidden lg:grid-cols-3 lg:divide-x"
      >
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-63 flex-col gap-3 p-6">
            <span className="h-3 w-20 rounded-sm bg-data-track" />
            <span className="h-5 w-40 rounded-sm bg-data-track" />
            <span className="h-3 w-full rounded-sm bg-data-track" />
            <span className="mt-auto h-10 w-full rounded-md bg-data-track" />
          </div>
        ))}
      </div>
      <div className="h-108 px-6 py-6">
        <NotReadYet shape="strata" className="h-full" />
      </div>
      {Array.from({ length: 9 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}

/** The Dependencies page while its answer is fetched, in its final shape. */
export function DepsSkeleton() {
  return <Loading />;
}
