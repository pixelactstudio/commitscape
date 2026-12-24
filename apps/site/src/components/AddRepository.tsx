import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { parseGitHub, type Lookup } from "@commitscape/data";
import { reasonOf } from "@commitscape/ui/arriving";
import { useNotify } from "@commitscape/ui/ds";
import { AddRepositoryDialog, usePhone, type Found } from "@commitscape/ui/places";
import { startBuild } from "#/functions/repos";
import { dashboardQuery, lookupQuery, myRepositoriesQuery } from "#/lib/queries";

const SETTLE = 300;

const plural = (n: number, one: string) =>
  `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

function wordsOf(found: Lookup): string {
  const facts = found.facts;
  const commits = found.report?.commits ?? null;
  return [
    found.access === "public" ? "Public" : "Private",
    facts?.languages[0]?.name,
    commits !== null ? plural(commits, "commit") : facts ? plural(facts.stars, "star") : null,
    facts ? `on GitHub since ${facts.createdAt.slice(0, 4)}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The dialog that adds a repository: it shows what GitHub has under the address before anything is read. */
export function AddRepository({
  onClose,
  install,
}: {
  onClose: () => void;
  install: string | null;
}) {
  const [address, setAddress] = useState("");
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(address.trim()), SETTLE);
    return () => clearTimeout(timer);
  }, [address]);
  const client = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotify();
  const phone = usePhone();
  const target = parseGitHub(settled);
  const lookup = useQuery({
    ...lookupQuery(target?.owner ?? "", target?.name ?? ""),
    enabled: target !== null,
  });
  const read = useMutation({
    mutationFn: (repo: { owner: string; name: string }) =>
      startBuild({ data: { owner: repo.owner, repo: repo.name } }),
    onSuccess: (after) => {
      void client.invalidateQueries({ queryKey: myRepositoriesQuery().queryKey });
      void client.invalidateQueries({ queryKey: dashboardQuery().queryKey });
      notify({
        kind: "working",
        text: `Reading ${after.owner}/${after.name}`,
        action: { label: "Hide", onClick: () => {} },
      });
      onClose();
    },
  });
  const data = lookup.data;
  const full = target ? `${target.owner}/${target.name}` : null;
  const found: Found = !address.trim()
    ? { state: "empty" }
    : address.trim() !== settled
      ? { state: "looking" }
      : !full
        ? { state: "none", full: null }
        : lookup.isError
          ? { state: "failed" }
          : !data
            ? { state: "looking" }
            : data.status === "not_found"
              ? { state: "none", full }
              : data.status === "private" ||
                  data.access === "not_connected" ||
                  data.access === "denied"
                ? { state: "private", full }
                : { state: "found", full: `${data.owner}/${data.name}`, words: wordsOf(data) };
  return (
    <AddRepositoryDialog
      open
      onOpenChange={(open) => !open && onClose()}
      address={address}
      onAddress={(next) => {
        read.reset();
        setAddress(next);
      }}
      found={found}
      busy={read.isPending}
      error={read.error ? reasonOf(read.error) : undefined}
      install={install}
      phone={phone}
      onRead={() => {
        if (!data) return;
        if (data.report && !data.stale) {
          onClose();
          void navigate({ to: "/gh/$owner/$repo", params: { owner: data.owner, repo: data.name } });
        } else read.mutate({ owner: data.owner, name: data.name });
      }}
    />
  );
}
