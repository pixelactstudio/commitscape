import { useQueries, useQuery } from "@tanstack/react-query";
import { Eye, FileCode2, GitCommitHorizontal, GitPullRequest, Users } from "lucide-react";
import type {
  File as FileData,
  FileOwner,
  Params,
  PathCount,
  PersonRef,
  Presence,
} from "@commitscape/data";
import { dataQuery, useSource } from "../data";
import { grouped, many } from "../format";
import { PersonLink } from "../kit/link";
import { gitKey, useGitOptional } from "../git/source";
import { Avatar, Badge, FileCell } from "../sheet/atoms";
import { Button } from "../sheet/controls";
import { Cell, Rows, SecHead, Tr } from "../sheet/layout";
import { SectionState, SkelRows } from "../sheet/states";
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

const FILES_ASKED = 5;
const WITH_SHOWN = 6;

export type WorkedWith = {
  person: PersonRef;
  files: number;
  commits: number;
  state: Presence | null;
};

/** The people who also own a person's files, by how many of those files they share and then by their commits in them; the person themself left out. */
export function worksWith(self: number, owners: readonly (readonly FileOwner[])[]): WorkedWith[] {
  const by = new Map<number, WorkedWith>();
  for (const list of owners)
    for (const o of list) {
      if (o.person.id === self) continue;
      const had = by.get(o.person.id);
      if (had) {
        had.files += 1;
        had.commits += o.commits;
      } else {
        by.set(o.person.id, { person: o.person, files: 1, commits: o.commits, state: o.state });
      }
    }
  return [...by.values()].sort(
    (a, b) =>
      b.files - a.files || b.commits - a.commits || a.person.name.localeCompare(b.person.name),
  );
}

/** Who works on the same files as a person: the owners of their five busiest files in the Window, added up. */
export function WorksWith({
  self,
  work,
  params,
}: {
  self: number;
  work: readonly PathCount[];
  params: Params;
}) {
  const source = useSource();
  const paths = work.slice(0, FILES_ASKED).map((f) => f.path);
  const answers = useQueries({
    queries: paths.map((path) =>
      dataQuery<FileData>(source, "/api/file", { ...params, path, list: "owners", top: 10 }),
    ),
  });
  const loading = answers.some((a) => a.isPending);
  const owners = answers.map((a) => a.data?.data?.owners ?? []);
  const people = worksWith(self, owners).slice(0, WITH_SHOWN);
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Works with"
        sub={`Who else owns their ${many(paths.length, "busiest file", "busiest files")}.`}
      />
      {loading ? (
        <SkelRows n={4} />
      ) : people.length === 0 ? (
        <SectionState icon={Users} title="Nobody else owns their files" minHeight={140} />
      ) : (
        <Rows label="Works with">
          {people.map((w) => (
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

/** The files a person left review comments on over the last year, on other people's pull requests; on the Site only. */
export function FilesTheyReview({ login }: { login: string | null }) {
  const git = useGitOptional();
  const asked = useQuery({
    queryKey: git ? gitKey(git, "reviewed-files", login ?? "") : ["reviewed-files", login],
    queryFn: () =>
      git?.reviewedFiles && login
        ? git.reviewedFiles(login)
        : Promise.reject(new Error("Not kept.")),
    enabled: !!git?.reviewedFiles && !!login,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  if (!git?.reviewedFiles || !login) return null;
  const found = asked.data;
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Files they review"
        sub="Files they left review comments on in the last year, on other people's pull requests."
      />
      {!found ? (
        <SkelRows n={4} avatar={false} />
      ) : found.files.length === 0 ? (
        <SectionState
          icon={FileCode2}
          title={
            found.read ? "No review comments in the last year" : "Review comments not read yet"
          }
          minHeight={120}
        />
      ) : (
        <Rows label="Files they review">
          {found.files.slice(0, FILES_SHOWN).map((f) => (
            <Tr key={f.path} small>
              <Cell grow>
                <FileCell path={f.path} to={to.file(f.path)} />
              </Cell>
              <Cell w={96} num className="t-body text-ink-2">
                {many(f.comments, "comment", "comments")}
              </Cell>
            </Tr>
          ))}
        </Rows>
      )}
    </div>
  );
}
