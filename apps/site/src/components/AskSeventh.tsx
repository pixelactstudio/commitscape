import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNow } from "@commitscape/ui/ds";
import { PinSeventhDialog, weeksOfDays } from "@commitscape/ui/places";
import { dashboardQuery, myRepositoriesQuery } from "#/lib/queries";
import { usePin } from "#/lib/pins";

export type AskSeventhProps = { wanted: { owner: string; name: string }; onClose: () => void };

/** Asks which of the six pinned repositories makes room. */
export function AskSeventh({ wanted, onClose }: AskSeventhProps) {
  const client = useQueryClient();
  const pin = usePin();
  const now = useNow();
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
