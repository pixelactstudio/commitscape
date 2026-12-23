import { useWidth } from "./hooks";
import { paint } from "./math";
import { outline, type Outline } from "./notThereLayout";

/** What stands in the place of a drawing that has not been read: its outline, in its own size. */
export function NotThere({
  shape,
  height = 120,
  label = "Not read yet",
  width: fallback = 320,
}: {
  shape: Outline;
  height?: number;
  label?: string;
  width?: number;
}) {
  const [box, width] = useWidth(fallback);
  const { dashed, faint } = outline(shape, width, height);
  return (
    <div ref={box} role="img" aria-label={label} className="w-full min-w-0">
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block"
      >
        <path d={faint} stroke={paint("line-subtle")} />
        <path
          d={dashed}
          fill="none"
          stroke={paint("line-control")}
          strokeWidth={1.25}
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
