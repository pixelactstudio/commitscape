import "@tanstack/react-start/server-only";
import PDFDocument from "pdfkit";
import { cappedWords, kindOf, type Work, type WorkItem, type WorkKind } from "@commitscape/data";
import { INTER } from "@commitscape/ui/cards/fonts";

const font = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");

const INK = "#141814";
const SOFT = "#4b524a";
const MUTED = "#616960";
const LINE = "#dbe1d9";
const SUBTLE = "#ebefea";
const MARK = "#2c756f";
const SHADES = ["#2c756f", "#619c82", "#a8bf8e", "#d9daa8", "#f2efcc"];

const KINDS: Record<WorkKind, string> = {
  feature: "new things",
  fix: "repairs",
  refactor: "tidied up",
  perf: "sped up",
  docs: "explained",
  test: "tested",
  chore: "upkeep",
  other: "other",
};

const SIDE = 50;
const TOP = 52;
const BOTTOM = 62;

const grouped = (n: number) => n.toLocaleString("en-US");
const many = (n: number, one: string, more = `${one}s`) => `${grouped(n)} ${n === 1 ? one : more}`;
const written = (iso: string, year = false) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    ...(year ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(iso));
const changed = (i: WorkItem) => (i.additions ?? 0) + (i.deletions ?? 0);
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** Loads the fonts and the code that write a PDF, so the first one asked for does not pay for it. */
export function warmPdf(): void {
  const doc = new PDFDocument();
  doc.registerFont("text", font(INTER[400]));
  doc.registerFont("semi", font(INTER[600]));
  doc.font("text").text("ready").font("semi").text("ready");
  doc.end();
}

/** A Proof of Work as a PDF laid out as its page: the finding, a mark for each piece of work on its day, its kinds, then every piece by repository. */
export function workPdf(work: Work, site: string): Promise<Uint8Array> {
  const name = work.name ?? work.login;
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: TOP, bottom: BOTTOM, left: SIDE, right: SIDE },
    bufferPages: true,
    info: {
      Title: `Proof of Work: ${name}, ${work.from} to ${work.to}`,
      Author: name,
      Creator: "commitscape",
    },
  });
  doc.registerFont("text", font(INTER[400]));
  doc.registerFont("semi", font(INTER[600]));
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Uint8Array>((resolve) =>
    doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks)))),
  );

  const W = doc.page.width - SIDE * 2;
  const right = doc.page.width - SIDE;
  const floor = () => doc.page.height - BOTTOM;
  const year = work.from.slice(0, 4) !== work.to.slice(0, 4);
  const period = `${written(work.from, year)} to ${written(work.to, true)}`;
  const listed = work.items.filter((i) => i.repo !== "");
  const counted = work.items.length - listed.length;

  const write = (
    str: string,
    o: {
      f?: "text" | "semi";
      size?: number;
      colour?: string;
      x?: number;
      y?: number;
      width?: number;
      align?: "left" | "right";
      link?: string;
      lineGap?: number;
      one?: boolean;
    } = {},
  ) => {
    doc
      .font(o.f ?? "text")
      .fontSize(o.size ?? 10)
      .fillColor(o.colour ?? INK)
      .text(str, o.x ?? SIDE, o.y ?? doc.y, {
        width: o.width ?? W,
        align: o.align ?? "left",
        link: o.link ?? null,
        lineGap: o.lineGap ?? 0,
        ...(o.one ? { lineBreak: false, ellipsis: true, height: (o.size ?? 10) * 1.4 } : {}),
      });
  };
  const rule = (y: number, colour = LINE) =>
    doc.moveTo(SIDE, y).lineTo(right, y).lineWidth(0.5).strokeColor(colour).stroke();
  const ensure = (h: number) => {
    if (doc.y + h <= floor()) return;
    doc.addPage();
    doc.y = TOP;
  };

  const head = doc.y;
  write(name, { f: "semi", size: 12, y: head, width: W / 2 });
  write("Proof of work", { size: 9, colour: SOFT, width: W / 2 });
  write(period, { size: 10, colour: SOFT, y: head + 4, align: "right" });
  doc.y = head + 46;
  write(
    work.items.length === 0
      ? "Nothing merged or committed in this period"
      : `${many(work.items.length, "piece of work", "pieces of work")} in ${many(daysBetween(work.from, work.to), "day")}`,
    { f: "semi", size: 21, lineGap: 2 },
  );
  doc.y += 6;
  write(
    work.items.length === 0
      ? work.scope === "public"
        ? "Only public repositories count here. A longer period may hold some."
        : "A longer period may hold some."
      : "A mark is a piece of work on the day it was finished, taller when more was changed.",
    { colour: SOFT },
  );
  const capped = cappedWords(work.capped);
  if (capped) {
    doc.y += 4;
    write(capped, { size: 8.5, colour: MUTED });
  }
  if (work.scope === "self" && listed.some((i) => i.private)) {
    doc.y += 4;
    write("Includes private repositories. Downloaded by its owner.", { size: 8.5, colour: MUTED });
  }

  if (work.items.length > 0) {
    const base = doc.y + 90;
    const span = daysBetween(work.from, work.to);
    const most = Math.max(1, ...work.items.map(changed));
    const start = Date.parse(work.from);
    for (const i of work.items) {
      const day = Math.floor((Date.parse(i.at) - start) / 86_400_000);
      const x = SIDE + 2 + ((W - 4) * Math.min(Math.max(day, 0), span - 1)) / Math.max(1, span - 1);
      const height = 8 + Math.sqrt(changed(i) / most) * 56;
      doc
        .moveTo(x, base)
        .lineTo(x, base - height)
        .lineWidth(2)
        .lineCap("round")
        .strokeColor(MARK)
        .stroke();
    }
    doc.lineCap("butt");
    rule(base + 0.5, INK);
    write(written(work.from), { size: 8, colour: MUTED, y: base + 5, width: W / 2 });
    write(written(work.to), { size: 8, colour: MUTED, y: base + 5, align: "right" });
    doc.y = base + 28;

    const kinds = new Map<WorkKind, number>();
    for (const i of listed) kinds.set(kindOf(i.title), (kinds.get(kindOf(i.title)) ?? 0) + 1);
    const shares = [...kinds].sort((a, b) => b[1] - a[1]);
    if (shares.length > 0) {
      const bar = doc.y;
      let x = SIDE;
      shares.forEach(([, count], i) => {
        const w = (count / listed.length) * W;
        doc
          .roundedRect(x, bar, Math.max(1, w - 2), 9, 1.5)
          .fill(SHADES[Math.min(i, SHADES.length - 1)]!);
        x += w;
      });
      doc.y = bar + 15;
      write(shares.map(([kind, count]) => `${grouped(count)} ${KINDS[kind]}`).join("     "), {
        size: 9,
        colour: SOFT,
      });
      doc.y += 14;
    }

    const by = new Map<string, WorkItem[]>();
    for (const i of listed) by.set(i.repo, [...(by.get(i.repo) ?? []), i]);
    const repositories = [...by].sort((a, b) => b[1].length - a[1].length);
    for (const [repo, items] of repositories) {
      ensure(70);
      rule(doc.y);
      const top = doc.y + 12;
      write(repo, { f: "semi", size: 12, y: top, width: W - 60, one: true });
      write(grouped(items.length), { f: "semi", size: 10, y: top + 1, align: "right" });
      doc.y = top + 22;
      for (const i of items.sort((a, b) => b.at.localeCompare(a.at))) {
        doc.font("text").fontSize(9.5);
        const tall = doc.heightOfString(i.title, { width: W - 160 });
        ensure(tall + 20);
        const y = doc.y;
        write(written(i.at, year), { size: 8, colour: MUTED, y: y + 1, width: 84, one: true });
        write(i.title, { size: 9.5, x: SIDE + 90, y, width: W - 160, link: i.url });
        if (i.additions !== null)
          write(`+${grouped(i.additions)} −${grouped(i.deletions ?? 0)}`, {
            size: 7.5,
            colour: MUTED,
            x: SIDE + 90,
            y: y + tall + 1,
            width: W - 160,
          });
        write(i.number === null ? (i.sha ?? "").slice(0, 7) : `#${i.number}`, {
          size: 8,
          colour: SOFT,
          x: right - 60,
          y: y + 1,
          width: 60,
          align: "right",
          link: i.url,
        });
        doc.y = y + tall + 15;
        rule(doc.y - 4, SUBTLE);
      }
      doc.y += 8;
    }
    if (counted > 0) {
      ensure(48);
      rule(doc.y);
      const top = doc.y + 12;
      write("Private work", { f: "semi", size: 12, y: top, width: 100 });
      write("its names and titles are left out", {
        size: 9,
        colour: SOFT,
        x: SIDE + 100,
        y: top + 3,
        width: W - 160,
      });
      write(grouped(counted), { f: "semi", size: 10, y: top + 1, align: "right" });
      doc.y = top + 24;
    }
  }

  const range = doc.bufferedPageRange();
  const read = written(new Date(work.at * 1000).toISOString(), true);
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 38;
    rule(y - 8);
    write(
      `Counted by commitscape from the history on GitHub, ${read} · ${site.replace(/^https?:\/\//, "")}/u/${work.login}/work`,
      {
        size: 7.5,
        colour: MUTED,
        y,
        width: W - 50,
        one: true,
        link: `${site}/u/${work.login}/work`,
      },
    );
    write(`${p - range.start + 1} of ${range.count}`, {
      size: 7.5,
      colour: MUTED,
      y,
      align: "right",
      one: true,
    });
  }
  doc.end();
  return done;
}
