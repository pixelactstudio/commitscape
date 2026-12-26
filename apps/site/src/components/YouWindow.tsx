import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useNow, WindowControl } from "@commitscape/ui/ds";
import { spanRange, YOU_SPANS, youSpanOf, type YouSpan } from "#/lib/you-span";

/** The Window on a personal screen: the four spans, written into the address as `w`, and the dates they cover. */
export function YouWindow({ fallback = "1y", first }: { fallback?: YouSpan; first?: Date | null }) {
  const navigate = useNavigate();
  const raw = useRouterState({ select: (s) => (s.location.search as Record<string, unknown>).w });
  const span = youSpanOf(raw, fallback);
  const range = spanRange(span, new Date(useNow() * 1000), first);
  return (
    <WindowControl
      label={YOU_SPANS.find((s) => s.value === span)?.label ?? span}
      since={range ?? undefined}
      spans={YOU_SPANS.map((s) => ({ ...s, commits: null }))}
      value={span}
      range={null}
      onSpan={(v) =>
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
    />
  );
}
