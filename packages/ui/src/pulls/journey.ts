import { pullSizeOf, type PullHeader, type PullLive, type PullWaits } from "@commitscape/data";
import type { StepState } from "../ds/Step";
import { checksOf } from "./board";
import { usualWait } from "./cycle";
import { ago, atMost, briefly, capital, lasted, took } from "./time";

export type JourneyStep = { key: string; state: StepState; title: string; when: string };

export type Journey = {
  title: string;
  note: string;
  short: { title: string; note: string };
  steps: JourneyStep[];
};

const checksRan = (live: PullLive | null | undefined): number | null => {
  const runs = (live?.runs ?? []).filter((r) => r.startedAt !== null && r.finishedAt !== null);
  if (runs.length === 0) return null;
  return (
    Math.max(...runs.map((r) => r.finishedAt as number)) -
    Math.min(...runs.map((r) => r.startedAt as number))
  );
};

function checksWhen(ran: number | null, usual: number | null, running: boolean): string {
  if (running && usual !== null) return `Usually ${lasted(usual)}`;
  if (ran === null) return "On its last commit";
  if (usual === null) return lasted(ran);
  const [n, unit] = lasted(usual).split(" ");
  return `${lasted(ran)}, usually ${lasted(ran).endsWith(` ${unit}`) ? n : lasted(usual)}`;
}

/** The checks of one pull request: as GitHub says now, else as they were last read. */
export const checksNow = (h: PullHeader, live: PullLive | null | undefined) =>
  checksOf({ checks: h.checks, checkCounts: live?.counts ?? h.checkCounts });

/** Where one pull request is between opened and merged, each step with how long it took, or how long it usually takes here. */
export function journeyOf({
  h,
  waits,
  live,
  now,
}: {
  h: PullHeader;
  waits?: PullWaits | null | undefined;
  live?: PullLive | null | undefined;
  now: number;
}): Journey {
  const size = pullSizeOf(h.additions + h.deletions);
  const whole = waits?.sizes.find((s) => s.size === size)?.median ?? null;
  const open = h.state === "open";
  const approvals = h.reviews
    .filter((r) => r.state === "approved" || r.approvedAt !== null)
    .map((r) => r.approvedAt ?? r.lastAt ?? r.firstAt);
  const approvedAt = approvals.length > 0 ? Math.min(...approvals) : null;
  const reviewedAt = h.firstReviewAt ?? approvedAt;
  const checks = checksNow(h, live).state;
  const failing = checks === "failed";
  const running = checks === "running";
  const wants =
    h.decision === "changes_requested" || h.reviews.some((r) => r.state === "changes_requested");
  const approved = !wants && (h.decision === "approved" || approvedAt !== null);

  const steps: (Omit<JourneyStep, "state"> & { done: boolean })[] = [
    { key: "opened", done: true, title: "Opened", when: ago(now, h.createdAt) },
  ];
  if (h.checks) {
    steps.push({
      key: "checks",
      done: !failing && !running,
      title: failing ? "Checks failed" : running ? "Checks running" : "Checks passed",
      when: checksWhen(checksRan(live), waits?.checks ?? null, running),
    });
  }
  const pickup = usualWait(waits);
  steps.push({
    key: "review",
    done: reviewedAt !== null,
    title: "First review",
    when:
      reviewedAt !== null
        ? `${capital(briefly(Math.max(0, reviewedAt - h.createdAt)))} after opening`
        : h.state === "merged"
          ? "Merged without one"
          : !open
            ? "Closed without one"
            : pickup !== null
              ? `Usually within ${atMost(pickup)}`
              : "Nobody has looked yet",
  });
  const review = usualWait(waits, "review");
  steps.push({
    key: "approved",
    done: approved && approvedAt !== null,
    title: "Approved",
    when:
      approvedAt !== null && !wants
        ? reviewedAt !== null && approvedAt > reviewedAt
          ? `${capital(briefly(approvedAt - reviewedAt))} later`
          : "With the first review"
        : h.state === "merged"
          ? "Merged without one"
          : wants
            ? "Changes were asked for"
            : review !== null
              ? `Usually ${briefly(review)} later`
              : "Not yet",
  });
  steps.push(
    h.state === "closed"
      ? {
          key: "merged",
          done: true,
          title: "Closed",
          when:
            h.closedAt === null ? "Without a merge" : `${ago(now, h.closedAt)}, without a merge`,
        }
      : {
          key: "merged",
          done: h.state === "merged",
          title: "Merged",
          when:
            h.mergedAt !== null
              ? ago(now, h.mergedAt)
              : whole !== null
                ? `A pull request this size: ${took(whole)} in all`
                : "Not yet",
        },
  );

  const next = open ? steps.findIndex((s) => !s.done) : -1;
  const late = pickup !== null && now - h.createdAt > pickup;
  const title =
    h.state === "merged"
      ? h.mergedAt === null
        ? "It is merged"
        : `It was merged ${briefly(Math.max(0, h.mergedAt - h.createdAt))} after it was opened`
      : h.state === "closed"
        ? "It was closed without a merge"
        : h.draft
          ? "It is still a draft"
          : failing
            ? "Its checks fail, and it waits for its author"
            : wants
              ? "Changes were asked for, and it waits for its author"
              : approved
                ? "It is approved, and not merged yet"
                : reviewedAt !== null
                  ? "It waits for approval"
                  : pickup === null
                    ? "It waits for a first review"
                    : `It waits for a first review, and is ${late ? "later than usual" : "not late"}`;
  const note = waits
    ? "Under each step, how long it usually took here in 12 months."
    : "How far it has come.";
  const waiting =
    open && !h.draft && !failing && !wants && !approved && reviewedAt === null && pickup !== null;
  return {
    title,
    note,
    short: waiting
      ? {
          title: late ? "It is later than usual" : "It is not late",
          note: `A first review usually came within ${atMost(pickup)} here in 12 months.`,
        }
      : { title, note },
    steps: steps.map(({ done, ...s }, i) => ({
      ...s,
      state: i === next ? "now" : done ? "done" : "next",
    })),
  };
}
