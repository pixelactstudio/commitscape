import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { ChangeMark } from "./ChangeMark";
import { Checks } from "./Checks";
import { Path } from "./Path";
import { Person } from "./Person";
import { Presence } from "./Presence";
import { Size } from "./Size";

export default {
  title: "Components marks",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Presence">
            <Presence state="active" />
            <Presence state="quiet" />
            <Presence state="gone" />
            <Presence state="active" word={false} />
            <Presence state="quiet" word={false} />
            <Presence state="gone" word={false} />
          </Specimen>
          <Specimen title="Size">
            {[4, 32, 214, 612, 61_240].map((lines) => (
              <Size key={lines} lines={lines} />
            ))}
          </Specimen>
          <Specimen title="Checks">
            <Checks state="passed" />
            <Checks state="failed" failed={2} />
            <Checks state="running" />
            <Checks state="none" />
            <Checks state="passed" word={false} />
            <Checks state="failed" word={false} />
          </Specimen>
          <Specimen title="Change mark">
            <ChangeMark added={214} removed={61} />
            <ChangeMark added={12} removed={1840} />
            <ChangeMark added={320} removed={0} />
            <ChangeMark added={0} removed={40} />
            <ChangeMark added={1} removed={4000} />
            <ChangeMark added={0} removed={0} />
          </Specimen>
          <Specimen title="Person">
            {([20, 24, 32] as const).map((size) => (
              <div key={size} className="flex w-full flex-wrap gap-6">
                <Person name="Jordan Ellis" size={size} detail="Merged 12 pull requests" />
                <Person name="Maya Chen" who="you" size={size} detail="Your commits" />
                <Person name="Kenji Watanabe" size={size} />
                <Person name="renovate" who="bot" size={size} />
                <Person
                  name="Bartholomew Featherstonehaugh-Kowalczyk"
                  size={size}
                  className="max-w-55"
                />
              </div>
            ))}
          </Specimen>
          <Specimen title="Path">
            <div className="w-80">
              <Path path="packages/router/src/matcher.ts" />
            </div>
            <div className="w-80">
              <Path path="packages/server/src/render/streaming/adapters/node/very-long-response-writer.ts" />
            </div>
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
