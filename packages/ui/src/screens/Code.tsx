import { codePath, isFolderPath, nameOf } from "../code/address";
import { OneFile } from "../files/File";
import { FileBar } from "../files/FileBar";
import { Files } from "../files/Files";
import { useHeldPath } from "../files/held";
import { SkeletonRow } from "../ds/SkeletonRow";
import { Refreshing } from "../ds/waiting";
import { useGit } from "../git/source";
import type { Route } from "../route";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";

/** The files of a repository: the Files page for the top and for a folder, one file's page for a file. Which one, and at which line, lives in the address (`code`, `line`, `end`). */
export function CodeScreen(props: ScreenProps) {
  const git = useGit();
  const { shown, waiting } = useHeldPath(git, codePath(props.route));
  if (isFolderPath(shown)) return <Files {...props} git={git} />;
  const route = waiting
    ? { ...props.route, code: shown, line: undefined, end: undefined }
    : props.route;
  return (
    <Refreshing busy={waiting} className="min-w-0">
      <OneFile key={shown} {...props} route={route} git={git} path={shown} />
    </Refreshing>
  );
}

const bar = "block rounded-[3px] bg-data-track";

/** The page's shape while it loads: a title, the strip or the code, and rows. */
export function CodeSkeleton({ route }: { route?: Pick<Route, "code"> }) {
  const file = !isFolderPath(codePath(route ?? {}));
  return (
    <div aria-busy className="flex w-full min-w-0 flex-col">
      <div className="flex flex-col gap-5 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-4">
        <div className="flex flex-col gap-3">
          <span className={`${bar} h-7 w-105 max-w-[80%]`} />
          <span className={`${bar} h-3 w-85 max-w-[60%]`} />
        </div>
        {!file && <span className={`${bar} h-27.5 w-full max-sm:hidden`} />}
      </div>
      <div className="border-t border-line-default">
        {Array.from({ length: 12 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}

/** One file's page bar in place of the screen's; a folder keeps the screen's own. */
export function codeBar({ route, go }: BarProps): OwnBar | null {
  const path = codePath(route);
  if (isFolderPath(path)) return null;
  return { bar: <FileBar path={path} route={route} go={go} />, page: nameOf(path) };
}
