import type { ReactNode } from "react";
import { Download01, Eye, File06, Link01, Share07 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Button } from "../ds";
import { PersonFrame } from "./gallery-frame";
import { proofOf } from "./proof/model";
import { ProofDoc, ProofPosts, type ProofDocProps } from "./proof/ProofDoc";
import { ProofEditor } from "./proof/ProofEditor";
import { ProofPanel, type ProofPanelRepository } from "./proof/ProofPanel";
import { SharedProofPage } from "./proof/SharedProofPage";
import { PROOF_ITEMS, PROOF_MORE } from "./proof-sample";
import { NOW } from "./sample";

const noop = () => {};

const page: ProofDocProps = {
  login: "mayachen",
  name: "Maya Chen",
  from: "2026-09-01",
  to: "2026-12-10",
  at: NOW,
  items: PROOF_ITEMS,
  more: PROOF_MORE,
  reviews: true,
  capped: null,
};

const panelOf = (repositories: ProofPanelRepository[]) => (
  <ProofPanel
    period="dates"
    from={page.from}
    to={page.to}
    onPeriod={noop}
    onDates={noop}
    filter={null}
    onFilter={noop}
    repositories={repositories}
    onRepositories={noop}
    private="count"
    onPrivate={noop}
    reviews={{ on: true, count: 59 }}
    onReviews={noop}
    commits={{ on: false, count: 14 }}
    onCommits={noop}
  />
);

const panel = panelOf([
  { repo: "northwind/atlas", private: false, count: 44, on: true },
  { repo: "northwind/atlas-cli", private: false, count: 8, on: true },
  { repo: "quarry-labs/ledger", private: true, count: 6, on: true },
  { repo: "mayachen/mayachen.dev", private: false, count: 0, on: false },
]);

const crowd = (owner: string, n: number, count: (i: number) => number): ProofPanelRepository[] =>
  Array.from({ length: n }, (_, i) => ({
    repo: `${owner}/${owner}-site-${i}`,
    private: i % 3 === 0,
    count: count(i),
    on: i % 7 !== 0,
  }));

const crowded = panelOf([
  ...crowd("quarry-labs", 578, (i) => (i < 6 ? 40 - i * 5 : i < 40 ? 2 : 1)),
  ...crowd("northwind", 5, (i) => 30 - i * 6),
  ...crowd("mayachen", 2, () => 3),
  { repo: "tiny/one", private: false, count: 1, on: true },
]);

function Editor({
  see = false,
  doc = page,
  panel: choosing = panel,
}: {
  see?: boolean;
  doc?: ProofDocProps;
  panel?: ReactNode;
}) {
  const proof = proofOf(doc.items, doc.from, doc.to, doc.more);
  return (
    <PersonFrame
      title="Proof of work"
      actions={
        <>
          <Button icon={File06}>Markdown</Button>
          <Button icon={Download01}>PDF</Button>
          <Button variant="primary" icon={Link01}>
            Copy link
          </Button>
        </>
      }
    >
      <ProofEditor
        see={see}
        lead="The page beside this is what they get."
        pieces={proof.pieces}
        days={proof.days}
        drawing={
          <ProofPosts
            items={doc.items}
            proof={proof}
            from={doc.from}
            label="Maya Chen: a post for each piece of work"
            height={72}
            width={358}
          />
        }
        panel={choosing}
        bar={
          <>
            <Button size="lg" icon={Eye} className="flex-1">
              See the page
            </Button>
            <Button size="lg" variant="primary" icon={Share07} className="flex-1">
              Send the link
            </Button>
          </>
        }
        doc={<ProofDoc {...doc} />}
      />
    </PersonFrame>
  );
}

export const shared = (over: Partial<ProofDocProps> = {}) => (
  <SharedProofPage {...page} {...over} pdf="#" markdown="#" />
);

const gallery: Gallery = {
  title: "Proof of work",
  stories: [
    { name: "Choosing", width: 1440, height: 1626, node: <Editor /> },
    { name: "Choosing, 820", width: 820, node: <Editor /> },
    { name: "Choosing, phone", width: 390, height: 1443, node: <Editor /> },
    {
      name: "Choosing, nothing in the period",
      width: 1440,
      node: <Editor doc={{ ...page, items: [], more: null }} />,
    },
    {
      name: "Choosing, many repositories",
      width: 1440,
      height: 1100,
      node: <Editor panel={crowded} />,
    },
    {
      name: "Choosing, many repositories, phone",
      width: 390,
      height: 1300,
      node: <Editor panel={crowded} />,
    },
    { name: "Shared", width: 1440, height: 1608, node: shared() },
    { name: "Shared, phone", width: 390, node: shared() },
    {
      name: "Shared, releases not known",
      width: 1440,
      node: shared({ more: null }),
    },
  ],
};

export default gallery;
