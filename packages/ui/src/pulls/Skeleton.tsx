import { cx, Filter, SearchField } from "../ds";

const BAR = "block rounded-[3px] bg-data-track";

const GROUPS = [
  { title: "Waits for you", titles: [160, 227, 294, 211] },
  { title: "Needs a first review", titles: [160, 227, 294, 211, 278] },
  { title: "With the author", titles: [160, 227, 294] },
];

const DOTS = Array.from({ length: 26 }, (_, i) => [6, 22, 38, 14, 30][i % 5] as number);

function Row({ title }: { title: number }) {
  return (
    <div className="flex h-11.5 items-center gap-3 border-b border-line-subtle pr-6 pl-5">
      <span className="size-4 shrink-0 rounded-full bg-data-track" />
      <span className={cx(BAR, "h-2.5 w-12 shrink-0")} />
      <span className={cx(BAR, "h-3 max-w-[50%]")} style={{ width: title }} />
      <span className="flex-1" />
      <span className="size-5 shrink-0 rounded-full bg-data-track max-sm:hidden" />
      <span className={cx(BAR, "h-2.5 w-11 shrink-0 max-md:hidden")} />
      <span className={cx(BAR, "h-2.5 w-10 shrink-0 max-md:hidden")} />
      <span className="size-5 shrink-0 rounded-full bg-data-track max-md:hidden" />
      <span className={cx(BAR, "h-2.5 w-7 shrink-0")} />
    </div>
  );
}

/** The open list while it is read, in its final shape. Nothing shimmers. */
export function BoardSkeletonView() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex min-w-0 sm:min-h-[calc(100dvh-4.25rem)]"
    >
      <div aria-hidden className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-end gap-8 px-6 pt-6 pb-3 max-sm:px-4">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <span className={cx(BAR, "h-5.5 w-65 max-w-full")} />
            <span className={cx(BAR, "h-3 w-75 max-w-full")} />
          </div>
          <div className="flex h-16 w-100 items-end gap-3 border-b border-line-strong max-xl:w-89 max-sm:hidden">
            {DOTS.map((height, i) => (
              <span key={i} className={cx(BAR, "w-1.5")} style={{ height }} />
            ))}
          </div>
        </div>
        <div inert className="flex min-h-13 items-center gap-2 px-6 py-2.5 max-sm:hidden">
          <SearchField
            value=""
            onChange={() => {}}
            label="Filter by title, person, label or folder"
            className="min-w-56 flex-1"
          />
          <Filter name="Author" />
          <Filter name="Reviewer" />
          <Filter name="Label" />
          <Filter name="Size" />
          <Filter name="Review" />
        </div>
        {GROUPS.map((g) => (
          <div key={g.title}>
            <div className="flex h-10 items-center border-b border-line-subtle bg-surface-sunken pr-6 pl-12 type-body-14-medium text-primary">
              {g.title}
            </div>
            {g.titles.map((width, i) => (
              <Row key={i} title={width} />
            ))}
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className="flex w-100 shrink-0 flex-col gap-6 border-l border-line-default p-6 max-xl:hidden"
      >
        <span className={cx(BAR, "h-3 w-15")} />
        <div className="flex flex-col gap-2.5">
          <span className={cx(BAR, "h-4.5 w-72")} />
          <span className={cx(BAR, "h-4.5 w-45")} />
        </div>
        <span className={cx(BAR, "h-3 w-55")} />
        <div className="flex gap-2.5">
          <span className={cx(BAR, "h-8 w-37")} />
          <span className={cx(BAR, "h-8 w-27")} />
        </div>
        <div className="flex flex-col gap-4 border-t border-line-default pt-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <span className="size-4 shrink-0 rounded-full bg-data-track" />
              <div className="flex flex-1 flex-col gap-2">
                <span className={cx(BAR, "h-3 w-45")} />
                <span className={cx(BAR, "h-2.5 w-full")} />
                <span className={cx(BAR, "h-2.5 w-52")} />
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-5 border-t border-line-default pt-6">
          <span className={cx(BAR, "h-3.5 w-35")} />
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="size-5 shrink-0 rounded-full bg-data-track" />
              <span className={cx(BAR, "h-3 w-30")} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
