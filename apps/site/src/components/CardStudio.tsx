import { Info } from "lucide-react";
import { Col, RuleH, SecHead, Section, Segmented } from "@commitscape/ui/sheet";
import { Embed } from "#/components/studio/Embed";
import { Gallery } from "#/components/studio/Gallery";
import { Preview } from "#/components/studio/Preview";
import { Theme } from "#/components/studio/Theme";
import type { CardChoice, StudioState } from "#/components/studio/types";
import { useStudio } from "#/components/studio/useStudio";

export type { CardChoice, StudioState };

/** The Cards page: the chosen Card at its real size beside its theme and the ways to embed it, then every Card to open in its place. */
export function CardStudio({
  choices,
  state,
  onChange,
  origin,
}: {
  choices: CardChoice[];
  state: StudioState;
  onChange: (next: StudioState) => void;
  origin: string;
}) {
  const s = useStudio(choices, state, onChange);
  if (!s.choice) return null;
  return (
    <>
      <Section label="Editor">
        <Col>
          <SecHead
            title={s.choice.title}
            sub={s.choice.about}
            right={
              <Segmented
                label="Page"
                value={state.mode}
                onChange={s.mode}
                options={[
                  { value: "light", label: "Light page" },
                  { value: "dark", label: "Dark page" },
                ]}
              />
            }
          />
          <Preview choice={s.choice} mode={state.mode} query={s.query} />
          <p className="m-0 flex items-start gap-2 t-small text-ink-3">
            <Info size={14} aria-hidden className="mt-px shrink-0" />
            Shown at its real size. As an SVG in a README it moves once as it opens; as a PNG it is
            still.
          </p>
        </Col>
        <Col w={340} className="gap-5">
          <Theme style={state.style} mode={state.mode} set={s.set} />
          <RuleH />
          <Embed choice={s.choice} query={s.query} origin={origin} mode={state.mode} />
        </Col>
      </Section>
      <Section label="All Cards" last>
        <div className="flex w-full min-w-0 flex-col gap-5">
          <Gallery
            title="All Cards"
            sub={`${choices.length} ${choices.length === 1 ? "kind" : "kinds"}. Each opens here to set its theme and what it shows.`}
            choices={choices}
            value={s.choice.id}
            query={s.query}
            mode={state.mode}
            onPick={(id) => {
              s.pick(id);
              if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </div>
      </Section>
    </>
  );
}
