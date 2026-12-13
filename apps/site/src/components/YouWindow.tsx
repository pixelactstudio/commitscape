import { useNavigate, useRouterState } from "@tanstack/react-router";
import { WindowControl } from "@commitscape/ui/shell";
import { spanRange, YOU_SPANS, youSpanOf, type YouSpan } from "#/lib/you-span";

/** The Window on a personal screen: the four spans, written into the address as `w`, and the dates they cover. */
export function YouWindow({ fallback = "1y", first }: { fallback?: YouSpan; first?: Date | null }) {
  const navigate = useNavigate();
  const raw = useRouterState({ select: (s) => (s.location.search as Record<string, unknown>).w });
  const span = youSpanOf(raw, fallback);
  const range = spanRange(span, new Date(), first);
  return (
    <WindowControl
      spans={YOU_SPANS}
      value={span}
      onChange={(v) =>
        void navigate({
          to: ".",
          search: ((s: Record<string, unknown>) => ({
            ...s,
            w: v === fallback ? undefined : v,
          })) as never,
          replace: true,
          resetScroll: false,
        })
      }
      range={range ?? undefined}
    />
  );
}
