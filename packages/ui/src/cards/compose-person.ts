import type { PersonCardData, PlaceCardData, VersusCardData } from "@commitscape/data";
import { MONTHS, num, short } from "../drawings/format";
import { sum, type Point } from "../drawings/math";
import { fill } from "./svg";
import { erosionArt, languagesArt, logoArt, seedsArt, standingArt } from "./art-marks";
import { islandsArt } from "./art-land";
import {
  daysArt,
  postsArt,
  ridgeArt,
  ringArt,
  ringYears,
  shorelineArt,
  spineArt,
} from "./art-time";
import {
  done,
  draw,
  figure,
  mark,
  nothing,
  photo,
  sheet,
  tags,
  who,
  type DrawContext,
  type Draft,
} from "./draft";
import { CARD_SIZE, PREVIEW_SIZE, sizeOf, STRIP_SIZE } from "./kinds";
import { text } from "./text";
import { band, HALF, HALF_NARROW, squareIn } from "./zones";

const DAY = 86_400_000;

/** Under this many contributions a year is drawn as posts, one a day. */
export const LITTLE = 40;

export const dateWords = (day: number): string => {
  const date = new Date(day * DAY);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
};

export const monthWords = (day: number): string => {
  const date = new Date(day * DAY);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

export const ordinal = (n: number): string => {
  const tail = n % 100;
  const end =
    tail >= 11 && tail <= 13
      ? "th"
      : n % 10 === 1
        ? "st"
        : n % 10 === 2
          ? "nd"
          : n % 10 === 3
            ? "rd"
            : "th";
  return `${num(n)}${end}`;
};

const yearOf = (data: PersonCardData) => data.days.slice(-365);
const yearTotal = (data: PersonCardData) => sum(yearOf(data));
const firstDayOf = (data: PersonCardData) => {
  const at = data.days.findIndex((v) => v > 0);
  return at < 0 ? data.end : data.end - (data.days.length - 1 - at);
};
const profilePath = (data: PersonCardData) => `/u/${data.person.login}`;

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

type Person = (data: PersonCardData, ctx: DrawContext, narrow: boolean) => Draft;

const years: Person = (data, ctx, narrow) => {
  const s = sheet(ctx, narrow);
  const rings = ringYears(data.days, data.end);
  const total = sum(data.days);
  const single = rings.length === 1;
  if (rings.length) {
    const box = squareIn(narrow ? HALF_NARROW : HALF);
    draw(s, box, ringArt(s.p, rings, box.width, box.x, box.y));
  }
  who(
    s,
    { person: data.person },
    data.person.name,
    single
      ? `On GitHub since ${monthWords(firstDayOf(data)).split(" ")[0]}`
      : `@${data.person.login}`,
    148,
  );
  const value = num(total);
  const unit = !rings.length
    ? "contributions"
    : single
      ? `${plural(total, "contribution")} in the first year`
      : `contributions in ${rings.length} years`;
  if (rings.length)
    figure(
      s,
      value,
      narrow ? (single ? "this first year" : `in ${rings.length} years`) : unit,
      "left",
    );
  else nothing(s, "Nothing public to draw yet.");
  mark(s, profilePath(data));
  return done(s, sizeOf("years", narrow), {
    alt: `${data.person.name}, ${value} ${unit}`,
    title: single ? "The first year" : "Every year",
    line: single ? `${value} so far` : `${value} in ${rings.length} years`,
    path: profilePath(data),
  });
};

const year: Person = (data, ctx, narrow) => {
  const s = sheet(ctx, narrow);
  const days = yearOf(data);
  const total = yearTotal(data);
  const width = sizeOf("year", narrow).width;
  const little = total < LITTLE;
  const box = band(width, narrow ? 84 : 78, narrow ? 196 : 198);
  if (total > 0 && little)
    draw(
      s,
      box,
      postsArt(s.p, days, { width, base: narrow ? 188 : 176, up: narrow ? 72 : 78, end: data.end }),
    );
  else if (total > 0) {
    const repositories = data.repositories.some((r) => r.made.some((v) => v > 0))
      ? data.repositories
      : [{ made: days, reviewed: [] }];
    draw(
      s,
      box,
      shorelineArt(s.p, s.g, {
        repositories,
        width,
        base: narrow ? 166 : 172,
        amp: narrow ? 72 : 84,
        end: data.end,
      }),
    );
  }
  who(
    s,
    { person: data.person },
    data.person.name,
    little && total > 0
      ? `Since ${monthWords(firstDayOf(data))}`
      : `12 months to ${dateWords(data.end)}`,
  );
  const value = num(total);
  const unit = plural(total, "contribution");
  figure(s, value, narrow ? "this year" : unit, "right");
  if (!total) nothing(s, "Nothing public in the last 12 months.");
  mark(s, profilePath(data), narrow ? 206 : little ? 206 : 210);
  return done(s, sizeOf("year", narrow), {
    alt: `${data.person.name}, ${value} ${unit} in 12 months`,
    title: little && total > 0 ? "Every day of it" : "This year",
    line: `${value} ${unit}`,
    path: profilePath(data),
  });
};

const days: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const own = yearOf(data);
  const active = own.filter((v) => v > 0).length;
  draw(s, band(480, 96, 198), daysArt(s.p, own));
  who(s, { person: data.person }, data.person.name, `12 months to ${dateWords(data.end)}`);
  figure(s, num(active), "active days of 365", "right");
  mark(s, profilePath(data), 208);
  return done(s, CARD_SIZE, {
    alt: `${data.person.name}, ${num(active)} active days of 365`,
    title: "Every day",
    line: `${num(active)} active of 365`,
    path: profilePath(data),
  });
};

const exact = (n: number) => (n < 1_000_000 ? num(n) : short(n));

const numbers: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const weeks: number[] = [];
  const first = data.days.findIndex((v) => v > 0);
  for (let end = data.days.length; end > Math.max(0, first); end -= 7)
    weeks.unshift(sum(data.days.slice(Math.max(0, end - 7), end)));
  draw(s, band(480, 124, 200), ridgeArt(s.p, s.g, weeks, { width: 480, base: 196, height: 70 }));
  const span = ringYears(data.days, data.end).length;
  who(
    s,
    { person: data.person },
    data.person.name,
    span > 1 ? `${span} years, public work` : "Public work",
  );
  const list: [string, string][] = [
    [num(data.totals.prsMerged), "merged"],
    [num(data.totals.reviews), plural(data.totals.reviews, "review")],
    ...(data.surviving
      ? [
          [
            exact(data.surviving.lines),
            data.surviving.lines === 1 ? "line still runs" : "lines still run",
          ] as [string, string],
        ]
      : []),
    [num(data.totals.contributions), plural(data.totals.contributions, "contribution")],
  ];
  const step = 432 / list.length;
  list.forEach(([value, unit], i) => {
    s.items.push(
      text(value, "figure20", "text-primary", 24 + i * step, 74, { width: step - 8 }),
      text(unit, "small13", "text-secondary", 24 + i * step, 100, { width: step - 8 }),
    );
  });
  mark(s, profilePath(data));
  return done(s, CARD_SIZE, {
    alt: `${data.person.name}: ${list.map(([v, u]) => `${v} ${u}`).join(", ")}`,
    title: "In numbers",
    line: `${num(data.totals.prsMerged)} merged`,
    path: profilePath(data),
  });
};

const where: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const repositories = data.repositories.map((r) => ({
    name: r.name,
    days: r.made.map((v, i) => v + (r.reviewed[i] ?? 0)),
  }));
  const busy = sum(repositories.flatMap((r) => r.days));
  const little = busy < LITTLE;
  draw(
    s,
    HALF,
    islandsArt(s.p, repositories, little ? { ...HALF, cell: 13, rise: 32 } : { ...HALF, rise: 40 }),
  );
  who(s, { person: data.person }, data.person.name, "12 months", 160);
  const count = data.repositoryCount;
  const unit = plural(count, "repository", "repositories");
  if (busy) figure(s, num(count), unit, "left");
  else nothing(s, "No repository read for the last 12 months yet.");
  mark(s, profilePath(data));
  return done(s, CARD_SIZE, {
    alt: `${data.person.name}, work in ${num(count)} ${unit} in 12 months`,
    title: "Where it went",
    line: `${num(count)} ${unit}`,
    path: profilePath(data),
  });
};

const languages: Person = (data, ctx, narrow) => {
  const s = sheet(ctx, narrow);
  const { years: spanned, list } = data.languages;
  const at = spanned.length - 1;
  const latest = list
    .map((l) => ({ name: l.name, commits: l.values[at] ?? 0 }))
    .sort((a, b) => b.commits - a.commits)[0];
  const all = sum(list.map((l) => l.values[at] ?? 0));
  const share = latest && all ? `${Math.round((latest.commits * 100) / all)}%` : null;
  const drawn = languagesArt(s.p, list, {
    width: sizeOf("languages", narrow).width,
    height: narrow ? 106 : 120,
    y: narrow ? 84 : 76,
  });
  draw(s, band(sizeOf("languages", narrow).width, narrow ? 82 : 74, narrow ? 190 : 198), drawn.art);
  who(
    s,
    { person: data.person },
    data.person.name,
    spanned.length ? `Languages since ${spanned[0]}` : "Languages",
    150,
  );
  if (share && latest) {
    if (narrow) figure(s, share, latest.name, "right");
    else
      figure(
        s,
        `${share} ${latest.name}`,
        spanned[at] === new Date(data.end * DAY).getUTCFullYear()
          ? "this year"
          : `in ${spanned[at]}`,
        "right",
      );
  } else nothing(s, "No language read yet.");
  if (!narrow) tags(s, drawn.tags);
  mark(s, profilePath(data));
  const line = share && latest ? `${share} ${latest.name}` : "No language read yet";
  return done(s, sizeOf("languages", narrow), {
    alt: `${data.person.name}, ${line}`,
    title: "Languages",
    line,
    path: profilePath(data),
  });
};

const still: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const kept = data.surviving;
  const written = kept?.years ?? [];
  draw(
    s,
    { x: 232, y: 68, width: 224, height: 130 },
    erosionArt(s.p, written.slice(-10), { x: 232, y: 68, width: 224, height: 128 }),
  );
  who(
    s,
    { person: data.person },
    data.person.name,
    written.length ? `Lines since ${written[0]![0]}` : "Lines in public repositories",
  );
  let line = "Lines not counted yet";
  if (kept) {
    const share =
      kept.added && kept.lines <= kept.added
        ? `${Math.round((kept.lines * 100) / kept.added)}%`
        : null;
    const value = share ?? short(kept.lines);
    const unit = share
      ? `of ${short(kept.added!)} ${kept.added === 1 ? "line" : "lines"} still run`
      : `${plural(kept.lines, "line")} still ${kept.lines === 1 ? "runs" : "run"}`;
    figure(s, value, unit, "left");
    line = share ? `${share} of your lines` : `${value} ${unit}`;
  } else nothing(s, "Their lines are not counted yet.");
  mark(s, profilePath(data));
  return done(s, CARD_SIZE, {
    alt: `${data.person.name}, ${kept ? line.replace("your lines", "their lines still run") : line}`,
    title: "What still runs",
    line,
    path: profilePath(data),
  });
};

const MOST_MARKS = 400;

const works: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const work = data.work;
  who(s, { person: data.person }, data.person.name, "All public work", 160);
  if (work) {
    const marks = work.marks.slice(0, 2);
    const most = Math.max(1, ...marks.map((m) => m.value));
    const each = Math.max(1, Math.ceil(most / MOST_MARKS));
    const sizes = marks.map((m) => Math.max(40, Math.round(132 * Math.sqrt(m.value / most))));
    const fit = Math.min(1, (HALF.width - 12 * (marks.length - 1)) / sum(sizes));
    let x = HALF.x;
    marks.forEach((m, i) => {
      const size = Math.round(sizes[i]! * fit);
      draw(
        s,
        { x, y: 40 + (132 - size) / 2, width: size, height: size },
        seedsArt(s.p, Math.round(m.value / each), {
          x,
          y: 40 + (132 - size) / 2,
          size,
          radius: 2.9,
          tones: [[1, i === 0 ? "data-amount-6" : "data-amount-3"]],
        }),
      );
      s.art.push(
        `<circle cx="${x + 4}" cy="${190}" r="4" ${fill(s.p, i === 0 ? "data-amount-6" : "data-amount-3")}/>`,
      );
      s.items.push(
        text(`${num(m.value)} ${m.label}`, "small13", "text-primary", x + 14, 181, {
          width: 96,
        }),
      );
      x += 112;
    });
    figure(s, work.title, work.why, "left");
  } else nothing(s, "None of the rules fits yet.");
  mark(s, profilePath(data));
  const line = work?.title ?? "No rule fits yet";
  return done(s, CARD_SIZE, {
    alt: work ? `${data.person.name}, ${work.title}: ${work.why}` : `${data.person.name}, ${line}`,
    title: "How you work",
    line,
    path: profilePath(data),
  });
};

const MOST_SEEDS = 2_000;
const MOST_UNIT = 33;

const milestone: Person = (data, ctx, narrow) => {
  const s = sheet(ctx, narrow);
  const reached = data.milestone;
  const count = reached?.count ?? null;
  const each = count ? Math.max(1, Math.ceil(count / MOST_SEEDS)) : 1;
  const box = squareIn(narrow ? HALF_NARROW : HALF);
  if (count)
    draw(s, box, seedsArt(s.p, Math.round(count / each), { x: box.x, y: box.y, size: box.width }));
  else if (reached) {
    const rings = ringYears(data.days, data.end);
    draw(s, box, ringArt(s.p, rings, box.width, box.x, box.y));
  }
  who(
    s,
    { person: data.person },
    data.person.name,
    reached?.at
      ? `${dateWords(Date.parse(reached.at) / DAY)} ${reached.at.slice(0, 4)}`
      : "A milestone",
    160,
  );
  let line = "No milestone yet";
  const what = reached?.unit;
  if (count && what) {
    const seeded = each > 1 ? `${what}, a seed for ${num(each)}` : `${what}, a seed for each`;
    figure(s, num(count), narrow || seeded.length > MOST_UNIT ? what : seeded, "left");
    line = `${num(count)} ${what}`;
  } else if (reached) {
    s.items.push(
      text(reached.title, "heading16", "text-primary", narrow ? 18 : 24, narrow ? 100 : 130, {
        width: narrow ? 160 : 220,
        lines: 3,
      }),
    );
    line = reached.title;
  } else nothing(s, "No milestone reached yet.");
  mark(s, profilePath(data));
  return done(s, sizeOf("milestone", narrow), {
    alt: `${data.person.name}, ${line}`,
    title: count && what ? `${num(count)} ${what}` : "A milestone",
    line: reached?.at ? `Reached ${dateWords(Date.parse(reached.at) / DAY)}` : line,
    path: profilePath(data),
  });
};

function oneLine(data: PersonCardData): string {
  const total = yearTotal(data);
  const top = data.repositories.find((r) => r.made.some((v) => v > 0))?.name;
  return `${num(total)} ${plural(total, "contribution")} in 12 months${top ? `, mostly in ${top}` : ""}`;
}

const strip: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const rings = ringYears(data.days, data.end);
  if (rings.length) {
    const box = { x: 16, y: 4, width: 80, height: 80 };
    draw(s, box, ringArt(s.p, rings, box.width, box.x, box.y));
  }
  const line = oneLine(data);
  s.items.push(
    text(data.person.name, "body14m", "text-primary", 112, 23, { width: 320 }),
    text(line, "small13", "text-secondary", 112, 43, { width: 350 }),
  );
  s.art.push(logoArt(s.p, 448, 16, 16));
  return done(s, STRIP_SIZE, {
    alt: `${data.person.name}, ${line}`,
    title: "Strip",
    line,
    path: profilePath(data),
  });
};

const preview: Person = (data, ctx) => {
  const s = sheet(ctx, false);
  const rings = ringYears(data.days, data.end);
  const single = rings.length === 1;
  if (rings.length) {
    const box = { x: 330, y: 24, width: 246, height: 246 };
    draw(s, box, ringArt(s.p, rings, box.width, box.x, box.y));
  }
  const total = sum(data.days);
  const line = !rings.length
    ? "Nothing public to draw yet"
    : single
      ? `${num(total)} ${plural(total, "contribution")} since ${monthWords(firstDayOf(data)).split(" ")[0]}`
      : `${num(total)} contributions in ${rings.length} years`;
  const shown = ctx.options.photo;
  if (shown) s.items.push(photo(s, data.person, 36, 36, 56));
  const top = shown ? 108 : 36;
  s.items.push(
    text(data.person.name, "title36", "text-primary", 36, top, { width: 284 }),
    text(line, "heading20", "text-secondary", 36, top + 46, { width: 280, lines: 2 }),
    text("commitscape", "heading20", "text-primary", 69, 255),
  );
  s.art.push(logoArt(s.p, 36, 256, 24));
  return done(
    s,
    PREVIEW_SIZE,
    { alt: `${data.person.name}, ${line}`, title: "Link preview", line, path: profilePath(data) },
    0,
  );
};

export const PERSON = {
  years,
  year,
  days,
  numbers,
  where,
  languages,
  still,
  works,
  milestone,
  strip,
  preview,
};

export function place(data: PlaceCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  const repo = `${data.repo.owner}/${data.repo.name}`;
  const path = `/u/${data.person.login}/${repo}`;
  draw(s, band(480, 76, 200), standingArt(s.p, data.commits, data.at, 480));
  who(s, { person: data.person }, data.person.name, `${repo}, 12 months`);
  const line =
    data.at === null
      ? "No commit in 12 months"
      : `${ordinal(data.at + 1)} of ${num(data.commits.length)}`;
  if (data.at === null) figure(s, "Not yet", "no commit here in 12 months", "right");
  else figure(s, line, "by commits", "right");
  mark(s, path);
  return done(s, CARD_SIZE, {
    alt: `${data.person.name} in ${repo}, ${line} by commits in 12 months`,
    title: "Your place",
    line,
    path,
  });
}

export function versus(data: VersusCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  const path = `/vs/${data.a.login}/${data.b.login}`;
  draw(
    s,
    band(480, 68, 198),
    `<g transform="translate(0 68)">${spineArt(s.p, s.g, data.a.days, data.b.days, { width: 480, height: 130 })}</g>`,
  );
  const words = (n: number) => `${num(n)} ${plural(n, "contribution")}`;
  const shown = ctx.options.photo;
  const points: Point[] = [
    [shown ? 66 : 24, 20],
    [shown ? 414 : 456, 20],
  ];
  if (shown) s.items.push(photo(s, data.a, 24, 23, 32), photo(s, data.b, 424, 23, 32));
  const [left, right] = points as [Point, Point];
  s.items.push(
    text(data.a.name, "body14m", "text-primary", left[0], left[1], { width: 160 }),
    text(words(data.a.contributions), "small13", "text-secondary", left[0], left[1] + 20),
    text(data.b.name, "body14m", "text-primary", right[0], right[1], {
      align: "right",
      width: 160,
    }),
    text(words(data.b.contributions), "small13", "text-secondary", right[0], right[1] + 20, {
      align: "right",
    }),
  );
  mark(s, "/vs");
  return done(s, CARD_SIZE, {
    alt: `${data.a.name}, ${words(data.a.contributions)}, beside ${data.b.name}, ${words(data.b.contributions)}, in 12 months`,
    title: "Versus",
    line: `${data.a.name} and ${data.b.name}`,
    path,
    name: `${data.a.name} and ${data.b.name}`,
    says: `${num(data.a.contributions)} and ${words(data.b.contributions)} in 12 months`,
  });
}
