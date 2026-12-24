import { ChevronRight } from "@untitledui/icons";
import type { Ages } from "@commitscape/data";
import { PaneHeader, Pressable, WaitingPane, cx, ringInside, useReportClock } from "../../ds";
import { CodeAge, CodeAgeList } from "../../drawings";
import { useGitOptional } from "../../git/source";
import { useTo } from "../../entityLink";
import * as to from "../../to";
import { ageIsOnePeriod, ageModel, ageNote, ageTitle } from "./age";
import { NOT_COUNTED, type Later } from "./Drawing";

export const AGE_HEIGHT = 416;

export function AgePane({ ages, firstCommit }: { ages: Later<Ages>; firstCommit: number | null }) {
  const { href, go } = useTo();
  const git = useGitOptional() !== null;
  const { now } = useReportClock();
  const data = ages.data;
  const model = data ? ageModel(data, firstCommit) : null;
  const dated = !!model && model.total > 0 && model.places.length > 0;
  if (model && model.total > 0 && ageIsOnePeriod(model)) return null;
  const title = model && dated ? ageTitle(model, now) : "How old the code is";
  const note = model ? ageNote(model) : "";
  const open = git ? href({ screen: "code", code: "/" }) : undefined;
  const openFolder = (folder: string) => {
    if (git && folder !== "more") go(to.folder(folder));
  };
  return (
    <section
      aria-labelledby="age-title"
      className="flex min-w-0 flex-col gap-5 p-6 pb-7 max-sm:gap-4 max-sm:px-4 max-sm:pb-6"
    >
      <PaneHeader
        id="age-title"
        title={title}
        note={dated ? note : undefined}
        className="max-sm:[&_h2]:type-heading-20"
      >
        {open && (
          <Pressable
            href={open}
            className={cx(
              "flex h-5.5 shrink-0 items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:hidden",
              ringInside,
            )}
          >
            Open files
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        )}
      </PaneHeader>
      {ages.missing ? (
        <p className="type-body-14 text-secondary">{NOT_COUNTED}</p>
      ) : !data || !model ? (
        ages.loading ? (
          <WaitingPane height={AGE_HEIGHT} chart rows={0} words="Reading the age of the code" />
        ) : (
          <p className="type-body-14 text-secondary">
            {ages.error ? `The age of the code could not be read. ${ages.error}` : "Not read yet."}
          </p>
        )
      ) : !dated ? (
        <p className="type-body-14 text-secondary">
          {model.total > 0
            ? "All of the code is in files outside every folder."
            : "No code is left to date."}
        </p>
      ) : (
        <>
          <div className="max-sm:hidden">
            <CodeAge
              labels={model.labels}
              axis={model.axis}
              whole={model.whole}
              places={model.places}
              step={model.step}
              label={`${title}. ${note}`}
              onSelect={git ? (t) => openFolder(t.row) : undefined}
              width={1150}
            />
          </div>
          <div className="sm:hidden">
            <CodeAgeList
              labels={model.labels}
              whole={model.whole}
              places={model.places}
              onSelect={git ? openFolder : undefined}
            />
          </div>
        </>
      )}
    </section>
  );
}
