use serde::Serialize;

pub const PATH: &str = "/api/responses";

pub const KEY: &str = "/api/responses?";

const HOUR: f64 = 3_600.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IssueTimes {
    pub created: i64,
    pub answered: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PullTimes {
    pub created: i64,
    pub reviewed: Option<i64>,
    pub merged: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Responses {
    pub read_at: i64,
    pub archived: bool,
    pub stars: u64,
    pub issues: IssueResponses,
    pub pulls: PullResponses,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct IssueResponses {
    pub asked: u32,
    pub answered: u32,
    pub typical_hours: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PullResponses {
    pub opened: u32,
    pub reviewed: u32,
    pub typical_review_hours: Option<f64>,
    pub merged: u32,
    pub typical_merge_hours: Option<f64>,
}

/// The median of the waits from each start to its end, in hours to one decimal; None with no ended one.
pub fn median_hours(pairs: impl Iterator<Item = (i64, Option<i64>)>) -> Option<f64> {
    let mut waits: Vec<i64> = pairs
        .filter_map(|(start, end)| end.map(|e| (e - start).max(0)))
        .collect();
    if waits.is_empty() {
        return None;
    }
    waits.sort_unstable();
    let mid = waits.len() / 2;
    let median = if waits.len().is_multiple_of(2) {
        (waits.get(mid - 1)? + waits.get(mid)?) as f64 / 2.0
    } else {
        *waits.get(mid)? as f64
    };
    Some((median / HOUR * 10.0).round() / 10.0)
}

impl Responses {
    /// How a repository's last issues and pull requests were answered, as GitHub said at `read_at`: how many were answered, reviewed and merged, and the median hours each took.
    pub fn of(
        read_at: i64,
        archived: bool,
        stars: u64,
        issues: &[IssueTimes],
        pulls: &[PullTimes],
    ) -> Responses {
        let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
        Responses {
            read_at,
            archived,
            stars,
            issues: IssueResponses {
                asked: count(issues.len()),
                answered: count(issues.iter().filter(|i| i.answered.is_some()).count()),
                typical_hours: median_hours(issues.iter().map(|i| (i.created, i.answered))),
            },
            pulls: PullResponses {
                opened: count(pulls.len()),
                reviewed: count(pulls.iter().filter(|p| p.reviewed.is_some()).count()),
                typical_review_hours: median_hours(pulls.iter().map(|p| (p.created, p.reviewed))),
                merged: count(pulls.iter().filter(|p| p.merged.is_some()).count()),
                typical_merge_hours: median_hours(pulls.iter().map(|p| (p.created, p.merged))),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const T: i64 = 1_751_328_000;
    const H: i64 = 3_600;

    #[test]
    fn typical_is_the_median_in_hours() {
        assert_eq!(median_hours([(T, Some(T + 2 * H))].into_iter()), Some(2.0));
        assert_eq!(
            median_hours([(T, Some(T + H)), (T, Some(T + 2 * H)), (T, None)].into_iter()),
            Some(1.5)
        );
        assert_eq!(
            median_hours(
                [(T, Some(T + H)), (T, Some(T + 9 * H)), (T, Some(T + 3 * H))].into_iter()
            ),
            Some(3.0)
        );
        assert_eq!(median_hours([(T, Some(T + 100))].into_iter()), Some(0.0));
        assert_eq!(median_hours([(T, None)].into_iter()), None);
        assert_eq!(median_hours(std::iter::empty()), None);
    }

    #[test]
    fn issues_and_pull_requests_are_counted_with_their_typical_waits() {
        let r = Responses::of(
            T,
            true,
            7,
            &[
                IssueTimes {
                    created: T,
                    answered: Some(T + 6 * H),
                },
                IssueTimes {
                    created: T,
                    answered: None,
                },
            ],
            &[
                PullTimes {
                    created: T,
                    reviewed: Some(T + 4 * H),
                    merged: Some(T + 48 * H),
                },
                PullTimes {
                    created: T,
                    reviewed: None,
                    merged: None,
                },
                PullTimes {
                    created: T,
                    reviewed: Some(T + 2 * H),
                    merged: Some(T + 12 * H),
                },
            ],
        );
        assert_eq!(
            r,
            Responses {
                read_at: T,
                archived: true,
                stars: 7,
                issues: IssueResponses {
                    asked: 2,
                    answered: 1,
                    typical_hours: Some(6.0)
                },
                pulls: PullResponses {
                    opened: 3,
                    reviewed: 2,
                    typical_review_hours: Some(3.0),
                    merged: 2,
                    typical_merge_hours: Some(30.0),
                },
            }
        );
        let none = Responses::of(T, false, 0, &[], &[]);
        assert_eq!(none.issues.typical_hours, None);
        assert_eq!(none.pulls.typical_merge_hours, None);
    }
}
