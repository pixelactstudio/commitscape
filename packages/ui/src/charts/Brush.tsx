import { MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "../sheet/controls";

/** The Brush in a chart's footer: a hint while idle, or the zoomed range with Reset zoom. */
export function BrushNote({
  zoomed,
  range,
  detail,
  onReset,
}: {
  zoomed: boolean;
  range?: string;
  detail?: string;
  onReset: () => void;
}) {
  if (!zoomed)
    return (
      <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
        <MoveHorizontal size={14} aria-hidden />
        Drag across the chart to zoom
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="inline-flex items-center gap-1.5">
        <ZoomIn size={14} aria-hidden className="text-ink-2" />
        <span className="t-small-m text-ink">{range}</span>
        {detail && <span className="t-small text-ink-3">{detail}</span>}
      </span>
      <Button size="sm" icon={ZoomOut} onClick={onReset}>
        Reset zoom
      </Button>
    </span>
  );
}
