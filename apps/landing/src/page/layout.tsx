import type { ReactNode } from "react";

/** A section's head: a kicker in brand, the heading and one lead line. */
export function SectionHead({
  id,
  kicker,
  title,
  lead,
}: {
  id?: string;
  kicker: string;
  title: ReactNode;
  lead: ReactNode;
}) {
  return (
    <div className="flex max-w-180 flex-col gap-3">
      <span className="t-small-m text-data">{kicker}</span>
      <h2
        id={id}
        className="m-0 text-[30px] leading-[35px] font-semibold tracking-[-0.03em] text-ink sm:text-[40px] sm:leading-[46px]"
      >
        {title}
      </h2>
      <p className="m-0 text-[16px] leading-[25px] text-ink-2 sm:text-[17px] sm:leading-[27px]">
        {lead}
      </p>
    </div>
  );
}
