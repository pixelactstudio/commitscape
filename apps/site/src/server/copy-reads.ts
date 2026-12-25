import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
import {
  askedName,
  askOf,
  isGatheredPath,
  isShaPrefix,
  key as keyOf,
  limited,
  NOT_IN_REPORT,
  pullOf,
  type CodePull,
  type CommitDetail,
  type PullState,
  type Released,
} from "@commitscape/data";
import { copyPack, readBlobs, repoId, schema, sha256, type CopyRow } from "@commitscape/server";
import { AGES_PATH } from "./ages";
import { isKept, isRange, keptText, type askedKey } from "./answers";
import { missingReason } from "./catalog";
import type { CommitAsk } from "./commits";
import {
  bodyOf,
  finishPart,
  gone,
  within,
  type CopiedPull,
  type ReportBody,
} from "./copies";
import { DIGEST_PATH } from "./digest";
import { NoPack } from "./engine-service";
import { SiteError } from "./http";
import { allow, RANGE_LIMIT, type Limit } from "./limits";
import { OWNERS_COMPARE, OWNERS_FILE, withOwnersText } from "./owners-file";
import { jsonOf, pack as packText, packed, type Packed } from "./packed";
import { PLACES_PATH } from "./places";
import { JOINED_PATHS, pullAsked, pullUrl, withGitHub, type Hosted } from "./releases";
import { questionOf, VITALS_PATH, withArchived, type Deps } from "./repos";
import { storedAtlas, type AtlasPart } from "./universe";

const { repositories } = schema;

export const COPY_READ_LIMIT: Limit = { action: "copy-read", max: 1200, seconds: 3600 };

export const NOT_IN_COPY =
  "This was not kept with this link. Sign in with GitHub to ask the Report itself.";

const MANY_READS =
  "This address has asked many different questions of shared links this hour. Try again later.";

const FOREVER = 100_000;

type Reading = { row: CopyRow; body: ReportBody; pack: string; si: number };

export type CopySent<T> = { value: T | null; etag: string };

const matches = (seen: string | null | undefined, etag: string) =>
  !!seen && seen.split(",").some((t) => t.trim().replace(/^W\//, "") === etag);

const notKept = () => new SiteError(404, NOT_IN_COPY, { reason: "not_in_copy" });

/** One answer from one part of an open Copy of a Report or comparison: worked out from the pack and the answers it was made with, never from the repository as it is now, and not sent when the Copy ended meanwhile. No value when `seen` is its ETag already. */
function reading<T>(
  deps: Deps,
  id: string,
  part: number,
  question: string,
  seen: string | null | undefined,
  read: (r: Reading) => Promise<T>,
): Promise<CopySent<T>> {
  return within(deps, id, async ({ row }) => {
    if (row.kind !== "report" && row.kind !== "compare") throw gone();
    const body = await bodyOf<ReportBody>(deps, row, part);
    const held = await copyPack(deps.db, id, part);
    if (!held) throw gone();
    const etag = `"${sha256(`${id}\n${part}\n${question}`).slice(0, 32)}"`;
    if (matches(seen, etag)) return { value: null, etag };
    try {
      return { value: await read({ row, body, pack: held.pack, si: held.si }), etag };
    } catch (e) {
      if (e instanceof NoPack) throw gone();
      throw e;
    }
  });
}

/** Works something out of a pack once and keeps it packed; what was not asked before counts against the address's limit. */
async function fromPack(
  deps: Deps,
  address: string,
  key: string,
  make: () => Promise<string | null>,
  range = false,
): Promise<Packed | null> {
  if (!isKept(key)) {
    if (!(await allow(deps.db, COPY_READ_LIMIT, address))) throw new SiteError(429, MANY_READS);
    if (range && !(await allow(deps.db, RANGE_LIMIT, address)))
      throw new SiteError(429, MANY_READS);
  }
  return keptText(key, make, 5, "copy");
}

const isAsked = (o: Record<string, unknown>, key: string) => Object.hasOwn(o, key);

const byNumber = new WeakMap<CopiedPull[], Map<number, CopiedPull>>();

function pullsOf(b: ReportBody): Map<number, CopiedPull> {
  let found = byNumber.get(b.pulls);
  if (!found) byNumber.set(b.pulls, (found = new Map(b.pulls.map((p) => [p.number, p]))));
  return found;
}

/** What GitHub knew of a Copy's releases and pull requests when it was made. */
function hostedOf(b: ReportBody): Hosted {
  return {
    owner: b.owner,
    name: b.name,
    releasesReadAt: b.releasesReadAt,
    releases: async (tags) =>
      new Map(Object.entries(b.releases).filter(([tag]) => tags === null || tags.includes(tag))),
    pulls: async (numbers) =>
      new Map(
        numbers.flatMap((n) => {
          const p = pullsOf(b).get(n);
          if (!p) return [];
          const { commit: _, ...named } = p;
          return [[n, { ...named, url: pullUrl(b, n) }]];
        }),
      ),
    mergedAs: async (n) => pullsOf(b).get(n)?.commit ?? null,
  };
}

type Asked = ReturnType<typeof askedKey>;

function engineAnswer(deps: Deps, address: string, r: Reading, asked: Asked) {
  return fromPack(
    deps,
    address,
    `${r.pack}#${asked.key}`,
    () => deps.engine.answerText(r.pack, asked.path, asked.params),
    isRange(asked.params),
  );
}

async function answerOf(
  deps: Deps,
  address: string,
  r: Reading,
  given: Asked,
): Promise<Packed | null> {
  const { answers } = r.body;
  const sent = (value: unknown) => packed(packText(JSON.stringify(value)));
  if (given.path === DIGEST_PATH || given.path === PLACES_PATH || isGatheredPath(given.path)) {
    const key = `${given.path}?`;
    const value = isAsked(answers, key) ? answers[key] : undefined;
    if (value === undefined) throw notKept();
    const { from } = value as { from?: unknown };
    if (given.path === DIGEST_PATH && ![undefined, "", String(from)].includes(askedWeek(given)))
      throw notKept();
    return sent(limited(given.path, askOf(given.params), value));
  }
  if (given.path === AGES_PATH && isAsked(answers, `${AGES_PATH}?`))
    return sent(answers[`${AGES_PATH}?`]);
  if (given.path === OWNERS_COMPARE)
    return engineAnswer(deps, address, r, withOwnersText(given, answers[OWNERS_FILE] ?? null));
  if (given.path === VITALS_PATH && r.body.facts?.archived) {
    const vitals = await engineAnswer(deps, address, r, given);
    return vitals && sent(withArchived(r.body.facts, await jsonOf(vitals)));
  }
  if (!JOINED_PATHS.includes(given.path)) return engineAnswer(deps, address, r, given);
  const hosted = hostedOf(r.body);
  const params = await pullAsked(hosted, given.path, given.params);
  if (params === null) return null;
  const asked =
    params === given.params ? given : { path: given.path, params, key: keyOf(given.path, params) };
  const made = await engineAnswer(deps, address, r, asked);
  if (!made) return null;
  return sent(await withGitHub(hosted, given.path, given.params, await jsonOf(made)));
}

const askedWeek = (asked: Asked): string | undefined => {
  const from = asked.params.from;
  return from === undefined || from === null ? undefined : String(from);
};

/** One answer of a Copy's Report, in any Window or range of whole days, as JSON packed to send. */
export async function copyAnswer(
  deps: Deps,
  address: string,
  id: string,
  part: number,
  key: string,
  seen?: string | null,
): Promise<CopySent<Packed>> {
  const asked = questionOf(key);
  return reading(deps, id, part, `answer\n${asked.key}`, seen, async (r) => {
    const found = await answerOf(deps, address, r, asked);
    if (!found) throw new SiteError(404, NOT_IN_REPORT, { reason: missingReason(asked.path) });
    return found;
  });
}

const commitLink = (b: ReportBody) => `https://github.com/${b.owner}/${b.name}/commit/`;

/** One page of a Copy's commits, found and written out by the engine service from the pack alone. */
export async function copyCommits(
  deps: Deps,
  address: string,
  id: string,
  part: number,
  ask: CommitAsk,
  seen?: string | null,
): Promise<CopySent<Packed>> {
  const { at: _, under, cursor, ...query } = ask;
  const question = JSON.stringify([under ?? null, cursor ?? null, askedName("q", query)]);
  return reading(deps, id, part, `commits\n${question}`, seen, async (r) => {
    const found = await fromPack(deps, address, `${r.pack}#copy-commits:${question}`, async () =>
      JSON.stringify({
        ...(await deps.engine.commitPage(r.pack, under, query, cursor)),
        link: commitLink(r.body),
      }),
    );
    if (!found) throw notKept();
    return found;
  });
}

/** One part of the Atlas a Copy's pack was published with. */
export async function copyAtlas(
  deps: Deps,
  id: string,
  part: number,
  file: AtlasPart,
  seen?: string | null,
) {
  return reading(deps, id, part, `atlas\n${file}`, seen, async (r) => {
    const stored = await storedAtlas(deps.storage, r.si, r.pack);
    if (!stored) throw notKept();
    return stored[file];
  });
}

const STATES: Record<string, PullState> = { open: "open", merged: "merged", closed: "closed" };

const codePull = (p: CopiedPull): CodePull => ({
  number: p.number,
  title: p.title,
  state: STATES[p.state] ?? null,
});

async function commitOf(
  deps: Deps,
  address: string,
  r: Reading,
  sha: string,
): Promise<CommitDetail> {
  if (!isShaPrefix(sha)) throw new SiteError(400, "That is not a commit.");
  const { commit, ambiguous } = await deps.engine.commit(r.pack, sha.toLowerCase());
  if (ambiguous)
    throw new SiteError(400, `More than one commit starts with ${sha}. Give more of its hash.`);
  if (!commit) throw new SiteError(404, `No commit ${sha} in this repository's history.`);
  const named = pullOf(commit.subject);
  const pull =
    r.body.pulls.find((p) => p.commit === commit.sha) ??
    (named === null ? undefined : pullsOf(r.body).get(named));
  const released = await engineAnswer(
    deps,
    address,
    r,
    questionOf(keyOf("/api/released", { sha: commit.sha })),
  ).catch(() => null);
  const shipped = released ? ((await jsonOf(released)) as Partial<Released>) : null;
  return {
    ...commit,
    pull: pull
      ? codePull(pull)
      : named === null
        ? null
        : { number: named, title: null, state: null },
    released: shipped?.stable?.name ?? shipped?.any?.name ?? null,
    link: `${commitLink(r.body)}${commit.sha}`,
    checks: null,
  };
}

const checkedPath = (ask: unknown): string => {
  if (typeof ask !== "string" || ask.length > 1000 || ask.includes("\0"))
    throw new SiteError(400, "That is not a path.");
  return ask === "/" ? "" : ask;
};

type Log = { path: string; page: number };

const logOf = (ask: unknown): Log => {
  const { path, page } = (ask ?? {}) as Partial<Log>;
  if (!Number.isInteger(page) || (page ?? 0) < 1 || (page ?? 0) > FOREVER)
    throw new SiteError(400, "That is not a page.");
  return { path: checkedPath(path), page: page as number };
};

async function treeOf(deps: Deps, r: Reading): Promise<string | null> {
  const { git, owner, name, head } = r.body;
  if (!git) return null;
  const row = repoId(owner, name) ?? "";
  const [same] = await deps.db
    .select({ id: repositories.id })
    .from(repositories)
    .where(and(eq(repositories.id, row), eq(repositories.indexId, r.si)));
  const blobs = same ? await readBlobs(deps.db, same.id) : new Map();
  return deps.engine.treeText(r.pack, Object.fromEntries(blobs), {
    builtAt: git.builtAt,
    head: head ?? git.head,
    branch: git.branch,
    raw: null,
  });
}

async function gathered(
  deps: Deps,
  address: string,
  r: Reading,
  part: number,
): Promise<ReportBody> {
  if (!r.body.pending) return r.body;
  const anyone = {
    address,
    sameOrigin: true,
    session: async () => null,
    token: async () => null,
  };
  await finishPart(deps, anyone, r.row.id, part);
  return bodyOf<ReportBody>(deps, r.row, part);
}

/** What a Copy answers about its files, branches, commits and pull requests: what the pack knows is worked out from it, everything else is what was kept when the Copy was made, and nothing else is answered. */
export async function copyGit(
  deps: Deps,
  address: string,
  id: string,
  part: number,
  name: string,
  ask: unknown,
  seen?: string | null,
): Promise<CopySent<Packed>> {
  const question = askedName(name, ask);
  return reading(deps, id, part, `git\n${question}`, seen, async (r) => {
    const { engine } = deps;
    const work = (make: () => Promise<unknown>) =>
      fromPack(deps, address, `${r.pack}#copy-git:${r.row.id}:${part}:${question}`, async () => {
        const made = await make();
        return made === null ? null : typeof made === "string" ? made : JSON.stringify(made);
      });
    const found = await (() => {
      switch (name) {
        case "tree":
          return work(() => treeOf(deps, r));
        case "coupling":
          return work(() => engine.couplingText(r.pack));
        case "history":
          return work(() => engine.pathHistory(r.pack, checkedPath(ask)));
        case "last":
          return work(() => engine.folderLast(r.pack, checkedPath(ask)));
        case "story":
          return work(async () => ({
            ...(await engine.story(r.pack, checkedPath(ask))),
            head: r.body.head ?? r.body.git?.head ?? "",
            raw: null,
          }));
        case "log": {
          const { path, page } = logOf(ask);
          return work(async () => {
            const log = await engine.codeLog(r.pack, path, page);
            const pulls = pullsOf(r.body);
            return {
              ...log,
              commits: log.commits.map((c) => {
                const p = c.pull && pulls.get(c.pull.number);
                return p ? { ...c, pull: codePull(p) } : c;
              }),
            };
          });
        }
        case "commit":
          return work(() => commitOf(deps, address, r, typeof ask === "string" ? ask : ""));
        default:
          return gathered(deps, address, r, part).then(({ asked }) =>
            isAsked(asked, question) ? packed(packText(JSON.stringify(asked[question]))) : null,
          );
      }
    })();
    if (!found) throw notKept();
    return found;
  });
}
