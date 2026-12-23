import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PinSeventhDialog, weeksOfDays } from "@commitscape/ui/places";
import { dashboardQuery, myRepositoriesQuery } from "#/lib/queries";
import { usePin, useWantedPin } from "#/lib/pins";

/** The question asked when a seventh repository is to be pinned: which of the six makes room. */
export function PinSeventh() {
  const [wanted, forget] = useWantedPin();
  if (!wanted) return null;
  return <Ask key={`${wanted.owner}/${wanted.name}`} onClose={forget} wanted={wanted} />;
}

function Ask({
  wanted,
  onClose,
}: {
  wanted: { owner: string; name: string };
  onClose: () => void;
}) {
  const client = useQueryClient();
  const pin = usePin();
  const now = useMemo(() => Math.floor(Date.now() / 1000), []);
  const panel = client.getQueryData(dashboardQuery().queryKey);
  const list = useQuery(myRepositoriesQuery()).data;
  const pinned = (panel?.repositories ?? [])
    .filter((r) => r.pinned)
    .map((r) => {
      const days = list?.repositories.find((l) => l.id === r.id)?.days;
      return {
        id: r.id,
        name: r.name,
        weeks: days ? weeksOfDays(days) : null,
        viewedAt: r.viewedAt,
      };
    });
  return (
    <PinSeventhDialog
      wanted={wanted.name}
      pinned={pinned}
      now={now}
      busy={pin.isPending}
      onClose={onClose}
      onUnpin={(id) => {
        const gone = panel?.repositories.find((r) => r.id === id);
        if (!gone) return;
        void pin
          .mutateAsync({ owner: gone.owner, name: gone.name, pinned: false })
          .then(() => {
            pin.mutate({ ...wanted, pinned: true });
            onClose();
          })
          .catch(() => onClose());
      }}
    />
  );
}
