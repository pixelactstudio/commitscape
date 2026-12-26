import { Suspense } from "react";
import { SearchField, SkeletonRow } from "../ds";
import { Everyone, PersonName, PersonScreen } from "./parts";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";

/** The people of a repository, or with an id, one of them. */
export function People(props: ScreenProps) {
  if (props.route.id !== undefined) return <PersonScreen {...props} id={props.route.id} />;
  return <Everyone {...props} />;
}

function Find({ route, go }: NamedProps) {
  return (
    <SearchField
      label="Find a person"
      value={route.find ?? ""}
      onChange={(find) => go({ find: find || undefined }, true)}
      className="w-50 max-sm:hidden"
    />
  );
}

/** What the page bar of People shows: the search, or for one person the way back and their name. */
export function peopleBar(props: NamedProps): ScreenBar {
  const { route, params, hrefOf } = props;
  if (route.id === undefined) return { actions: <Find {...props} /> };
  return {
    crumb: { page: "People", href: hrefOf({ screen: "people", id: undefined }) },
    title: (
      <Suspense fallback="Person">
        <PersonName params={params} id={route.id} />
      </Suspense>
    ),
  };
}

/** People while their answer is fetched, in the shape of the screen. */
export function PeopleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the people">
      <div className="flex flex-col gap-3 px-6 pt-8 pb-6 max-sm:px-4">
        <span className="h-7 w-130 max-w-full rounded-sm bg-data-track" />
        <span className="h-4 w-100 max-w-[80%] rounded-sm bg-data-track" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}
