use std::ops::Range;

use commitscape_core::{
    AuthorId, CommitFlags, CommitKind, CommitMeta, FileChange, Index, Oid, SignatureId,
};

use super::postings::pieces;
use super::NONE;
use crate::mainline::Mainline;
use crate::spread::{joined, spans, spans_of, spread};

const DAY: i64 = 86_400;

const COMMIT_COST: usize = 4;

const BOT: u32 = 1 << 31;

/// Every non-Merge commit a Report counts, oldest first, as columns: a commit's place in them is its position. `at` is where it is in `index.commits`, `who` its author as `person` and `author` read it, `maker` the person who made it when it is no Bulk Commit (`NONE` for one, and for a Bot's), `start` and `size` where its changes are and how many, `slot` the hour of the week it was written in (Monday's first is 0), `zone` its author's offset from UTC as a place in `zones`, and `landed` how long it waited to land (0 the same day, 1 the next, 2 up to 3 days, 3 up to 7, 4 longer). `merges` are the counted Merge Commits, `off` the non-Merge commits only other branches reach and `off_merges` the Merge Commits there, each as its place in `index.commits` and its author. `co` is who co-authored a commit by position, `offset` the Report clock's, and `days` each day of that clock with a commit and the first position on it.
#[derive(Debug, Default)]
pub struct Track {
    pub at: Vec<u32>,
    pub time: Vec<i64>,
    pub who: Vec<u32>,
    pub maker: Vec<u32>,
    pub flags: Vec<u8>,
    pub start: Vec<u32>,
    pub size: Vec<u32>,
    pub kind: Vec<u8>,
    pub slot: Vec<u8>,
    pub zone: Vec<u16>,
    pub landed: Vec<u8>,
    pub zones: Vec<i16>,
    pub merges: Vec<(u32, u32)>,
    pub off: Vec<(u32, u32)>,
    pub off_merges: Vec<(u32, u32)>,
    pub co: Vec<(u32, u32)>,
    pub offset: Option<i32>,
    pub days: Vec<(i64, u32)>,
}

#[derive(Default)]
struct Part {
    track: Track,
    tally: Vec<(i16, u32, u32)>,
}

struct Reader<'i> {
    index: &'i Index,
    mainline: Mainline<'i>,
    limit: u32,
    signers: Vec<u32>,
    helped: Option<Helped>,
}

struct Helped {
    seen: Vec<u64>,
    mask: u32,
}

impl Helped {
    fn of(index: &Index) -> Option<Helped> {
        if index.co_authors.is_empty() {
            return None;
        }
        let bits = (index.co_authors.len() * 16)
            .next_power_of_two()
            .clamp(64, 1 << 28);
        let mut out = Helped {
            seen: vec![0; bits / 64],
            mask: bits as u32 - 1,
        };
        for a in &index.co_authors {
            let bit = start_of(&a.commit) & out.mask;
            if let Some(word) = out.seen.get_mut((bit / 64) as usize) {
                *word |= 1 << (bit % 64);
            }
        }
        Some(out)
    }

    fn may_be(&self, id: &Oid) -> bool {
        let bit = start_of(id) & self.mask;
        self.seen
            .get((bit / 64) as usize)
            .is_some_and(|word| (word >> (bit % 64)) & 1 != 0)
    }
}

fn column<T: Copy + Default + Send + Sync>(
    parts: &[Part],
    of: impl Fn(&Track) -> &Vec<T>,
) -> Vec<T> {
    let pieces = parts.iter().map(|part| (of(&part.track).as_slice(), ()));
    joined(pieces, |&n, ()| n)
}

fn most_used(parts: &[Part]) -> Option<i32> {
    let mut all: Vec<(i16, u32, u32)> = Vec::new();
    for &(minutes, commits, newest) in parts.iter().flat_map(|part| &part.tally) {
        match all.iter_mut().find(|e| e.0 == minutes) {
            Some(e) => {
                e.1 += commits;
                e.2 = newest;
            }
            None => all.push((minutes, commits, newest)),
        }
    }
    all.into_iter()
        .max_by_key(|&(_, commits, newest)| (commits, newest))
        .map(|(minutes, ..)| i32::from(minutes))
}

fn first_where(within: Range<usize>, is_there: impl Fn(usize) -> bool) -> usize {
    let (mut from, mut to) = (within.start, within.end);
    while from < to {
        let middle = from + (to - from) / 2;
        if is_there(middle) {
            to = middle;
        } else {
            from = middle + 1;
        }
    }
    from
}

/// The first four bytes of a commit's id as a number, which sorts as the ids do.
pub fn start_of(id: &Oid) -> u32 {
    let [a, b, c, d, ..] = id.0;
    u32::from_be_bytes([a, b, c, d])
}

/// Each Signature's author as a Track keeps one: the person's number, marked when it is a Bot.
pub fn signers(index: &Index) -> Vec<u32> {
    (0..index.authors.signature_count())
        .map(|s| match index.authors.person_of(SignatureId(s as u32)) {
            Some(a) if index.authors.is_bot(a) => a.0 | BOT,
            Some(a) => a.0,
            None => NONE,
        })
        .collect()
}

impl Reader<'_> {
    fn read(&self, span: Range<usize>) -> Part {
        let commits = self.index.commits.get(span.clone()).unwrap_or_default();
        let mut out = Part {
            track: Track::with_room(commits.len()),
            tally: Vec::new(),
        };
        for (at, c) in (span.start..).zip(commits) {
            let who = self.signers.get(c.signature.idx()).copied().unwrap_or(NONE);
            match (self.mainline.holds(at), c.is_merge()) {
                (true, false) => self.commit(&mut out, at as u32, who, c),
                (true, true) => out.track.merges.push((at as u32, who)),
                (false, false) => out.track.off.push((at as u32, who)),
                (false, true) => out.track.off_merges.push((at as u32, who)),
            }
        }
        out
    }

    fn commit(&self, out: &mut Part, at: u32, who: u32, c: &CommitMeta) {
        let t = &mut out.track;
        let position = t.at.len() as u32;
        let mut flags = 0;
        if c.changes_len > self.limit || c.flags.contains(CommitFlags::BULK) {
            flags |= Track::BULK;
        }
        if c.flags.contains(CommitFlags::BLAME_IGNORED) {
            flags |= Track::IGNORED;
        }
        let written = c.author_clock();
        let day = written.div_euclid(DAY);
        let hour = written.rem_euclid(DAY) / 3600;
        let waited = c.landed_clock().div_euclid(DAY) - day;
        t.at.push(at);
        t.time.push(c.time);
        t.who.push(who);
        let counts = who < BOT && flags & Track::BULK == 0;
        t.maker.push(if counts { who } else { NONE });
        t.flags.push(flags);
        t.start.push(c.changes_start);
        t.size.push(c.changes_len);
        t.kind.push(c.kind as u8);
        t.slot.push(((day + 3).rem_euclid(7) * 24 + hour) as u8);
        t.landed.push(match waited {
            i64::MIN..=0 => 0,
            1 => 1,
            2..=3 => 2,
            4..=7 => 3,
            _ => 4,
        });
        let zone = t.zoned(c.offset_minutes);
        t.zone.push(zone);
        if who < BOT {
            match out.tally.iter_mut().find(|e| e.0 == c.offset_minutes) {
                Some(e) => {
                    e.1 += 1;
                    e.2 = at;
                }
                None => out.tally.push((c.offset_minutes, 1, at)),
            }
        }
        if self.helped.as_ref().is_some_and(|h| h.may_be(&c.id)) {
            t.co.extend(
                self.index
                    .co_authors_of(c)
                    .into_iter()
                    .map(|p| (position, p.0)),
            );
        }
    }
}

impl Track {
    pub const BULK: u8 = 1;

    pub const IGNORED: u8 = 2;

    pub(super) fn read(
        index: &Index,
        mainline: Mainline<'_>,
        limit: u32,
        offset: Option<Option<i32>>,
    ) -> Track {
        let reader = Reader {
            index,
            mainline,
            limit,
            signers: signers(index),
            helped: Helped::of(index),
        };
        let mut parts = spread(pieces(index.commits.len()), |span| reader.read(span));
        let offset = offset.unwrap_or_else(|| most_used(&parts));
        let mut out = match parts.pop() {
            Some(only) if parts.is_empty() => only.track,
            last => {
                parts.extend(last);
                Track::joined(&parts)
            }
        };
        out.offset = offset;
        out.days = out.days_at(offset.unwrap_or(0));
        out
    }

    fn joined(parts: &[Part]) -> Track {
        let mut out = Track::default();
        let mut zones: Vec<Vec<u16>> = Vec::with_capacity(parts.len());
        let mut before = 0;
        for Part { track, .. } in parts {
            zones.push(track.zones.iter().map(|&z| out.zoned(z)).collect());
            out.merges.extend_from_slice(&track.merges);
            out.off.extend_from_slice(&track.off);
            out.off_merges.extend_from_slice(&track.off_merges);
            let helped = track.co.iter().map(|&(p, who)| (p + before, who));
            out.co.extend(helped);
            before += track.len() as u32;
        }
        out.at = column(parts, |t| &t.at);
        out.time = column(parts, |t| &t.time);
        out.who = column(parts, |t| &t.who);
        out.maker = column(parts, |t| &t.maker);
        out.flags = column(parts, |t| &t.flags);
        out.start = column(parts, |t| &t.start);
        out.size = column(parts, |t| &t.size);
        out.kind = column(parts, |t| &t.kind);
        out.slot = column(parts, |t| &t.slot);
        out.landed = column(parts, |t| &t.landed);
        let zoned = parts.iter().map(|part| part.track.zone.as_slice());
        out.zone = joined(zoned.zip(&zones), |&z, zones| {
            zones.get(usize::from(z)).copied().unwrap_or(0)
        });
        out
    }

    fn zoned(&mut self, minutes: i16) -> u16 {
        let known = self.zones.iter().position(|&z| z == minutes);
        let at = known.unwrap_or_else(|| {
            self.zones.push(minutes);
            self.zones.len() - 1
        });
        at as u16
    }

    fn with_room(commits: usize) -> Track {
        let mut out = Track::default();
        out.reserve(commits);
        out
    }

    fn reserve(&mut self, commits: usize) {
        self.at.reserve(commits);
        self.time.reserve(commits);
        self.who.reserve(commits);
        self.maker.reserve(commits);
        self.flags.reserve(commits);
        self.start.reserve(commits);
        self.size.reserve(commits);
        self.kind.reserve(commits);
        self.slot.reserve(commits);
        self.zone.reserve(commits);
        self.landed.reserve(commits);
    }

    fn days_at(&self, minutes: i32) -> Vec<(i64, u32)> {
        let shift = i64::from(minutes) * 60;
        let mut out: Vec<(i64, u32)> = Vec::new();
        let mut ends = i64::MIN;
        for (p, &time) in (0u32..).zip(&self.time) {
            if time >= ends {
                let day = (time + shift).div_euclid(DAY);
                out.push((day, p));
                ends = (day + 1) * DAY - shift;
            }
        }
        out
    }

    /// How many commits there are.
    pub fn len(&self) -> usize {
        self.at.len()
    }

    pub fn is_empty(&self) -> bool {
        self.at.is_empty()
    }

    /// The author of the commit at a position, Bots included.
    pub fn author(who: u32) -> Option<AuthorId> {
        (who != NONE).then_some(AuthorId(who & !BOT))
    }

    /// The person who made a commit; None for a Bot's.
    pub fn person(who: u32) -> Option<AuthorId> {
        (who < BOT).then_some(AuthorId(who))
    }

    pub fn is_bot(who: u32) -> bool {
        who >= BOT && who != NONE
    }

    pub fn kind_of(kind: u8) -> CommitKind {
        CommitKind::EVERY
            .get(usize::from(kind))
            .copied()
            .unwrap_or_default()
    }

    /// Where the commits from `from` up to `to` are, both included.
    pub fn span(&self, from: Option<i64>, to: i64) -> Range<usize> {
        let start = from.map_or(0, |f| self.time.partition_point(|&t| t < f));
        let end = self.time.partition_point(|&t| t <= to);
        start..end.max(start)
    }

    /// The changes of the commit at a position.
    pub fn changes<'i>(&self, index: &'i Index, position: usize) -> &'i [FileChange] {
        match (self.start.get(position), self.size.get(position)) {
            (Some(&start), Some(&size)) => index
                .changes
                .get(start as usize..start as usize + size as usize)
                .unwrap_or_default(),
            _ => &[],
        }
    }

    /// Whether the commit at a position is counted in Churn, Ownership and Change Coupling: it is not a Bulk Commit.
    pub fn is_counted(&self, position: usize) -> bool {
        self.flags
            .get(position)
            .is_some_and(|f| f & Track::BULK == 0)
    }

    /// The person who made the commit at a position, when it is counted in Churn, Ownership and Change Coupling; None for a Bot's.
    pub fn maker_of(&self, position: usize) -> Option<AuthorId> {
        let maker = self.maker.get(position).copied();
        maker.filter(|&m| m != NONE).map(AuthorId)
    }

    /// The commit at a position.
    pub fn commit<'i>(&self, index: &'i Index, position: usize) -> Option<&'i CommitMeta> {
        index.commits.get(*self.at.get(position)? as usize)
    }

    /// The days of a span with a commit, each with its positions.
    pub fn days_in(&self, span: Range<usize>) -> impl Iterator<Item = (i64, Range<usize>)> + '_ {
        let from = self
            .days
            .partition_point(|&(_, p)| (p as usize) <= span.start)
            .saturating_sub(1);
        let days = self.days.get(from..).unwrap_or_default();
        let ends = days
            .iter()
            .skip(1)
            .map(|&(_, p)| p as usize)
            .chain([self.at.len()]);
        let (start, end) = (span.start, span.end);
        days.iter()
            .zip(ends)
            .take_while(move |((_, p), _)| (*p as usize) < end)
            .map(move |(&(day, p), until)| (day, (p as usize).max(start)..until.min(end)))
            .filter(|(_, r)| !r.is_empty())
    }

    /// The positions in one span for each thread, fewer when that leaves less than `least` commits for each: spans that take about as long to go through with the changes in them, however many commits that is.
    pub fn pieces(&self, least: usize) -> Vec<Range<usize>> {
        let many = spans(self.len(), least).len();
        let before = |p: usize| {
            self.start
                .get(p)
                .map_or(0, |&s| s as usize + p * COMMIT_COST)
        };
        let first = before(0);
        let whole = before(self.len().saturating_sub(1)).saturating_sub(first);
        let mut from = 0;
        (1..=many)
            .map(|n| {
                let goal = first + whole * n / many;
                let rest = from..self.len();
                let to = if n < many {
                    first_where(rest, |p| before(p) >= goal)
                } else {
                    rest.end
                };
                std::mem::replace(&mut from, to)..to
            })
            .collect()
    }

    /// A span in pieces for the threads there are, each of whole days, none much shorter than `least` commits.
    pub fn whole_days(&self, span: &Range<usize>, least: usize) -> Vec<Range<usize>> {
        let mut from = span.start;
        let mut out = Vec::new();
        for piece in spans_of(span, least) {
            let next = self
                .days
                .partition_point(|&(_, p)| (p as usize) < piece.end);
            let next = self.days.get(next).map_or(span.end, |&(_, p)| p as usize);
            let to = next.min(span.end);
            if to > from {
                out.push(from..to);
                from = to;
            }
        }
        out
    }

    /// Who co-authored the commits of a span, by position.
    pub fn co_in(&self, span: &Range<usize>) -> &[(u32, u32)] {
        let from = self.co.partition_point(|&(p, _)| (p as usize) < span.start);
        let to = self.co.partition_point(|&(p, _)| (p as usize) < span.end);
        self.co.get(from..to).unwrap_or_default()
    }

    pub fn heap_bytes(&self) -> usize {
        self.at.capacity() * size_of::<u32>()
            + self.time.capacity() * size_of::<i64>()
            + (self.who.capacity() + self.maker.capacity()) * size_of::<u32>()
            + self.flags.capacity()
            + (self.start.capacity() + self.size.capacity()) * size_of::<u32>()
            + self.kind.capacity()
            + self.slot.capacity()
            + self.zone.capacity() * size_of::<u16>()
            + self.landed.capacity()
            + self.zones.capacity() * size_of::<i16>()
            + [&self.merges, &self.off, &self.off_merges, &self.co]
                .into_iter()
                .map(Vec::capacity)
                .sum::<usize>()
                * size_of::<(u32, u32)>()
            + self.days.capacity() * size_of::<(i64, u32)>()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    #[test]
    fn threads_share_what_commits_change_and_not_only_the_commits() {
        for len in [0, 1, 5, 4_000] {
            let sizes = (0..len as u32).map(|p| if p < 2_000 { 1 } else { 9 });
            let size: Vec<u32> = sizes.collect();
            let start = size.iter().scan(70, |sum, &n| {
                *sum += n;
                Some(*sum - n)
            });
            let track = Track {
                at: (0..len as u32).collect(),
                start: start.collect(),
                size,
                ..Track::default()
            };
            let cost = |p: usize| track.size[p] as usize + COMMIT_COST;
            let whole: usize = (0..len).map(cost).sum();
            for least in [1, 10, 5_000] {
                let pieces = track.pieces(least);
                assert_eq!(pieces.len(), spans(len, least).len());
                let costs = pieces
                    .iter()
                    .map(|piece| piece.clone().map(cost).sum::<usize>());
                assert!(costs.max().unwrap_or(0) <= whole / pieces.len() + 2 * 13);
                let all: Vec<usize> = pieces.into_iter().flatten().collect();
                assert_eq!(all, (0..len).collect::<Vec<_>>());
            }
        }
    }
}
