import { PgBoss } from "pg-boss";
import { DIGEST_QUEUE } from "./notices";

export const BUILD_QUEUE = "builds";
export const BUILD_LARGE_QUEUE = "builds-large";
export const SURVIVAL_QUEUE = "surviving-by-people";
export const PULLS_QUEUE = "pulls-by-repo";
export const ATLAS_QUEUE = "atlases";
export const GATHER_QUEUE = "gather-by-repo";
export const REPO_DIGEST_QUEUE = "repo-digests";

const QUEUES = [
  BUILD_QUEUE,
  BUILD_LARGE_QUEUE,
  SURVIVAL_QUEUE,
  PULLS_QUEUE,
  ATLAS_QUEUE,
  GATHER_QUEUE,
  REPO_DIGEST_QUEUE,
  DIGEST_QUEUE,
] as const;

export const WOKEN = { notifyPollingIntervalSeconds: 2 } as const;

export type BuildTrace = { sentryTrace: string; baggage: string };

export type BuildJob = {
  buildId: string;
  repoId?: string;
  attempt?: number;
  trace?: BuildTrace;
  queuedAt?: number;
  userId?: string;
  more?: number;
};

export type SurvivalJob = {
  repoId: string;
  reportKey: string;
  personIds: number[];
  attempt?: number;
  everyone?: boolean;
  full?: boolean;
};

export type PullsJob = { repoId: string; attempt?: number };

export type AtlasJob = { repoId: string; si: number; pack: string };

export type GatherJob = { repoId: string };

export const PRIORITY = { person: 10, seed: 0, lines: -10, rebuild: -20 } as const;

export const LONGEST_JOB_SECONDS = 24 * 3600;

export type Queue = {
  send(job: BuildJob, priority: number): Promise<void>;
  count?(job: SurvivalJob): Promise<void>;
  atlas?(job: AtlasJob): Promise<void>;
  gather?(job: GatherJob): Promise<void>;
  pulls?(job: PullsJob): Promise<void>;
};

export const buildKey = (job: BuildJob) => job.repoId ?? job.buildId;
export const survivalKey = (job: SurvivalJob) =>
  `${job.repoId}:${job.reportKey}:${job.everyone ? "*" : job.personIds.join(",")}`;

/** Starts pg-boss and creates the queues: a repository's Builds run one at a time, and a read of pull requests, a gather of a repository's Gathered Sections or a count of Surviving Lines waits at most once behind the same one running. A job sent wakes the workers of its queue through Postgres at once, and a queue older Builders made is switched over to that. A worker also runs maintenance and sets how long a Build may run. */
export async function startQueue(
  url: string,
  options: { worker: boolean; expireInSeconds?: number },
): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: url,
    max: options.worker ? 4 : 2,
    supervise: options.worker,
    schedule: options.worker,
    useListenNotify: options.worker,
  });
  boss.on("error", (e) => console.error("queue:", e));
  await boss.start();
  for (const name of [BUILD_QUEUE, BUILD_LARGE_QUEUE]) {
    await boss.createQueue(name, {
      policy: "singleton",
      retryLimit: 0,
      expireInSeconds: options.expireInSeconds ?? 3600,
      retentionSeconds: 7 * 24 * 3600,
    });
  }
  await boss.createQueue(PULLS_QUEUE, {
    policy: "stately",
    retryLimit: 0,
    expireInSeconds: 3600,
    retentionSeconds: 24 * 3600,
  });
  await boss.createQueue(SURVIVAL_QUEUE, {
    policy: "stately",
    retryLimit: 0,
    expireInSeconds: LONGEST_JOB_SECONDS,
    retentionSeconds: 24 * 3600,
  });
  await boss.createQueue(GATHER_QUEUE, {
    policy: "stately",
    retryLimit: 0,
    expireInSeconds: 1800,
    retentionSeconds: 24 * 3600,
  });
  await boss.createQueue(ATLAS_QUEUE, {
    policy: "stately",
    retryLimit: 1,
    expireInSeconds: 3600,
    retentionSeconds: 24 * 3600,
  });
  await boss.createQueue(REPO_DIGEST_QUEUE, {
    policy: "singleton",
    retryLimit: 0,
    expireInSeconds: 3600,
    retentionSeconds: 7 * 24 * 3600,
  });
  await boss.createQueue(DIGEST_QUEUE, {
    policy: "singleton",
    retryLimit: 0,
    expireInSeconds: 1800,
    retentionSeconds: 7 * 24 * 3600,
  });
  for (const queue of await boss.getQueues([...QUEUES]))
    if (!queue.notify) await boss.updateQueue(queue.name, { notify: true });
  if (options.worker && options.expireInSeconds) {
    for (const name of [BUILD_QUEUE, BUILD_LARGE_QUEUE])
      await boss.updateQueue(name, { expireInSeconds: options.expireInSeconds });
  }
  return boss;
}

/** The Build queue as the Site and the seeds send to it. */
export function bossQueue(boss: PgBoss): Queue {
  return {
    async send(job, priority) {
      await boss.send(
        BUILD_QUEUE,
        { queuedAt: Date.now(), ...job },
        { priority, singletonKey: buildKey(job) },
      );
    },
    async count(job) {
      await boss.send(SURVIVAL_QUEUE, job, { singletonKey: survivalKey(job) });
    },
    async atlas(job) {
      await boss.send(ATLAS_QUEUE, job, { singletonKey: job.pack });
    },
    async gather(job) {
      await boss.send(GATHER_QUEUE, job, { singletonKey: job.repoId });
    },
    async pulls(job) {
      await boss.send(PULLS_QUEUE, job, { singletonKey: job.repoId });
    },
  };
}

/** The states of the queued jobs that carry a Build, in either lane. */
export async function buildJobStates(boss: PgBoss, buildId: string): Promise<string[]> {
  const found = await Promise.all(
    [BUILD_QUEUE, BUILD_LARGE_QUEUE].map((name) =>
      boss.findJobs<BuildJob>(name, { data: { buildId } }),
    ),
  );
  return found.flat().map((j) => j.state);
}
