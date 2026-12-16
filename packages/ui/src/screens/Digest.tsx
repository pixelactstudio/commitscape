import { ChevronLeft, ChevronRight } from "lucide-react";
import { DIGEST_PATH, WEEK, type Digest } from "@commitscape/data";
import { useSection } from "../data";
import { date, grouped, many } from "../format";
import { EntityLink, PersonLink } from "../kit/link";
import { Button } from "../sheet/controls";
import { Col, Kv, Rows, RuleV, SecHead, Section } from "../sheet/layout";
import { SectionState, Skel, SkelRows } from "../sheet/states";
import { pull, release } from "../to";
import type { ScreenProps } from "./props";

function Week({ d, go }: { d: Digest; go: ScreenProps["go"] }) {
  return (
    <SecHead
      title={`The week of ${date(d.from)}`}
      sub={`Monday to Sunday in UTC, up to ${date(d.to)}.`}
      right={
        <span className="flex items-center gap-1">
          <Button
            icon={ChevronLeft}
            label="The week before"
            variant="ghost"
            onClick={() => go({ id: d.from - WEEK })}
          />
          <Button
            icon={ChevronRight}
            label="The week after"
            variant="ghost"
            disabled={d.from >= d.latest}
            onClick={() => go({ id: d.from + WEEK })}
          />
        </span>
      }
    />
  );
}

function Work({ d }: { d: Digest }) {
  return (
    <>
      <SecHead title="The work" sub="On the default branch, merges left out." />
      <Rows>
        <Kv label="Commits" value={grouped(d.commits)} />
        <Kv label="People" value={grouped(d.people)} />
        <Kv label="First commits" value={grouped(d.new_people.length)} />
        <Kv
          label="Pull requests merged"
          value={d.pulls ? grouped(d.pulls.merged) : "–"}
          aux={d.pulls ? undefined : "not read"}
        />
        <Kv label="Releases" value={grouped(d.releases.length)} />
      </Rows>
      {d.pulls_note && <p className="m-0 t-small text-ink-3">{d.pulls_note}</p>}
      <p className="m-0 t-small text-ink-3">{d.issues_note}</p>
    </>
  );
}

function Newcomers({ d }: { d: Digest }) {
  return (
    <>
      <SecHead title="First commits" sub="People whose first commit came this week." />
      {d.new_people.length === 0 ? (
        <p className="m-0 t-body text-ink-3">No one made a first commit this week.</p>
      ) : (
        <Rows>
          {d.new_people.map((p) => (
            <div key={p.person.id} className="flex h-9 items-center gap-3">
              <PersonLink id={p.person.id} className="min-w-0 flex-1 truncate t-body text-ink">
                {p.person.name}
              </PersonLink>
              <span className="t-small text-ink-3">{many(p.commits, "commit", "commits")}</span>
            </div>
          ))}
        </Rows>
      )}
    </>
  );
}

function Shipped({ d }: { d: Digest }) {
  return (
    <>
      <SecHead title="Merged and released" />
      {d.releases.length === 0 && (d.pulls?.list.length ?? 0) === 0 ? (
        <p className="m-0 t-body text-ink-3">Nothing merged or released this week.</p>
      ) : (
        <Rows>
          {d.releases.map((r) => (
            <div key={r.tag} className="flex h-9 items-center gap-3">
              <EntityLink to={release(r.tag)} className="min-w-0 flex-1 truncate t-body text-ink">
                {r.tag}
              </EntityLink>
              <span className="t-small text-ink-3">{date(r.at)}</span>
            </div>
          ))}
          {(d.pulls?.list ?? []).map((p) => (
            <div key={p.number} className="flex h-9 items-center gap-3">
              <EntityLink to={pull(p.number)} className="min-w-0 flex-1 truncate t-body text-ink">
                {`#${p.number} ${p.title}`}
              </EntityLink>
              {p.author && (
                <PersonLink login={p.author} className="t-small text-ink-3">
                  {p.author}
                </PersonLink>
              )}
            </div>
          ))}
        </Rows>
      )}
      {d.pulls && d.pulls.merged > d.pulls.list.length && (
        <p className="m-0 t-small text-ink-3">{`The last ${d.pulls.list.length} of ${grouped(d.pulls.merged)} merged.`}</p>
      )}
    </>
  );
}

function VitalsChange({ d }: { d: Digest }) {
  const v = d.vitals;
  return (
    <>
      <SecHead title="Vitals" sub="Read once a week, compared with the week before." />
      {!v.now ? (
        <p className="m-0 t-body text-ink-3">The Vitals were not read for this week.</p>
      ) : !v.before ? (
        <p className="m-0 t-body text-ink-3">
          No reading of the week before to compare with: the first one is kept now.
        </p>
      ) : v.changes.length === 0 ? (
        <p className="m-0 t-body text-ink-3">No change in status, Maintainers or Bus Factor.</p>
      ) : (
        <Rows>
          {v.changes.map((c) => (
            <p key={c} className="m-0 flex min-h-9 items-center t-body text-ink">
              {c}
            </p>
          ))}
        </Rows>
      )}
    </>
  );
}

/** One week of a repository: its commits and people, first commits, pull requests merged, releases and how its Vitals changed; a week at a time, back from the last whole one. */
export function DigestScreen({ route, go }: ScreenProps) {
  const asked = route.id;
  const digest = useSection<Digest>(DIGEST_PATH, asked === undefined ? {} : { from: asked });
  const d = digest.data;
  if (digest.error || digest.missing || !d)
    return (
      <Section last label="This week">
        <SectionState
          kind={digest.error ? "error" : "empty"}
          title="No digest"
          text={
            digest.error ?? "A week's digest is made on the Site from its stored pull requests."
          }
        />
      </Section>
    );
  return (
    <>
      <Section label="The week">
        <Col>
          <Week d={d} go={go} />
          <Work d={d} />
        </Col>
        <RuleV />
        <Col>
          <Newcomers d={d} />
        </Col>
        <RuleV />
        <Col>
          <VitalsChange d={d} />
        </Col>
      </Section>
      <Section last label="Merged and released">
        <Col>
          <Shipped d={d} />
        </Col>
      </Section>
    </>
  );
}

/** The digest screen while its week is read. */
export function DigestSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <Section label="Loading">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-1 flex-col gap-4">
            <Skel w={160} h={16} />
            <SkelRows n={4} avatar={false} />
          </div>
        ))}
      </Section>
    </div>
  );
}
