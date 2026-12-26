import { expect, test, vi } from "vite-plus/test";
import type { Work } from "@commitscape/data";
import { PDF_LIMIT } from "./limits";
import { noSuchFile, serveWork } from "./serve-work";
import { testDb } from "#/test/deps";

vi.mock("./env", () => ({ env: { BETTER_AUTH_URL: "https://site.example" } }));
vi.mock("./work-pdf", () => ({ workPdf: async () => new Uint8Array([37]) }));

const work: Work = {
  login: "alice",
  name: "Alice",
  from: "2026-09-01",
  to: "2026-09-30",
  filter: null,
  items: [],
  scope: "public",
  shared: "aSharedLink",
  capped: { prDays: [], repositoryDays: [] },
  at: 1_790_000_000,
};

test("PDFs of a Proof of Work are limited by address, and Markdown is not", async () => {
  const db = await testDb();
  const pdf = (address: string) => serveWork(db, address, work, "proof.pdf");
  for (let i = 0; i < PDF_LIMIT.max; i++) expect((await pdf("1.2.3.4")).status).toBe(200);
  await expect(pdf("1.2.3.4")).rejects.toMatchObject({ status: 429 });
  expect((await pdf("5.6.7.8")).status).toBe(200);
  expect((await serveWork(db, "1.2.3.4", work, "proof.md")).status).toBe(200);
});

test("a file a Proof of Work does not come as is refused before anything is read", () => {
  expect(noSuchFile("proof.md")).toBeNull();
  expect(noSuchFile("proof.pdf")).toBeNull();
  expect(noSuchFile("proofs.md")?.status).toBe(404);
});
