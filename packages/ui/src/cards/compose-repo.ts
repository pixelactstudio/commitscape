import type {
  AgeCardData,
  LandCardData,
  OrganisationCardData,
  PeopleCardData,
  ReleaseCardData,
  RepoCardData,
  RepoNumbersCardData,
  RepoStripCardData,
  RepositoryCardData,
} from "@commitscape/data";
import { halfWords } from "../drawings/codeAgeLayout";
import { num, short } from "../drawings/format";
import { sum } from "../drawings/math";
import { codeArt, projectsArt } from "./art-land";
import { logoArt, releaseArt, strataArt, strataOf, tileArt } from "./art-marks";
import { hillsArt, ridgeArt } from "./art-time";
import { dateWords, monthWords } from "./compose-person";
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
import { CARD_SIZE, sizeOf, STRIP_SIZE } from "./kinds";
import { fill, path, stroke } from "./svg";
import { text } from "./text";
import { band, HALF } from "./zones";

const DAY = 86_400;

const full = (repo: RepoCardData) => `${repo.owner}/${repo.name}`;
const repoPath = (repo: RepoCardData) => `/gh/${full(repo)}`;

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

export function repository(data: RepositoryCardData, ctx: DrawContext, narrow: boolean): Draft {
  const s = sheet(ctx, narrow);
  const busiest = [...data.folders]
    .sort((a, b) => sum(b.counts) - sum(a.counts))
    .slice(0, narrow ? 4 : 5)
    .reverse();
  if (data.commits > 0 && busiest.length)
    draw(
      s,
      narrow ? band(344, 86, 192) : band(480, 82, 198),
      hillsArt(
        s.p,
        s.g,
        busiest,
        narrow
          ? { width: 344, first: 140, step: 12, amp: 50, foot: 190.5 }
          : { width: 480, first: 140, step: 14, amp: 56, foot: 196.5 },
      ),
    );
  who(
    s,
    { repo: data.repo },
    narrow ? data.repo.name : full(data.repo),
    `12 months to ${dateWords(data.until / DAY)}`,
  );
  const value = num(data.commits);
  const unit = narrow
    ? `${plural(data.commits, "commit")} in 12 months`
    : `${plural(data.commits, "commit")} by ${num(data.people)} ${plural(data.people, "person", "people")}`;
  figure(s, value, unit, "right");
  if (!data.commits) nothing(s, "No commit in the last 12 months.");
  mark(s, repoPath(data.repo), 208);
  return done(s, sizeOf("repository", narrow), {
    alt: `${full(data.repo)}, ${value} ${unit}`,
    title: data.repo.name,
    line: `${value} ${plural(data.commits, "commit")}`,
    path: repoPath(data.repo),
  });
}

export function people(data: PeopleCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  who(s, { repo: data.repo }, full(data.repo), "Who made it, 12 months");
  const shown = data.people.slice(0, 7);
  const most = Math.max(1, ...shown.map((p) => p.commits));
  const sizes = shown.map((p) => Math.round(26 + Math.sqrt(p.commits / most) * 52));
  const room = 432 - 8 * Math.max(0, shown.length - 1);
  const scale = Math.min(1, room / Math.max(1, sum(sizes)));
  let x = 24;
  shown.forEach((person, i) => {
    const size = Math.round(sizes[i]! * scale);
    s.items.push(
      photo(s, ctx.options.photo ? person : { ...person, login: null }, x, 172 - size, size),
      text(num(person.commits), "label12m", "text-secondary", x + size / 2, 176, {
        align: "center",
      }),
    );
    x += size + 8;
  });
  figure(s, num(data.total), plural(data.total, "person", "people"), "right");
  if (!shown.length) nothing(s, "No commit in the last 12 months.");
  mark(s, repoPath(data.repo));
  return done(s, CARD_SIZE, {
    alt: `${full(data.repo)}, made by ${num(data.total)} ${plural(data.total, "person", "people")} in 12 months`,
    title: `Who made ${data.repo.name}`,
    line: `${num(data.total)} ${plural(data.total, "person", "people")}`,
    path: repoPath(data.repo),
  });
}

export function land(data: LandCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  draw(s, HALF, codeArt(s.p, { ...HALF, files: data.files, rest: data.rest }));
  who(s, { repo: data.repo }, full(data.repo), "Every file by its lines", 160);
  const value = short(data.lines);
  const unit = `${plural(data.lines, "line")} in ${num(data.folders)} ${plural(data.folders, "folder")}`;
  if (data.files.length) figure(s, value, unit, "left");
  else nothing(s, "There is no code to draw yet.");
  mark(s, repoPath(data.repo), 206, 225);
  return done(s, CARD_SIZE, {
    alt: `${full(data.repo)}, ${value} ${unit}. Each file is a column as tall as its lines, stronger the more often it changed.`,
    title: `${data.repo.name} from the air`,
    line: `${value} ${unit}`,
    path: repoPath(data.repo),
  });
}

export function age(data: AgeCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  const periods = data.periods;
  const strata = periods
    ? strataOf(
        periods.labels.map((_, i) => i),
        periods.counts,
        periods.labels,
      )
    : strataOf(data.years, data.counts);
  const drawn = strataArt(s.p, strata, {
    x: 264,
    y: 0,
    width: 216,
    height: 240,
  });
  draw(s, { x: 264, y: 0, width: 216, height: 240 }, drawn.art);
  const what = data.by === "lines" ? "Lines" : "Files";
  who(s, { repo: data.repo }, full(data.repo), `${what} by ${periods?.step ?? "year"}`, 140);
  const made = data.by === "lines" ? "written" : "added";
  const last = periods?.labels.at(-1) ?? String(data.years.at(-1) ?? data.before.year);
  const share = data.total ? Math.round((data.before.count * 100) / data.total) : 0;
  const single = periods ? periods.labels.length < 2 : share === 0;
  const middle = periods?.middle ?? null;
  const half = periods && middle !== null && !single ? halfWords(periods.at, middle) : null;
  const value = half ? "Half" : single ? "All" : `${share}%`;
  const unit = half
    ? `${made} ${half}`
    : single
      ? `${made} in ${last}`
      : `${made} before ${data.before.year}`;
  if (data.total) figure(s, value, unit, "left");
  else nothing(s, "There is no code to date yet.");
  tags(s, drawn.tags);
  mark(s, repoPath(data.repo), 206, 210);
  return done(s, CARD_SIZE, {
    alt: `${full(data.repo)}, ${value.toLowerCase()} of its ${what.toLowerCase()} ${unit}`,
    title: `How old ${data.repo.name} is`,
    line: half || single ? `${value} ${unit}` : `${share}% from before ${data.before.year}`,
    path: repoPath(data.repo),
  });
}

export function release(data: ReleaseCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  const drawn = releaseArt(s.p, data.build, { width: 480, height: 116, y: 80 });
  draw(s, band(480, 78, 198), drawn.art);
  const name = `${data.repo.name} ${data.tag}`;
  who(
    s,
    { repo: data.repo },
    name,
    `${dateWords(data.at / DAY)} ${new Date(data.at * 1000).getUTCFullYear()}`,
    200,
  );
  const value = `${num(data.commits)} ${plural(data.commits, "commit")}`;
  const unit = `by ${num(data.people)} ${plural(data.people, "person", "people")}${
    data.days ? ` in ${num(data.days)} ${plural(data.days, "day")}` : ""
  }`;
  figure(s, value, unit, "right");
  tags(s, drawn.tags);
  mark(s, repoPath(data.repo));
  return done(s, CARD_SIZE, {
    alt: `${name}, ${value} ${unit}`,
    title: name,
    line: value,
    path: repoPath(data.repo),
  });
}

export function repoNumbers(data: RepoNumbersCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  draw(
    s,
    band(480, 124, 200),
    ridgeArt(s.p, s.g, data.repo.weeks ?? [], { width: 480, base: 196, height: 70 }),
  );
  who(
    s,
    { repo: data.repo },
    full(data.repo),
    data.since ? `Since ${monthWords(data.since / DAY)}` : null,
  );
  const list: [string, string][] = [
    ...(data.stars === null
      ? []
      : [[num(data.stars), plural(data.stars, "star")] as [string, string]]),
    [short(data.lines), plural(data.lines, "line")],
    [num(data.people), plural(data.people, "person", "people")],
    [num(data.releases), plural(data.releases, "release")],
  ];
  list.forEach(([value, unit], i) => {
    s.items.push(
      text(value, "figure20", "text-primary", 24 + i * 112, 74),
      text(unit, "small13", "text-secondary", 24 + i * 112, 100),
    );
  });
  mark(s, repoPath(data.repo));
  return done(s, CARD_SIZE, {
    alt: `${full(data.repo)}: ${list.map(([v, u]) => `${v} ${u}`).join(", ")}`,
    title: `${data.repo.name} in numbers`,
    line: list[0]!.join(" "),
    path: repoPath(data.repo),
  });
}

export function repoStrip(data: RepoStripCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  s.art.push(tileArt(s.p, data.repo.weeks, 22, 22, 44));
  const line = [
    data.language,
    data.licence,
    data.stars === null ? null : `${num(data.stars)} ${plural(data.stars, "star")}`,
  ]
    .filter(Boolean)
    .join(", ");
  const faces = ctx.options.photo ? data.faces.slice(0, 5) : [];
  const left = 480 - 64 - faces.length * 24 - 8;
  const room = (faces.length ? left : 432) - 78 - 12;
  s.items.push(
    text(full(data.repo), "body14m", "text-primary", 78, 23, { width: room }),
    text(line, "small13", "text-secondary", 78, 43, { width: room }),
    ...faces.map((login, i) =>
      photo(s, { login, name: login ?? "?" }, left + i * 24, 28, 32, true),
    ),
  );
  s.art.push(logoArt(s.p, 448, 16, 16));
  return done(s, STRIP_SIZE, {
    alt: `${full(data.repo)}${line ? `, ${line}` : ""}`,
    title: "Strip",
    line,
    path: repoPath(data.repo),
  });
}

const BUILDING =
  "M3 21h18M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M9.5 8h1M13.5 8h1M9.5 12h1M13.5 12h1M10 21v-4h4v4";

export function organisation(data: OrganisationCardData, ctx: DrawContext): Draft {
  const s = sheet(ctx, false);
  draw(s, HALF, projectsArt(s.p, { ...HALF, projects: data.projects }));
  s.art.push(
    `<rect x="24" y="24" width="36" height="36" rx="8" ${fill(s.p, "surface-selected")}/>` +
      `<g transform="translate(32 32) scale(${20 / 24})">${path(BUILDING, `${stroke(s.p, "text-primary", 1.8)} stroke-linecap="round" stroke-linejoin="round"`)}</g>`,
  );
  s.items.push(
    text(data.owner, "heading16", "text-primary", 72, 22, { width: 160 }),
    text("Projects read here", "small13", "text-secondary", 72, 44),
  );
  const count = data.projects.length;
  const value = num(count);
  const unit = `${plural(count, "project")}, ${short(data.lines)} ${plural(data.lines, "line")}`;
  if (count) figure(s, value, unit, "left");
  else nothing(s, "No public project of theirs is read here yet.");
  const at = `/org/${data.owner}`;
  mark(s, at, 206, 225);
  return done(s, CARD_SIZE, {
    alt: `${data.owner}, ${value} ${unit}`,
    title: data.owner,
    line: `${value} ${plural(count, "project")}`,
    path: at,
  });
}
