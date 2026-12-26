import "@tanstack/react-start/server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  CATALOG,
  key,
  LIST_PARAMS,
  PRODUCT,
  type CatalogEntry,
  type Params,
} from "@commitscape/data";
import { z } from "zod";
import { catalog, csvOf, entryOf } from "./catalog";
import { codeLog, codeStory } from "./code";
import { commitDetail } from "./commit";
import { commitAskOf, reportCommitPage } from "./commits";
import { compareOf } from "./compare";
import { branchesOf } from "./git";
import { reasonOf, SiteError } from "./http";
import { issueDetail, issueStats, listIssues } from "./issues";
import { orgOf } from "./org";
import { fileReviewers, reviewedFiles } from "./review-comments";
import { readProfile, type ProfileViewer } from "./profiles";
import { pullCycle } from "./pull-cycle";
import { pullInsight } from "./pull-insight";
import { pullStats } from "./pull-stats";
import { listPulls, pullHeader } from "./pulls";
import { lookup, reportEntry, reportHead, type Deps, type Viewer } from "./repos";
import { standingsOf } from "./standings";
import { versusFullOf } from "./versus";
import { workOf } from "./work";

const SCREENS = {
  overview: "/api/overview",
  activity: "/api/activity",
  people: "/api/people",
  map: "/api/map",
} as const;
const WINDOWS = ["30d", "90d", "1y", "all"] as const;
const WINDOW = z
  .enum(WINDOWS)
  .default("all")
  .describe("The time range every number is computed over.");
const REPO = {
  owner: z.string().describe("The GitHub owner, like facebook."),
  repo: z.string().describe("The repository's name, like react."),
};

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
const failed = (e: unknown) => ({
  isError: true,
  content: [
    {
      type: "text" as const,
      text: JSON.stringify(
        e instanceof SiteError
          ? { error: e.message, reason: reasonOf(e), ...e.detail }
          : { error: "The Site could not answer.", reason: "failed" },
      ),
    },
  ],
});

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Whether a request carries the MCP token as a bearer token; never when the Site has none. */
export function mcpAllowed(request: Request, token: string | undefined): boolean {
  const sent = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  return !!token && !!sent && timingSafeEqual(digest(sent), digest(token));
}

async function answer(run: () => Promise<unknown>) {
  try {
    return text(await run());
  } catch (e) {
    return failed(e);
  }
}

const FORMAT = z
  .enum(["json", "csv"])
  .optional()
  .describe("csv sends the list named by list (else the first) as CSV, one row per item.");

async function answerAs(
  format: string | undefined,
  path: string,
  list: unknown,
  run: () => Promise<unknown>,
) {
  if (format !== "csv") return answer(run);
  try {
    const value = await run();
    const name = typeof list === "string" && list !== "" ? list : null;
    return { content: [{ type: "text" as const, text: csvOf(path, value, name) }] };
  } catch (e) {
    return failed(e);
  }
}

const NEEDS_PERSON =
  "This tool reads with your own GitHub token: send a personal API token, made on your account page.";

const COVERED = new Set([
  "/api/overview",
  "/api/activity",
  "/api/people",
  "/api/person",
  "/api/map",
  "/api/stats",
]);

const NAMES: Record<string, string> = {
  "/api/vitals": "read_vitals",
  "/api/risk": "read_risk",
  "/api/risk/trend": "read_risk_trend",
  "/api/risk/person": "read_if_person_left",
  "/api/risk/people": "read_if_people_left",
  "/api/files": "read_files",
  "/api/file": "read_file",
  "/api/codeowners": "read_codeowners",
  "/api/releases": "read_releases",
  "/api/release": "read_release",
  "/api/released": "released_in",
  "/api/deps": "read_dependencies",
  "/api/affiliation": "read_affiliation",
  "/api/responses": "read_responses",
};

/** The MCP tool name of a catalog answer: its own where it has one, else `read_` and its path. */
export const toolName = (path: string): string =>
  NAMES[path] ?? `read_${path.replace(/^\/api\//, "").replace(/[^a-z0-9]+/gi, "_")}`;

const LIST_ABOUT: Record<string, string> = {
  list: "Which of the answer's lists the paging params apply to; its first when left out.",
  top: "How many rows of the list to send, up to 1000.",
  offset: "How many rows of the list to skip.",
  sort: "The field to sort the list by, `-field` for descending; dotted for nested fields.",
  prefix: "Only rows whose path starts with this, like `src/`.",
  roles: "Only rows of these Roles: a comma list of code, test, docs, ci, dependencies, or all.",
  strength:
    "Only coupled pairs of these strengths: a comma list of strong, moderate, weak, or all.",
  family: "Only tags of this family, or all.",
  channel: "Only tags of this channel (stable, pre-release), or all.",
  line: "Only tags of this release line, like 19.1, or all.",
};

type Shape = Record<string, z.ZodType>;

function shapeOf(entry: CatalogEntry): Shape {
  const shape: Shape = { ...REPO };
  for (const p of entry.params) {
    if (p.name === "window") {
      shape.window = WINDOW;
      continue;
    }
    const base: z.ZodType =
      p.values.length > 0
        ? z.enum(p.values as [string, ...string[]])
        : z.union([z.string(), z.number()]);
    shape[p.name] = (p.required ? base : base.optional()).describe(p.about);
  }
  if (entry.lists.length > 0) {
    for (const name of LIST_PARAMS)
      if (!shape[name])
        shape[name] = z
          .union([z.string(), z.number()])
          .optional()
          .describe(LIST_ABOUT[name] ?? name);
    shape.format = FORMAT;
  }
  return shape;
}

function paramsOf(entry: CatalogEntry, args: Record<string, unknown>): Params {
  const params: Params = {};
  const names = [
    ...entry.params.map((p) => p.name),
    ...(entry.lists.length > 0 ? LIST_PARAMS : []),
  ];
  for (const name of names) {
    const v = args[name];
    if (v !== undefined && v !== null && v !== "") params[name] = String(v);
  }
  return params;
}

function describe(entry: CatalogEntry): string {
  const window = entry.window
    ? " Worked out over the Window asked (all of the history by default)."
    : " Worked out over the whole history up to the Report's last commit.";
  const lists =
    entry.lists.length > 0
      ? ` Its lists (${entry.lists.map((l) => l.name).join(", ")}) are paged with list, top, offset and sort; each says its total under lists.`
      : "";
  return `${entry.about}${window}${lists} Only repositories someone has read on the Site have a Report.`;
}

const tableAnswers = () => CATALOG.filter((e) => !COVERED.has(e.path));

const span = {
  window: z
    .enum(WINDOWS)
    .optional()
    .describe("The Window: the last 30 days, 90 days, year or all."),
  from: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .optional()
    .describe("Instead of a Window, the first day, in days since 1970-01-01."),
  to: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .optional()
    .describe("Instead of a Window, the last day, in days since 1970-01-01."),
};

/** The MCP server: Reports, Profiles, Standings, pull requests and branches as the Site keeps them, read as `viewer` may read them: a personal API token's person with their own GitHub token, or nobody signed in for the Site's own MCP token. It never starts a Build. */
export function mcpServer(
  deps: Deps,
  viewer: Viewer,
  reader: ProfileViewer = { ...viewer, login: async () => null },
): McpServer {
  const server = new McpServer({ name: PRODUCT, version: "1.2.0" });
  const person = async () => {
    if (!(await viewer.session()))
      throw new SiteError(401, NEEDS_PERSON, { reason: "personal_token" });
  };

  server.registerTool(
    "lookup_repository",
    {
      title: "Look up a repository",
      description:
        "GitHub's facts about a repository, whether commitscape has read its history (its Report), and the state of its last Build.",
      inputSchema: REPO,
    },
    ({ owner, repo }) =>
      answer(async () => {
        await person();
        return lookup(deps, viewer, owner, repo);
      }),
  );

  server.registerTool(
    "list_answers",
    {
      title: "List what a Report answers",
      description:
        "Every answer a repository's Report has: its path, what it holds, its params, whether it takes a Window, its lists and whether it comes as CSV. read_answer asks any of them.",
      inputSchema: {},
    },
    () => answer(async () => catalog()),
  );

  server.registerTool(
    "read_answer",
    {
      title: "Read any answer of a Report",
      description:
        "Any answer list_answers names, by its path and params, exactly as the Site's API gives it.",
      inputSchema: {
        ...REPO,
        path: z.string().describe("The answer's path from list_answers, like /api/risk."),
        params: z
          .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
          .optional()
          .describe("The answer's params, like { window: '1y', top: 100 }."),
        format: FORMAT,
      },
    },
    ({ owner, repo, path, params, format }) =>
      answerAs(format, path, params?.list, async () => {
        if (!entryOf(path))
          throw new SiteError(400, `No Report has an answer at ${path}. list_answers names them.`, {
            reason: "unknown_answer",
          });
        const asked: Params = {};
        for (const [k, v] of Object.entries(params ?? {})) asked[k] = String(v);
        return reportEntry(deps, viewer, owner, repo, key(path, asked));
      }),
  );

  server.registerTool(
    "read_report",
    {
      title: "Read a repository's Report",
      description:
        "One screen of a repository's Report: overview (its size, age, languages and who built it), activity (commits over time, rhythm), people (who worked on it) or map (the code by folder). Only repositories someone has read on the Site have a Report.",
      inputSchema: {
        ...REPO,
        screen: z.enum(["overview", "activity", "people", "map"]),
        window: WINDOW,
        path: z.string().optional().describe("For map: a folder to open, like src/."),
      },
    },
    ({ owner, repo, screen, window, path }) =>
      answer(async () => {
        const params = screen === "map" && path ? { window, path } : { window };
        const found = await reportEntry(deps, viewer, owner, repo, key(SCREENS[screen], params));
        if (found === null)
          throw new SiteError(
            404,
            "The Report was written without that; try the top level or another window.",
            { reason: "not_in_report" },
          );
        return found;
      }),
  );

  const repositoryPerson = {
    inputSchema: { ...REPO, id: z.number().int().nonnegative(), window: WINDOW },
  };
  const readRepositoryPerson = ({
    owner,
    repo,
    id,
    window,
  }: {
    owner: string;
    repo: string;
    id: number;
    window: (typeof WINDOWS)[number];
  }) =>
    answer(async () => {
      const found = await reportEntry(
        deps,
        viewer,
        owner,
        repo,
        key("/api/person", { window, id }),
      );
      if (found === null)
        throw new SiteError(
          404,
          "The Report holds profiles for the people who made most commits only.",
          { reason: "not_in_report" },
        );
      return found;
    });

  server.registerTool(
    "read_repository_person",
    {
      title: "Read a person in a repository",
      description:
        "One of the people who made most commits in a repository: when and what they work on there. Their id comes from read_report's people screen. read_profile reads a GitHub user across repositories.",
      ...repositoryPerson,
    },
    readRepositoryPerson,
  );

  server.registerTool(
    "read_person",
    {
      title: "Read a person in a repository (old name)",
      description: "The same as read_repository_person, under its old name for one more release.",
      ...repositoryPerson,
    },
    readRepositoryPerson,
  );

  server.registerTool(
    "report_summary",
    {
      title: "A Report's headline numbers",
      description:
        "When a repository's Report was built, its Windows, and its headline numbers: commits, people, Bus Factor, maintainers, lines of code.",
      inputSchema: REPO,
    },
    ({ owner, repo }) =>
      answer(async () => {
        const head = await reportHead(deps, viewer, owner, repo);
        return { builtAt: head.at, meta: head.index.meta, stats: head.index.stats };
      }),
  );

  for (const entry of tableAnswers()) {
    server.registerTool(
      toolName(entry.path),
      { title: entry.title, description: describe(entry), inputSchema: shapeOf(entry) },
      (args: Record<string, unknown>) =>
        answerAs(args.format as string | undefined, entry.path, args.list, async () => {
          const found = await reportEntry(
            deps,
            viewer,
            String(args.owner),
            String(args.repo),
            key(entry.path, paramsOf(entry, args)),
          );
          if (found === null)
            throw new SiteError(404, "The Report does not hold that answer.", {
              reason: "not_in_report",
            });
          return found;
        }),
    );
  }

  server.registerTool(
    "search_commits",
    {
      title: "Search a repository's commits",
      description:
        "A page of a Report's commits, newest first: by words in their messages, by a person's id, under a path, or between two times. Pass next as cursor for the following page.",
      inputSchema: {
        ...REPO,
        q: z.string().max(200).optional().describe("Words the commit's message holds."),
        person: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Only this person's commits, by their id from the people answer."),
        under: z
          .string()
          .max(1000)
          .optional()
          .describe("Only commits that changed a file under this path, like src/."),
        since: z
          .number()
          .int()
          .optional()
          .describe("Only commits at or after this time, in Unix seconds."),
        until: z
          .number()
          .int()
          .optional()
          .describe("Only commits at or before this time, in Unix seconds."),
        merges: z
          .union([z.literal(0), z.literal(1)])
          .optional()
          .describe("1 for merge commits only, 0 for none."),
        limit: z.number().int().min(1).max(100).optional().describe("How many commits, up to 100."),
        cursor: z.string().max(100).optional().describe("The next value of the page before."),
      },
    },
    ({ owner, repo, ...rest }) =>
      answer(async () => {
        const query = new URLSearchParams(
          Object.entries(rest).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
        );
        const found = await reportCommitPage(deps, viewer, owner, repo, commitAskOf(query));
        return found.page;
      }),
  );

  server.registerTool(
    "read_commit",
    {
      title: "Read one commit",
      description:
        "One commit of a Report by its hash or the start of one (7 characters or more): who made it, its kind, its lines, the files it changed with how each changed, the pull request it came from, the release it first shipped in, and the checks GitHub ran on its pull request's last commit.",
      inputSchema: {
        ...REPO,
        sha: z
          .string()
          .regex(/^[0-9a-fA-F]{7,64}$/)
          .describe("The commit's hash, or its first 7 characters or more."),
      },
    },
    ({ owner, repo, sha }) =>
      answer(() => commitDetail(deps, viewer, owner, repo, sha.toLowerCase())),
  );

  server.registerTool(
    "list_pull_requests",
    {
      title: "List a repository's pull requests",
      description:
        "A page of a repository's pull requests as the Site keeps them: filtered by state, author, reviewer, words, label, base branch, size, review and staleness, sorted, with counts per state.",
      inputSchema: {
        ...REPO,
        state: z.enum(["open", "merged", "closed", "all"]).optional(),
        author: z.string().max(60).optional().describe("The author's GitHub login."),
        reviewer: z
          .string()
          .max(60)
          .optional()
          .describe("Only pull requests this GitHub login reviewed."),
        q: z.string().max(200).optional().describe("Words in the title."),
        page: z.number().int().min(1).max(10_000).optional(),
        label: z.string().min(1).max(100).optional(),
        base: z.string().min(1).max(250).optional().describe("The branch it merges into."),
        draft: z.boolean().optional(),
        sort: z
          .enum(["created", "updated", "merged", "closed", "size", "oldest", "comments"])
          .optional(),
        size: z.enum(["xs", "s", "m", "l", "xl"]).optional(),
        review: z.enum(["none", "reviewed", "approved", "changes"]).optional(),
        stale: z
          .boolean()
          .optional()
          .describe("Only open pull requests nobody touched for a long while."),
        ...span,
      },
    },
    ({ owner, repo, ...ask }) => answer(() => listPulls(deps, viewer, owner, repo, ask)),
  );

  server.registerTool(
    "pull_request_stats",
    {
      title: "A repository's pull request numbers",
      description:
        "What a repository's pull requests add up to over the Window: opened, merged, how long merging and the first review took, the backlog, throughput, sizes and reviewer load.",
      inputSchema: { ...REPO, ...span },
    },
    ({ owner, repo, ...ask }) => answer(() => pullStats(deps, viewer, owner, repo, ask)),
  );

  server.registerTool(
    "pull_request_cycle",
    {
      title: "How long pull requests spend in each stage",
      description:
        "For the pull requests merged in the Window: the median time from the first commit's author date to opening, from opening to the first review, from the first review to the first approval, and from approval to merge, overall and per month merged. The first review is a person's, never a Bot's, and is counted over the pull requests opened in the Window, per month opened. Each stage counts only the pull requests with both of its ends (n); a stage with n 0 is unknown.",
      inputSchema: { ...REPO, ...span },
    },
    ({ owner, repo, ...ask }) => answer(() => pullCycle(deps, viewer, owner, repo, ask)),
  );

  server.registerTool(
    "pull_request_insight",
    {
      title: "Who holds a pull request's files",
      description:
        "For one pull request: who holds the files it changes, the files that usually change with them but are not in it, and the commits that name it.",
      inputSchema: { ...REPO, number: z.number().int().min(1) },
    },
    ({ owner, repo, number }) => answer(() => pullInsight(deps, viewer, owner, repo, number)),
  );

  server.registerTool(
    "read_pull_request",
    {
      title: "Read one pull request",
      description:
        "One pull request as the Site keeps it: its state, author, branches, lines, labels, each reviewer's reviews, the issues it says it closes and the checks on its last commit.",
      inputSchema: { ...REPO, number: z.number().int().min(1) },
    },
    ({ owner, repo, number }) => answer(() => pullHeader(deps, viewer, owner, repo, number)),
  );

  server.registerTool(
    "list_issues",
    {
      title: "List a repository's issues",
      description:
        "A page of a repository's issues as the Site keeps them, newest first: open ones whenever opened, closed ones closed in the Window, filtered by state, author, label and words or a number, each with the pull requests that say they close it.",
      inputSchema: {
        ...REPO,
        state: z.enum(["open", "closed", "all"]).optional(),
        author: z.string().max(60).optional().describe("The author's GitHub login."),
        label: z.string().min(1).max(100).optional(),
        q: z.string().max(200).optional().describe("Words in the title, or #number."),
        page: z.number().int().min(1).max(10_000).optional(),
        ...span,
      },
    },
    ({ owner, repo, ...ask }) => answer(() => listIssues(deps, viewer, owner, repo, ask)),
  );

  server.registerTool(
    "issue_stats",
    {
      title: "A repository's issue numbers",
      description:
        "What a repository's issues add up to over the Window: opened and closed, open now, each week's or month's opened and closed with the backlog open at its end, and the people who opened the most, with how many issues their merged pull requests closed.",
      inputSchema: { ...REPO, ...span },
    },
    ({ owner, repo, ...ask }) => answer(() => issueStats(deps, viewer, owner, repo, ask)),
  );

  server.registerTool(
    "read_issue",
    {
      title: "Read one issue",
      description:
        "One issue: its state, author, labels and dates, the pull requests that say they close it, and the merge commit of the first merged one with the files it changed and the release it first shipped in.",
      inputSchema: { ...REPO, number: z.number().int().min(1) },
    },
    ({ owner, repo, number }) => answer(() => issueDetail(deps, viewer, owner, repo, number)),
  );

  server.registerTool(
    "file_reviewers",
    {
      title: "Who reviews a file",
      description:
        "The people who left review comments on a file, or on any file under a folder ending in /, over the last year: how many comments, on how many pull requests, and when last. A pull request's author on their own is left out, and bots too.",
      inputSchema: {
        ...REPO,
        path: z.string().min(1).max(1000).describe("A file's path, or a folder's ending in /."),
      },
    },
    ({ owner, repo, path }) => answer(() => fileReviewers(deps, viewer, owner, repo, path)),
  );

  server.registerTool(
    "reviewed_files",
    {
      title: "The files a person reviews",
      description:
        "The files a GitHub login left review comments on over the last year, on other people's pull requests, the most first.",
      inputSchema: { ...REPO, login: z.string().min(1).max(60).describe("A GitHub login.") },
    },
    ({ owner, repo, login }) => answer(() => reviewedFiles(deps, viewer, owner, repo, login)),
  );

  server.registerTool(
    "list_branches",
    {
      title: "List a repository's branches",
      description:
        "A repository's branches as its last Build read them: each with how far it is ahead of and behind the default branch, its last commit and who made it.",
      inputSchema: REPO,
    },
    ({ owner, repo }) =>
      answer(async () => ({
        ...(await branchesOf(deps, viewer, owner, repo)),
        commitSets: undefined,
      })),
  );

  server.registerTool(
    "compare_repositories",
    {
      title: "Compare repositories",
      description:
        "Two to four repositories side by side: what the Site knows of each, its Vitals and its headline numbers, where it has a Report the viewer may read.",
      inputSchema: {
        repos: z
          .array(z.string().regex(/^[^/\s]{1,100}\/[^/\s]{1,100}$/))
          .min(2)
          .max(4)
          .describe("The repositories, each as owner/name."),
      },
    },
    ({ repos }) =>
      answer(async () => {
        const found = await compareOf(deps, viewer, repos);
        return Promise.all(
          found.map(async (l) => {
            if (!l.report) return { lookup: l, vitals: null, stats: null };
            const [vitals, head] = await Promise.all([
              reportEntry(deps, viewer, l.owner, l.name, key("/api/vitals", {}), false).catch(
                () => null,
              ),
              reportHead(deps, viewer, l.owner, l.name).catch(() => null),
            ]);
            return { lookup: l, vitals, stats: head?.index.stats ?? null };
          }),
        );
      }),
  );

  server.registerTool(
    "read_org",
    {
      title: "Read an organisation",
      description:
        "An organisation's or user's repositories as the person's own GitHub token lists them, each with its Vitals and people of the last 90 days where commitscape has a Report they may read. Needs a personal API token.",
      inputSchema: {
        owner: z
          .string()
          .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/)
          .describe("The GitHub organisation or user, like facebook."),
      },
    },
    ({ owner }) => answer(() => orgOf(deps, viewer, owner)),
  );

  server.registerTool(
    "read_profile",
    {
      title: "Read a person's Profile",
      description:
        "A GitHub user's Profile: pull requests opened and merged, reviews given, commits, lines in merged pull requests, active days, streaks, the repositories their work is in, languages by year, and who they review with. Public work only. With the Site's MCP token it is the copy commitscape last read; with a personal API token a copy older than a day is read again with that person's own GitHub token. Someone who chose to stay out of comparisons is refused.",
      inputSchema: { login: z.string().describe("The GitHub login, like gaearon.") },
    },
    ({ login }) =>
      answer(async () => {
        const p = await readProfile(deps, { ...reader, login: async () => null }, login, true);
        return {
          identity: p.identity,
          totals: p.totals,
          years: p.years,
          repositories: p.repositories.slice(0, 50),
          partners: p.partners,
          read: { at: p.fetchedAt, ...p.read },
        };
      }),
  );

  server.registerTool(
    "read_standings",
    {
      title: "Read a repository's Standings",
      description:
        "Where each person stands in a repository commitscape has read, view by view and never combined: lines of theirs still at its head (Surviving Lines), pull requests merged, pull requests reviewed, lines added, commits. People who chose to stay out are left out. Each person's `statuses` says for each view whether it was read, is being read, was not read yet or is too big to count, so a missing number is never taken for zero.",
      inputSchema: REPO,
    },
    ({ owner, repo }) =>
      answer(() => standingsOf(deps, { ...viewer, login: async () => null }, owner, repo)),
  );

  server.registerTool(
    "compare_people",
    {
      title: "Compare two people",
      description:
        "Two GitHub users side by side, view by view, each view with its winner and never an overall one: Surviving Lines, pull requests merged, reviews, commits, lines added, active days, longest streak and time to merge; with the public repositories both work in. Someone who chose to stay out of comparisons is refused. Needs a personal API token.",
      inputSchema: {
        a: z.string().min(1).max(39).describe("The first GitHub login, like gaearon."),
        b: z.string().min(1).max(39).describe("The second GitHub login, like sophiebits."),
      },
    },
    ({ a, b }) =>
      answer(async () => {
        await person();
        const v = await versusFullOf(deps, a, b, { ...reader, login: async () => null });
        return { a: v.a, b: v.b, rows: v.rows, shared: v.shared, between: v.between };
      }),
  );

  server.registerTool(
    "read_proof_of_work",
    {
      title: "Read a person's Proof of Work",
      description:
        "Everything a GitHub user shipped in a period: their merged pull requests and commits, by repository, with totals. Your own private work shows only to you. Read with your own GitHub token. Needs a personal API token.",
      inputSchema: {
        login: z.string().min(1).max(39).describe("The GitHub login, like gaearon."),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe("The period's first day, like 2026-01-01."),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe("The period's last day, like 2026-03-31."),
        filter: z
          .string()
          .max(140)
          .optional()
          .describe(
            "Only work in an organisation, like acme, or one repository, like acme/rocket.",
          ),
      },
    },
    ({ login, from, to, filter }) =>
      answer(async () => {
        await person();
        return workOf(deps, reader, login, { from, to, filter: filter ?? null });
      }),
  );

  server.registerTool(
    "read_file_story",
    {
      title: "Read a file's story",
      description:
        "A file's or folder's story at the Report's head: its lines, who owns it, how often and how lately it changed, the files that change with it and the other paths it had. Needs a personal API token.",
      inputSchema: {
        ...REPO,
        path: z.string().max(1000).describe("The file or folder, like src/index.ts, or / for all."),
      },
    },
    ({ owner, repo, path }) =>
      answer(async () => {
        await person();
        return codeStory(deps, viewer, owner, repo, path);
      }),
  );

  server.registerTool(
    "read_file_history",
    {
      title: "Read a file's history",
      description:
        "One page of the commits that touched a file or folder at the Report's head, newest first, merges left out: each with its lines there, its kind and the pull request it names. Needs a personal API token.",
      inputSchema: {
        ...REPO,
        path: z.string().max(1000).describe("The file or folder, like src/index.ts."),
        page: z.number().int().min(1).max(100_000).default(1).describe("The page, from 1."),
      },
    },
    ({ owner, repo, path, page }) =>
      answer(async () => {
        await person();
        return codeLog(deps, viewer, owner, repo, path, page);
      }),
  );

  return server;
}
