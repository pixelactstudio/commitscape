/** A repository that can be followed, as Home's choice lists it. */
export type Choosable = {
  id: string;
  owner: string;
  name: string;
  account: string;
  installed: boolean;
  state: "ready" | "reading" | "queued" | "unread" | "failed" | "gone";
  progress: number | null;
  days: number[] | null;
  yours: number[] | null;
  commits: number | null;
  yourCommits: number | null;
  followed: boolean;
};

export type ChoiceGroup = {
  key: string;
  title: string;
  note: string;
  kind: "account" | "own" | "elsewhere";
  repositories: Choosable[];
};

const most = (a: Choosable, b: Choosable) =>
  (b.yourCommits ?? 0) - (a.yourCommits ?? 0) ||
  (b.commits ?? 0) - (a.commits ?? 0) ||
  a.name.localeCompare(b.name);

const many = (n: number) => `${n} ${n === 1 ? "repository" : "repositories"}`;

/** The repositories by whose they are: accounts the GitHub App is added to, the person's own, then the rest. */
export function choiceGroups(all: readonly Choosable[], login: string | null): ChoiceGroup[] {
  const listed = all.filter((r) => r.state !== "gone");
  const me = login?.toLowerCase() ?? "";
  const accounts = new Set(
    listed.filter((r) => r.installed).map((r) => r.account.toLowerCase()),
  );
  accounts.delete(me);
  const theirs = [...accounts]
    .map((account) => listed.filter((r) => r.account.toLowerCase() === account))
    .map((repositories): ChoiceGroup => {
      const worked = repositories.filter((r) => (r.yourCommits ?? 0) > 0).length;
      const title = repositories[0]!.account;
      return {
        key: title.toLowerCase(),
        title,
        note:
          worked > 0 ? `you worked in ${worked} of its repositories` : many(repositories.length),
        kind: "account",
        repositories: repositories.sort(most),
      };
    })
    .sort((a, b) => most(a.repositories[0]!, b.repositories[0]!));
  const own = listed.filter((r) => r.account.toLowerCase() === me).sort(most);
  const elsewhere = listed
    .filter((r) => r.account.toLowerCase() !== me && !accounts.has(r.account.toLowerCase()))
    .sort(most);
  return [
    ...theirs,
    ...(own.length > 0
      ? [
          {
            key: "own",
            title: "Your own",
            note: many(own.length),
            kind: "own" as const,
            repositories: own,
          },
        ]
      : []),
    ...(elsewhere.length > 0
      ? [
          {
            key: "elsewhere",
            title: "Elsewhere",
            note: many(elsewhere.length),
            kind: "elsewhere" as const,
            repositories: elsewhere,
          },
        ]
      : []),
  ];
}

/** The rows shown before "Show the other …": the first ones, and every one that is chosen. */
export function shownChoices(
  groups: readonly ChoiceGroup[],
  chosen: ReadonlySet<string>,
  limit: number,
): { groups: ChoiceGroup[]; hidden: number } {
  let room = limit;
  let hidden = 0;
  const shown = groups.map((group) => {
    const repositories = group.repositories.filter((r) => {
      const keep = room > 0 || chosen.has(r.id);
      if (room > 0) room -= 1;
      if (!keep) hidden += 1;
      return keep;
    });
    return { ...group, repositories };
  });
  return { groups: shown.filter((g) => g.repositories.length > 0), hidden };
}
