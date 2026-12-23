import type { ReactNode } from "react";
import { RING_FIRST, RING_THIRTY, RING_YEARS } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { Rings } from "./Rings";

type CellProps = { width: number; height: number; children: ReactNode };

const Cell = ({ width, height, children }: CellProps) => (
  <div className="flex items-center justify-center" style={{ width, height }}>
    {children}
  </div>
);

const gallery: Gallery = {
  title: "Drawings/Rings",
  stories: [
    {
      name: "A first year",
      width: 400,
      height: 220,
      node: (
        <Cell width={400} height={220}>
          <div style={{ width: 170 }}>
            <Rings label="A first year" years={RING_FIRST} size={170} />
          </div>
        </Cell>
      ),
    },
    {
      name: "Thirteen years",
      width: 400,
      height: 220,
      node: (
        <Cell width={400} height={220}>
          <div style={{ width: 210 }}>
            <Rings label="Thirteen years" years={RING_YEARS} size={210} />
          </div>
        </Cell>
      ),
    },
    {
      name: "Thirty years",
      width: 400,
      height: 220,
      node: (
        <Cell width={400} height={220}>
          <div style={{ width: 210 }}>
            <Rings label="Thirty years" years={RING_THIRTY} size={210} />
          </div>
        </Cell>
      ),
    },
    {
      name: "You",
      width: 400,
      height: 170,
      node: (
        <Cell width={400} height={170}>
          <div style={{ width: 160 }}>
            <Rings label="Your years" years={RING_YEARS} size={160} tone="you" />
          </div>
        </Cell>
      ),
    },
    {
      name: "Small",
      width: 400,
      height: 170,
      node: (
        <Cell width={400} height={170}>
          <div className="flex items-center gap-6">
            {[96, 48, 24, 16].map((size) => (
              <Rings key={size} label="Years" years={RING_YEARS} size={size} still />
            ))}
          </div>
        </Cell>
      ),
    },
    {
      name: "With months, one year under the pointer",
      width: 476,
      height: 476,
      node: (
        <Cell width={476} height={476}>
          <div style={{ width: 464 }}>
            <Rings
              label="Your years"
              years={RING_YEARS}
              size={420}
              tone="you"
              months
              active={2021}
            />
          </div>
        </Cell>
      ),
    },
  ],
};

export default gallery;
