import { ChevronRight } from "@untitledui/icons";
import type { Ages } from "@commitscape/data";
import { PaneHeader, Pressable, cx, ringInside } from "../../ds";
import { AgeRows, NotThere, YearsOfCode, type CodeFolder } from "../../drawings";
import { useGitOptional } from "../../git/source";
import { useTo } from "../../entityLink";
import * as to from "../../to";
import { NOT_COUNTED, type Later } from "./Drawing";
import { ageTitle, grouped, seamOf, word } from "./words";

export function AgePane({
  ages,
  expanded,
  onExpand,
}: {
  ages: Later<Ages>;
  expanded: boolean;
  onExpand: (on: boolean) => void;
}) {
  const { href, go } = useTo();
  const git = useGitOptional() !== null;
  const data = ages.data;
  const years = data ? [...data.years].reverse() : [];
  const all: CodeFolder[] = data
    ? [
        ...data.folders.map((f) => ({
          id: f.path,
          name: f.path.replace(/\/$/, ""),
          lines: [...f.lines].reverse(),
        })),
        ...(data.more
          ? [
              {
                id: "more",
                name: `${grouped(data.more.folders)} more`,
                lines: [...data.more.lines].reverse(),
              },
            ]
          : []),
      ]
    : [];
  const folders = all.filter((f) => f.lines.some((n) => n > 0));
  const dated = !!data && folders.length > 0;
  const seam = seamOf(years);
  const byFile = data?.by === "files";
  const title = dated
    ? ageTitle(years, [...data.lines].reverse(), seam, byFile)
    : "How old the code is";
  const note = `Lines still in each folder by the year ${byFile ? "their file was added" : "they were written"}, oldest at the bottom. A wider folder has more lines.`;
  const open = git ? href({ screen: "code", code: "/" }) : undefined;
  const openFolder = (folder: string) => {
    if (git && folder !== "more") go(to.folder(folder));
  };
  const six = [...folders]
    .filter((f) => f.id !== "more")
    .sort((a, b) => b.lines.reduce((x, y) => x + y, 0) - a.lines.reduce((x, y) => x + y, 0))
    .slice(0, 6);
  return (
    <section
      aria-labelledby="age-title"
      className="flex min-w-0 flex-col gap-5 p-6 pb-7 max-sm:gap-4 max-sm:px-4 max-sm:pb-6"
    >
      <PaneHeader
        id="age-title"
        title={title}
        note={
          <>
            <span className="max-sm:hidden">{note}</span>
            <span className="sm:hidden">The left part of each folder is older than that.</span>
          </>
        }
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
      ) : !data ? (
        ages.loading ? (
          <NotThere shape="strata" height={272} label="Loading the age of the code" />
        ) : (
          <p className="type-body-14 text-secondary">
            {ages.error ? `The age of the code could not be read. ${ages.error}` : "Not read yet."}
          </p>
        )
      ) : !dated ? (
        <p className="type-body-14 text-secondary">
          {data.total > 0
            ? "All of the code is in files outside every folder."
            : "No code is left to date."}
        </p>
      ) : (
        <>
          <div className="max-sm:hidden">
            <YearsOfCode
              folders={folders}
              years={years}
              seam={seam}
              label={`${title}. ${note}`}
              onSelect={git ? (t) => openFolder(t.folder) : undefined}
              width={1150}
            />
          </div>
          <div className="flex flex-col gap-4 sm:hidden">
            <AgeRows
              folders={expanded ? folders.filter((f) => f.id !== "more") : six}
              years={years}
              seam={seam}
              onSelect={git ? openFolder : undefined}
            />
            {folders.length > 6 && (
              <button
                type="button"
                onClick={() => onExpand(!expanded)}
                className={cx(
                  "flex min-h-12 items-center gap-1.5 self-start rounded-sm type-body-14 text-primary max-sm:type-body-16-medium",
                  ringInside,
                )}
              >
                {expanded
                  ? "The six largest"
                  : `All ${word(data.folders.length + (data.more?.folders ?? 0))} folders`}
                <ChevronRight size={18} className="text-tertiary" aria-hidden />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
