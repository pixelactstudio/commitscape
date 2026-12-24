import { SkeletonRow } from "../ds/SkeletonRow";

/** The Repositories page before its list has arrived. */
export function RepositoriesSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col">
      <div className="flex flex-col gap-2 px-6 pt-7 pb-4 max-sm:px-4">
        <span className="h-7 w-100 max-w-full rounded-md bg-data-track" />
        <span className="h-4 w-60 max-w-full rounded-md bg-data-track" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}
