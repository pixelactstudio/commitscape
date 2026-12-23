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
  commitRowOptions,
  releasesAsked,
} from "./queries";
import { DAY } from "./stream";

/** The Report's releases, or null while the Site is still gathering them or the Report has none. */
export function useReleases(): HostedReleases | null {
  const source = useSource();
  const q = useQuery(dataQuery<HostedReleases>(source, "/api/releases", releasesAsked));
  const data = q.data?.data ?? null;
  return isGathering(data) ? null : data;
}

/** Everything the Report knows of one commit, put together for its page and for the pane beside the list. */
export function useCommit(sha: string, meta: Meta, listed?: CommitPage) {
  const source = useSource();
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
  const subject = found?.subject ?? row?.subject ?? "";
  const number = found?.pull?.number ?? (subject ? pullOf(subject) : null);
  const pullAnswer = useQuery({
    ...commitPullOptions(git, number ?? 0),
    enabled: !!git && number !== null,
  });
  const releases = useReleases();

  const person = found?.person ?? (row ? (list.data?.people[String(row.personId)] ?? null) : null);
  const known = person && person.id !== UNKNOWN_PERSON ? person : null;
  const you = known ? isViewer(known) : false;
  const at = found?.at ?? row?.at ?? meta.anchor;
  const offset = found?.offset ?? row?.offset ?? 0;
  const landed = row?.landed ?? at;
  const today = Math.floor((meta.anchor + offset * 60) / DAY);
  const tags = stableTags(releases);
  const released = found ? found.released : (releaseAfter(landed, tags)?.name ?? null);
  const pull = pullAnswer.data?.data ?? null;
  const patchData = patch.data?.data ?? null;
  const facted = facts.data?.data ?? null;
  const message = patchData ? messageOf(patchData.message) : null;
  const files = changedFiles(found, patchData, facted);
  const totals = patchData
    ? { added: patchData.added, removed: patchData.removed }
    : row?.added != null && row.removed != null
      ? { added: row.added, removed: row.removed }
      : found?.added != null && found.removed != null
        ? { added: found.added, removed: found.removed }
        : null;
  const firstName = (name: string) => name.split(" ")[0] ?? name;
  const nameOf = (login: string) =>
    isViewer({ login })
      ? "you"
      : known?.login?.toLowerCase() === login.toLowerCase()
        ? firstName(known.name)
        : login;
  const linesPending = !!git?.patch && full !== null && patch.isPending;
  const kind = found
    ? kindLine(found.kind, found.scope)
    : row
      ? kindLine(list.data?.kinds[row.kind], row.scope)
      : null;

  return {
    sha: full ?? sha,
    ready: (!!found || !!row) && (!git || !detail.isPending),
    loading: list.isPending && detail.isPending && !row && !found,
    missing: !found && !row && !list.isPending && (!git || !detail.isPending),
    missingWords: detail.data?.error ?? list.error?.message ?? null,
    title: subject ? titleOf(subject).title : "",
    subject,
    kind,
    at,
    offset,
    today,
    author: {
      id: known?.id ?? null,
      name: known?.name ?? "Someone unknown",
      login: known?.login ?? null,
      you,
    },
    coauthors: (message?.coauthors ?? []).filter((n) => n !== known?.name),
    body: message ? message.body : linesPending ? null : [],
    files: files.length || !linesPending ? files : null,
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
      meta.anchor,
    ),
    github: found?.link ?? (list.data?.link && full ? `${list.data.link}${full}` : null),
    nameOf,
  };
}
