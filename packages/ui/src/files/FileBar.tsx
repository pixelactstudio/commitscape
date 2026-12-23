import { useQuery } from "@tanstack/react-query";
import { PageBar } from "../ds/frame/PageBar";
import { ViewTab } from "../ds/ViewTab";
import { useGit } from "../git/source";
import { codeLink, nameOf } from "../code/address";
import { storyQuery } from "../code/data";
import type { Go, Route } from "../route";

/** The head of one file's page: the way back to Files, the file, and its views. A phone draws its own. */
export function FileBar({ path, route, go }: { path: string; route: Route; go: Go }) {
  const git = useGit();
  const story = useQuery(storyQuery(git, path));
  const history = route.view === "history";
  return (
    <PageBar
      className="max-sm:hidden"
      title={nameOf(path)}
      crumb={{ page: "Files", href: git.href({ ...codeLink(route, ""), view: undefined }) }}
      tabs={
        <>
          <ViewTab label="Code" current={!history} onClick={() => go({ view: undefined }, true)} />
          <ViewTab
            label="History"
            count={story.data?.commits ?? null}
            current={history}
            onClick={() => go({ view: "history" }, true)}
          />
        </>
      }
    />
  );
}
