import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Db } from "./db/client";
import { builds, personSettings, repositories, user, type DigestChoice } from "./db/schema";

export const DIGEST_QUEUE = "needs-you-digests";

export type DigestJob = { cadence: Exclude<DigestChoice, "off"> };

const PERIOD: Record<DigestJob["cadence"], number> = { daily: 86_400, weekly: 7 * 86_400 };

const SLACK = 3600;

const NOREPLY = /@users\.noreply\.github\.com$/i;

export type Recipient = { userId: string; email: string; login: string | null };

export type Notice = { to: Recipient; subject: string; text: string };

export type Sender = (notice: Notice) => Promise<void>;

/** The people whose digest of what needs them is due: they chose this cadence, have an address mail can reach, and were last sent one at least a period ago. */
export async function digestsDue(
  db: Db,
  cadence: DigestJob["cadence"],
  at: number,
): Promise<Recipient[]> {
  const rows = await db
    .select({ userId: user.id, email: user.email, login: user.login })
    .from(personSettings)
    .innerJoin(user, eq(user.id, personSettings.userId))
    .where(
      and(
        eq(personSettings.digest, cadence),
        or(
          isNull(personSettings.digestSentAt),
          lt(personSettings.digestSentAt, at - PERIOD[cadence] + SLACK),
        ),
      ),
    );
  return rows.filter((r) => !NOREPLY.test(r.email));
}

/** Sends the digests that are due through `send` and notes each one sent; the list itself is Home's Needs you on the Site, so the stub says only where to read it. */
export async function sendDigests(
  db: Db,
  job: DigestJob,
  at: number,
  send: Sender,
): Promise<number> {
  const due = await digestsDue(db, job.cadence, at);
  for (const to of due) {
    await send({
      to,
      subject: "What needs you on commitscape",
      text: "Review requests, vulnerable dependencies and Hotspots without an owner wait on Home.",
    });
    await db
      .update(personSettings)
      .set({ digestSentAt: at })
      .where(eq(personSettings.userId, to.userId));
  }
  return due.length;
}

/** What to tell the person who started a Build when it ends, or null when they did not ask to be told, it has not ended, or mail cannot reach them. */
export async function buildNotice(db: Db, buildId: string, userId: string): Promise<Notice | null> {
  const [row] = await db
    .select({
      state: builds.state,
      repoId: builds.repoId,
      owner: repositories.owner,
      name: repositories.name,
      wants: personSettings.buildDone,
      email: user.email,
      login: user.login,
    })
    .from(builds)
    .innerJoin(repositories, eq(repositories.id, builds.repoId))
    .innerJoin(personSettings, eq(personSettings.userId, userId))
    .innerJoin(user, eq(user.id, userId))
    .where(eq(builds.id, buildId));
  if (!row?.wants || NOREPLY.test(row.email)) return null;
  if (row.state !== "done" && row.state !== "failed") return null;
  const repo = `${row.owner}/${row.name}`;
  const failed = row.state === "failed";
  return {
    to: { userId, email: row.email, login: row.login },
    subject: failed ? `The Build of ${repo} failed` : `The Report of ${repo} is ready`,
    text: failed ? `commitscape could not build ${repo}.` : `Its Report is ready to read.`,
  };
}

/** A sender that only writes what it would send to the log, until mail is set up. */
export function loggingSender(log: (line: string) => void): Sender {
  return async (n) => log(`notice to ${n.to.login ?? n.to.userId}: ${n.subject}`);
}
