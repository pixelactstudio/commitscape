import { useQuery } from "@tanstack/react-query";
import {
  isGathering,
  pullOf,
  UNKNOWN_PERSON,
  type CommitFacts,
  type CommitPage,
  type HostedReleases,
  type Meta,
} from "@commitscape/data";
import { dataQuery, useSource } from "../data";
import { useReportClock } from "../ds/now";
import { dayAt } from "../format";
import { useGitOptional } from "../git/source";
import { useIsReader } from "../reader";
import {
  changedFiles,
  journeyOf,
  kindLine,
  messageOf,
  releaseAfter,
  stableTags,
  titleOf,
  worthKnowing,
} from "./model";
import {
  commitDetailOptions,
  commitPatchOptions,
  commitPullOptions,
  commitRestOptions,
  commitRowOptions,
  releasesAsked,
} from "./queries";

/** The Report's releases, null while the Site is still gathering them or the Report has none, and whether they are still on their way to the page. */
export function useReleases(): { releases: HostedReleases | null; reading: boolean } {
  const source = useSource();
  const q = useQuery(dataQuery<HostedReleases>(source, "/api/releases", releasesAsked));
  const data = q.data?.data ?? null;
  return { releases: isGathering(data) ? null : data, reading: q.isPending };
}

/** Everything the Report knows of one commit, put together for its page and for the pane beside the list. `whole` reads the lines of every file, past GitHub's first page of them. */
export function useCommit(sha: string, meta: Meta, listed?: CommitPage, whole = false) {
  const source = useSource();
  const { now, offset } = useReportClock();
  const git = useGitOptional();
  const isViewer = useIsReader();
  const list = useQuery({ ...commitRowOptions(source, sha), initialData: listed });
  const detail = useQuery({ ...commitDetailOptions(git, sha), enabled: !!git });
  const found = detail.data?.data ?? null;
  const row = list.data?.rows[0] ?? null;
  const full = found?.sha ?? row?.sha ?? null;
  const facts = useQuery({
    ...dataQuery<CommitFacts | null>(source, "/api/commit/facts", { sha: full }),
    enabled: full !== null,
  });
  const patch = useQuery({
    ...commitPatchOptions(git, full ?? ""),
    enabled: !!git?.patch && full !== null,
  });
  const first = patch.data?.data ?? null;
  const rest = useQuery({
    ...commitRestOptions(git, full ?? ""),
    enabled: whole && !!git?.patch && full !== null && first?.more === true,
  });
  const subject = found?.subject ?? row?.subject ?? "";
  const number = found?.pull?.number ?? (subject ? pullOf(subject) : null);
  const pullAnswer = useQuery({
    ...commitPullOptions(git, number ?? 0),
    enabled: !!git && number !== null,
  });
  const { releases, reading } = useReleases();

  const person = found?.person ?? (row ? (list.data?.people[String(row.personId)] ?? null) : null);
  const known = person && person.id !== UNKNOWN_PERSON ? person : null;
  const you = known ? isViewer(known) : false;
  const at = found?.at ?? row?.at ?? meta.anchor;
  const landed = row?.landed ?? at;
  const today = dayAt(now, offset);
  const tags = stableTags(releases);
  const released = found ? found.released : (releaseAfter(landed, tags)?.name ?? null);
  const pull = pullAnswer.data?.data ?? null;
  const others = rest.data?.data ?? null;
  const patchData =
    first && others ? { ...first, files: [...first.files, ...others.files] } : first;
  const facted = facts.data?.data ?? null;
  const message = patchData ? messageOf(patchData.message) : null;
  const files = changedFiles(found, patchData, facted);
  const linesPending = !!git?.patch && full !== null && (patch.isPending || rest.isLoading);
  const counted =
    row?.added != null && row.removed != null
      ? { added: row.added, removed: row.removed }
      : found?.added != null && found.removed != null
        ? { added: found.added, removed: found.removed }
        : null;
  const totals = linesPending
    ? null
    : patchData
      ? { added: patchData.added, removed: patchData.removed }
      : counted;
  const firstName = (name: string) => name.split(" ")[0] ?? name;
  const nameOf = (login: string) =>
    isViewer({ login })
      ? "you"
      : known?.login?.toLowerCase() === login.toLowerCase()
        ? firstName(known.name)
        : login;
  const ready = (!!found || !!row) && (!git || !detail.isPending);
  const answered = ready && !facts.isLoading && !pullAnswer.isLoading && !reading;
  const kind = found
    ? kindLine(found.kind, found.scope)
    : row
      ? kindLine(list.data?.kinds[row.kind], row.scope)
      : null;

  return {
    sha: full ?? sha,
    head: answered,
    settled: answered && !patch.isLoading && !rest.isLoading,
    loading: list.isPending && detail.isPending && !row && !found,
    missing: !found && !row && !list.isPending && (!git || !detail.isPending),
    missingWords: detail.data?.error ?? list.error?.message ?? null,
    title: subject ? titleOf(subject).title : "",
    subject,
    kind,
    at,
    offset,
    today,
    filesTotal: Math.max(found?.filesTotal ?? row?.files ?? 0, files.length),
    cut: others ? others.more === true : first?.more === true,
    author: {
      id: known?.id ?? null,
      name: known?.name ?? "Someone unknown",
      login: known?.login ?? null,
      you,
    },
    coauthors: (message?.coauthors ?? []).filter((n) => n !== known?.name),
    body: message ? message.body : linesPending ? null : [],
    files: linesPending ? null : files,
    totals,
    linesPending,
    linesError: !git?.patch
      ? "The lines of this change are read on the Site, from GitHub."
      : (patch.data?.error ?? null),
    pullNumber: number,
    pull,
    released,
    waiting: releases?.unreleased?.commits ?? null,
    journey: subject ? journeyOf({ at, offset, today, pull, released, tags, nameOf }) : null,
    worth: worthKnowing(
      facted,
      files,
      { at: pull?.mergedAt ?? landed, merged: pull?.mergedAt != null },
      now,
    ),
    github: found?.link ?? (list.data?.link && full ? `${list.data.link}${full}` : null),
    nameOf,
  };
}
