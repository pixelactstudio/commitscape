import { plainMarkdown } from "../code/markdown";
import { titleOf, type NoteGroup } from "./model";

const LEAD_PARTS = 2;
const LEAD_LETTERS = 600;
const SAID_LETTERS = 300;
const ITEM_LETTERS = 1000;

const HEADING = /^#{1,6}\s/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const NOT_WORDS = /^\s*(?:>|\||```|~~~|!\[|\[!\[|[-*_=]{3,}\s*$)/;
const CHANGELOG = /^\W*full changelog\b/i;

const blocksOf = (text: string): string[] =>
  text
    .replace(/^(#{1,6}\s.*)$/gm, "\n$1\n")
    .split(/\n[ \t]*\n/)
    .map((b) => b.trim())
    .filter((b) => b !== "" && !CHANGELOG.test(b));

/** What a release's description says before its lists: its first paragraphs, with the headings over them left out, and whether it goes on after them. */
export function leadOf(body: string): { lead: string; more: boolean } {
  const blocks = blocksOf(plainMarkdown(body).replace(/\r\n?/g, "\n"));
  const lead: string[] = [];
  let at = 0;
  for (; at < blocks.length && lead.length < LEAD_PARTS; at++) {
    const block = blocks[at]!;
    if (HEADING.test(block)) {
      if (lead.length > 0) break;
      continue;
    }
    if (ITEM.test(block) || NOT_WORDS.test(block)) break;
    const lines = block.split("\n");
    const list = lines.findIndex((l) => ITEM.test(l));
    const words = (list < 0 ? lines : lines.slice(0, list)).join("\n");
    if (/:\s*$/.test(words)) break;
    if (lead.length > 0 && lead.join("").length + words.length > LEAD_LETTERS) break;
    lead.push(words);
    if (list >= 0) break;
  }
  return { lead: lead.join("\n\n"), more: blocks.slice(at).some((b) => !HEADING.test(b)) };
}

const plain = (item: string): string =>
  item
    .slice(0, ITEM_LETTERS)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\bthanks,?\s+@[\w[\]-]+(?:(?:,|\s+and)\s+@[\w[\]-]+)*\s*!?/gi, "")
    .replace(/\bby\s+@[\w[\]-]+(?:(?:,|\s+and)\s+@[\w[\]-]+)*/gi, "")
    .replace(/#\d+/g, "")
    .replace(/(^|[\s([`])(?=[a-f]*\d)[0-9a-f]{7,40}(?=$|[\s)\]`,.:])/g, "$1")
    .replace(/`/g, "")
    .replace(/(\*\*|__)(?=\S)(.+?)\1/g, "$2")
    .replace(/(?<![\w*])\*(\S[^*]*)\*(?![\w*])/g, "$1")
    .replace(/(?<!\w)_(\S[^_]*)_(?!\w)/g, "$1")
    .replace(/\([\s,;]*\)|\[\s*\]/g, "")
    .replace(/\bin\s*$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:;.–—-]+|[\s,:;–—-]+$/g, "");

/** The words of a release's description about each pull request: of each item of its lists that names exactly one, without its links, authors and commits. */
export function saidOf(body: string): Map<number, string> {
  const out = new Map<number, string>();
  const items: string[] = [];
  let open = false;
  for (const line of plainMarkdown(body).split(/\r\n?|\n/)) {
    if (ITEM.test(line)) {
      items.push(line.replace(ITEM, ""));
      open = true;
    } else if (open && /^\s+\S/.test(line)) items[items.length - 1] += ` ${line.trim()}`;
    else open = false;
  }
  for (const item of items) {
    const named = new Set(
      [...item.matchAll(/(?:#|\/pull\/)(\d{1,9})\b/g)].map((found) => Number(found[1])),
    );
    const [pull] = named;
    if (pull === undefined || named.size > 1 || out.has(pull)) continue;
    const words = plain(item);
    if (words) out.set(pull, words);
  }
  return out;
}

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** What stands under a note: what the description says of it beyond its title, or null when that is nothing new. */
export function underNote(title: string, said: string | undefined): string | null {
  if (!said) return null;
  const words = titleOf(said);
  const begins =
    words.toLowerCase().startsWith(title.toLowerCase()) &&
    !/^[\p{L}\p{N}]/u.test(words.slice(title.length));
  const rest = begins
    ? words.slice(title.length).replace(/^[\s,:;.!–—-]+/, "")
    : words;
  const known = new Set(wordsIn(title));
  if (wordsIn(rest).every((w) => known.has(w))) return null;
  const shown = rest.charAt(0).toUpperCase() + rest.slice(1);
  return shown.length > SAID_LETTERS ? `${shown.slice(0, SAID_LETTERS).trimEnd()}…` : shown;
}

/** The notes with what the release's description says of each beneath it. */
export function withWords(groups: readonly NoteGroup[], body: string | null | undefined) {
  if (!body) return groups;
  const said = saidOf(body);
  return groups.map((g) => ({
    ...g,
    items: g.items.map((i) =>
      i.pull === null ? i : { ...i, words: underNote(i.title, said.get(i.pull)) },
    ),
  }));
}
