import { codePath, isFolderPath } from "../code/address";
import { OneFile } from "../files/File";
import { Files } from "../files/Files";
import { SkeletonRow } from "../ds/SkeletonRow";
import { useGit } from "../git/source";
import type { Route } from "../route";
import type { ScreenProps } from "./props";

/** The files of a repository: the Files page for the top and for a folder, one file's page for a file. Which one, and at which line, lives in the address (`code`, `line`, `end`). */
export function CodeScreen(props: ScreenProps) {
  const git = useGit();
  const path = codePath(props.route);
  return isFolderPath(path) ? (
    <Files {...props} git={git} />
  ) : (
    <OneFile key={path} {...props} git={git} path={path} />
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
