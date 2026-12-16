import { Eye, FileCode2, GitCommitHorizontal, GitPullRequest, Users } from "lucide-react";
import type { PathCount, WorkedWith } from "@commitscape/data";
import { grouped, many } from "../format";
import { PersonLink } from "../kit/link";
import { useGitOptional } from "../git/source";
import { Avatar, Badge, FileCell } from "../sheet/atoms";
import { Button } from "../sheet/controls";
import { Cell, Rows, SecHead, Tr } from "../sheet/layout";
import { SectionState } from "../sheet/states";
import * as to from "../to";

const FILES_SHOWN = 8;

/** Where a person's work is listed in full: their commits, and on the Site the pull requests they opened and reviewed. */
export function PersonLinks({ id, login }: { id: number; login: string | null }) {
  const git = useGitOptional();
  return (
    <>
      <Button variant="ghost" icon={GitCommitHorizontal} to={to.personCommits(id)}>
        Commits
      </Button>
      {git && login && (
        <>
          <Button variant="ghost" icon={GitPullRequest} to={to.pullsBy(login)}>
            Pull requests
          </Button>
          <Button variant="ghost" icon={Eye} to={to.reviewedBy(login)}>
            Reviews
          </Button>
        </>
      )}
    </>
  );
}

/** The files a person changed most in the Window, each a link to the file. */
export function TheirFiles({ work }: { work: readonly PathCount[] }) {
  const shown = work.slice(0, FILES_SHOWN);
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Their files" sub="The files they changed most in the Window." />
      {shown.length === 0 ? (
        <SectionState icon={FileCode2} title="No files in this Window" minHeight={140} />
      ) : (
        <Rows label="Their files">
          {shown.map((f) => (
            <Tr key={f.path} small>
              <Cell grow>
                <FileCell path={f.path} to={to.file(f.path)} />
              </Cell>
              <Cell w={72} num className="t-body text-ink-2">
                {grouped(f.commits)}
              </Cell>
            </Tr>
          ))}
        </Rows>
      )}
    </div>
  );
}

const WITH_SHOWN = 6;

/** Who works on the same files as a person: the owners of their five busiest files in the Window, added up, as the Person answer gives them. */
export function WorksWith({ people }: { people: readonly WorkedWith[] }) {
  const shown = people.slice(0, WITH_SHOWN);
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Works with" sub="Who else owns their busiest files." />
      {shown.length === 0 ? (
        <SectionState icon={Users} title="Nobody else owns their files" minHeight={140} />
      ) : (
        <Rows label="Works with">
          {shown.map((w) => (
            <Tr key={w.person.id} small>
              <Cell grow className="gap-2">
                <Avatar login={w.person.login} name={w.person.name} size={20} />
                <PersonLink id={w.person.id} className="truncate t-body text-ink">
                  {w.person.name}
                </PersonLink>
                {w.state && w.state !== "active" && (
                  <Badge tone={w.state}>{w.state === "gone" ? "Gone" : "Quiet"}</Badge>
                )}
              </Cell>
              <Cell w={72} num className="t-body text-ink-2">
                {many(w.files, "file", "files")}
              </Cell>
            </Tr>
          ))}
        </Rows>
      )}
    </div>
  );
}
