use std::collections::{BTreeMap, HashMap};

use commitscape_core::{AuthorId, Index};
use serde::Serialize;

pub const PATH: &str = "/api/affiliation";

pub const KEY: &str = "/api/affiliation?";

pub const DAYS: i64 = 365;

pub const MIN_PEOPLE: u32 = 2;

pub const MIN_SHARE: f64 = 0.05;

pub const LEAD_SHARE: f64 = 0.5;

pub const PERSONAL: &[&str] = &[
    "126.com",
    "163.com",
    "aol.com",
    "fastmail.com",
    "foxmail.com",
    "gmail.com",
    "gmx.com",
    "gmx.de",
    "gmx.net",
    "googlemail.com",
    "hey.com",
    "hotmail.com",
    "icloud.com",
    "live.com",
    "mac.com",
    "mail.ru",
    "me.com",
    "msn.com",
    "naver.com",
    "outlook.com",
    "pm.me",
    "proton.me",
    "protonmail.com",
    "qq.com",
    "tutanota.com",
    "users.noreply.github.com",
    "web.de",
    "yahoo.com",
    "yandex.com",
    "yandex.ru",
    "ymail.com",
    "zoho.com",
];

pub const PERSONAL_PROVIDERS: &[&str] = &[
    "gmail",
    "googlemail",
    "hotmail",
    "live",
    "outlook",
    "yahoo",
    "ymail",
    "gmx",
    "yandex",
];

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Affiliation {
    pub since: i64,
    pub commits: u32,
    pub domains: Vec<DomainShare>,
    pub other_commits: u32,
    pub personal_commits: u32,
    pub lead: Option<String>,
    pub elephant: Option<u32>,
    pub elephant_left_out: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DomainShare {
    pub domain: String,
    pub people: u32,
    pub commits: u32,
    pub share: f64,
}

/// The domain of an email address, lowercased; None when it has none.
pub fn domain_of(email: &str) -> Option<String> {
    let (_, domain) = email.trim().trim_end_matches('>').rsplit_once('@')?;
    let domain = domain.trim().trim_end_matches('.').to_ascii_lowercase();
    let usable = domain.contains('.')
        && domain
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    usable.then_some(domain)
}

/// Whether a domain is a personal mail provider rather than an employer, including a big provider's country domains such as `hotmail.co.uk` or `yahoo.co.jp`.
pub fn is_personal(domain: &str) -> bool {
    if PERSONAL.contains(&domain) {
        return true;
    }
    domain.split_once('.').is_some_and(|(provider, country)| {
        PERSONAL_PROVIDERS.contains(&provider)
            && country.split('.').count() <= 2
            && country.split('.').all(|l| (2..=3).contains(&l.len()))
    })
}

fn share(part: u32, whole: u32) -> f64 {
    if whole == 0 {
        0.0
    } else {
        (f64::from(part) / f64::from(whole) * 1000.0).round() / 1000.0
    }
}

impl Affiliation {
    /// Who does the work over the 365 days to the anchor, on the Mainline when `mainline` knows one: each person's non-Merge commits counted once under the domain of the address they used most, with personal mail providers apart and small domains as other. Worked out from an Index that still holds email addresses; it never writes one.
    pub fn of(index: &Index, mainline: &[u8], anchor: i64) -> Affiliation {
        let since = anchor - DAYS * DAY;
        let on = commitscape_metrics::Mainline::of(mainline);
        let mut people: HashMap<AuthorId, HashMap<String, u32>> = HashMap::new();
        for (at, c) in index.commits.iter().enumerate() {
            if c.is_merge() || c.time <= since || c.time > anchor || !on.holds(at) {
                continue;
            }
            let Some(person) = index.author_of(c) else {
                continue;
            };
            if index.authors.is_bot(person) {
                continue;
            }
            let email = index
                .authors
                .signature(c.signature)
                .map(|s| s.email.to_ascii_lowercase())
                .unwrap_or_default();
            *people.entry(person).or_default().entry(email).or_default() += 1;
        }
        let mut commits = 0u32;
        let mut personal_commits = 0u32;
        let mut other_commits = 0u32;
        let mut by_domain: BTreeMap<String, (u32, u32)> = BTreeMap::new();
        for used in people.values() {
            let made: u32 = used.values().sum();
            commits += made;
            let most = used
                .iter()
                .max_by(|a, b| a.1.cmp(b.1).then_with(|| b.0.cmp(a.0)))
                .map(|(email, _)| email.as_str())
                .unwrap_or_default();
            match domain_of(most) {
                Some(d) if is_personal(&d) => personal_commits += made,
                Some(d) => {
                    let (n, c) = by_domain.entry(d).or_default();
                    *n += 1;
                    *c += made;
                }
                None => other_commits += made,
            }
        }
        let (elephant, elephant_left_out) = elephant_of(&by_domain, commits);
        let mut domains: Vec<DomainShare> = Vec::new();
        for (domain, (n, c)) in by_domain {
            if n >= MIN_PEOPLE && share(c, commits) >= MIN_SHARE {
                domains.push(DomainShare {
                    domain,
                    people: n,
                    commits: c,
                    share: share(c, commits),
                });
            } else {
                other_commits += c;
            }
        }
        domains.sort_by(|a, b| {
            b.commits
                .cmp(&a.commits)
                .then_with(|| a.domain.cmp(&b.domain))
        });
        let lead = domains
            .first()
            .filter(|d| d.share >= LEAD_SHARE)
            .map(|d| d.domain.clone());
        Affiliation {
            since,
            commits,
            domains,
            other_commits,
            personal_commits,
            lead,
            elephant,
            elephant_left_out,
        }
    }
}

/// The Elephant Factor: the fewest companies (employer email domains) whose people make half the commits that have one, and the share of all commits left out because their address is personal or has no domain. None when no commit has a company address.
pub fn elephant_of(by_domain: &BTreeMap<String, (u32, u32)>, commits: u32) -> (Option<u32>, f64) {
    let mut made: Vec<u32> = by_domain.values().map(|&(_, c)| c).collect();
    made.sort_unstable_by(|a, b| b.cmp(a));
    let counted: u32 = made.iter().sum();
    let left_out = share(commits - counted, commits);
    if counted == 0 {
        return (None, left_out);
    }
    let (mut sum, mut fewest) = (0u32, 0u32);
    for c in made {
        if 2 * sum >= counted {
            break;
        }
        sum += c;
        fewest += 1;
    }
    (Some(fewest), left_out)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Oid;
    use commitscape_index::mailmap::Mailmap;
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, ScriptedRepo};

    use super::*;

    const ANCHOR: i64 = 1_751_328_000;

    fn index_of(commits: &[(i64, (&str, &str))]) -> Index {
        mapped(commits, b"")
    }

    fn mapped(commits: &[(i64, (&str, &str))], mailmap: &[u8]) -> Index {
        let mut repo = ScriptedRepo::new().with_mailmap(Mailmap::parse(mailmap));
        for (n, &(days_ago, who)) in commits.iter().enumerate() {
            let kind = if n == 0 { Added } else { Modified };
            repo = repo.commit(
                ANCHOR - days_ago * DAY,
                who,
                &[(b"src/a.rs", kind, Oid([n as u8 + 1; 20]))],
            );
        }
        match index_from_scratch(&repo) {
            Ok(i) => i,
            Err(never) => match never {},
        }
    }

    fn times(
        n: usize,
        days_ago: i64,
        who: (&'static str, &'static str),
    ) -> Vec<(i64, (&'static str, &'static str))> {
        vec![(days_ago, who); n]
    }

    #[test]
    fn domains_are_read_from_addresses_and_personal_ones_are_known() {
        assert_eq!(domain_of("Ada@Example.COM").as_deref(), Some("example.com"));
        assert_eq!(domain_of("a@b@corp.io").as_deref(), Some("corp.io"));
        assert_eq!(domain_of("nobody"), None);
        assert_eq!(domain_of("someone@localhost"), None);
        assert_eq!(domain_of("17"), None);
        for d in [
            "gmail.com",
            "outlook.com",
            "hotmail.com",
            "yahoo.com",
            "icloud.com",
            "proton.me",
            "protonmail.com",
            "qq.com",
            "163.com",
            "users.noreply.github.com",
        ] {
            assert!(is_personal(d), "{d}");
        }
        for d in [
            "hotmail.co.uk",
            "yahoo.co.jp",
            "outlook.fr",
            "gmx.at",
            "yahoo.com.br",
        ] {
            assert!(is_personal(d), "{d}");
        }
        for d in [
            "example.com",
            "live.example.com",
            "gmail.example.org",
            "mail.google.com",
        ] {
            assert!(!is_personal(d), "{d}");
        }
        assert_eq!(
            domain_of("90210+ada@users.noreply.github.com").as_deref(),
            Some("users.noreply.github.com")
        );
    }

    #[test]
    fn a_company_with_two_people_and_most_commits_leads() {
        let mut commits = times(6, 10, ("Ada", "ada@acme.com"));
        commits.extend(times(4, 20, ("Bob", "bob@acme.com")));
        commits.extend(times(2, 30, ("Cy", "cy@gmail.com")));
        commits.extend(times(1, 40, ("Dee", "dee@tiny.dev")));
        commits.extend(times(5, 400, ("Old", "old@acme.com")));
        let a = Affiliation::of(&index_of(&commits), &[], ANCHOR);
        assert_eq!(a.since, ANCHOR - 365 * DAY);
        assert_eq!(a.commits, 13);
        assert_eq!(
            a.domains,
            vec![DomainShare {
                domain: "acme.com".into(),
                people: 2,
                commits: 10,
                share: 0.769,
            }]
        );
        assert_eq!(a.personal_commits, 2);
        assert_eq!(a.other_commits, 1);
        assert_eq!(a.lead.as_deref(), Some("acme.com"));
    }

    #[test]
    fn one_person_is_not_a_company_and_a_small_share_is_other() {
        let mut commits = times(10, 10, ("Ada", "ada@solo.com"));
        commits.extend(times(9, 10, ("Bob", "bob@gmail.com")));
        commits.extend(times(1, 10, ("Cy", "cy@corp.com")));
        commits.extend(times(1, 10, ("Dee", "dee@corp.com")));
        commits.extend(times(29, 10, ("Eve", "eve@yahoo.com")));
        let a = Affiliation::of(&index_of(&commits), &[], ANCHOR);
        assert_eq!(a.commits, 50);
        assert!(a.domains.is_empty());
        assert_eq!(a.other_commits, 12);
        assert_eq!(a.personal_commits, 38);
        assert_eq!(a.lead, None);
    }

    #[test]
    fn a_person_counts_once_under_the_address_they_used_most() {
        let mut commits = times(3, 10, ("Ada", "ada@acme.com"));
        commits.extend(times(2, 10, ("Ada", "ada@gmail.com")));
        commits.extend(times(1, 10, ("Bob", "bob@acme.com")));
        commits.extend(times(4, 10, ("Bob", "bob@gmail.com")));
        let mailmap = b"Ada <ada@acme.com> <ada@gmail.com>\nBob <bob@gmail.com> <bob@acme.com>\n";
        let a = Affiliation::of(&mapped(&commits, mailmap), &[], ANCHOR);
        assert_eq!(a.commits, 10);
        assert_eq!(a.personal_commits, 5);
        assert_eq!(a.other_commits, 5);
        assert!(a.domains.is_empty());
    }

    #[test]
    fn under_half_the_commits_is_community() {
        let mut commits = times(3, 10, ("Ada", "ada@acme.com"));
        commits.extend(times(3, 10, ("Bob", "bob@acme.com")));
        commits.extend(times(4, 10, ("Cy", "cy@gmail.com")));
        commits.extend(times(3, 10, ("Dee", "dee@gmail.com")));
        let a = Affiliation::of(&index_of(&commits), &[], ANCHOR);
        assert_eq!(a.domains.len(), 1);
        assert_eq!(a.domains[0].share, 0.462);
        assert_eq!(a.lead, None);
    }

    #[test]
    fn the_elephant_factor_is_the_fewest_companies_making_half_the_company_commits() {
        let mut commits = times(6, 10, ("Ada", "ada@acme.com"));
        commits.extend(times(4, 10, ("Bob", "bob@other.org")));
        let a = Affiliation::of(&index_of(&commits), &[], ANCHOR);
        assert_eq!((a.elephant, a.elephant_left_out), (Some(1), 0.0));

        let mut commits = times(2, 10, ("Ada", "ada@one.com"));
        commits.extend(times(2, 10, ("Bob", "bob@two.com")));
        commits.extend(times(2, 10, ("Cy", "cy@three.com")));
        commits.extend(times(4, 10, ("Dee", "dee@gmail.com")));
        let a = Affiliation::of(&index_of(&commits), &[], ANCHOR);
        assert_eq!(a.commits, 10);
        assert_eq!((a.elephant, a.elephant_left_out), (Some(2), 0.4));

        let by_domain =
            BTreeMap::from([("a.com".to_string(), (2, 6)), ("b.com".to_string(), (1, 4))]);
        assert_eq!(elephant_of(&by_domain, 10), (Some(1), 0.0));
        assert_eq!(elephant_of(&BTreeMap::new(), 5), (None, 1.0));
        assert_eq!(elephant_of(&BTreeMap::new(), 0), (None, 0.0));
    }

    #[test]
    fn bots_are_left_out_and_no_address_is_written() {
        let mut commits = times(3, 10, ("Ada", "ada@acme.com"));
        commits.extend(times(2, 10, ("Bob", "bob@acme.com")));
        commits.extend(times(5, 10, ("dependabot[bot]", "bot@acme.com")));
        let index = index_of(&commits);
        let a = Affiliation::of(&index, &[], ANCHOR);
        assert_eq!(a.commits, 5);
        assert_eq!(a.domains[0].people, 2);
        let written = serde_json::to_string(&a).unwrap_or_default();
        assert!(written.contains("acme.com"));
        assert!(!written.contains('@'), "{written}");
        let empty = Affiliation::of(&index_of(&[]), &[], ANCHOR);
        assert_eq!(empty.commits, 0);
        assert!(empty.domains.is_empty());
        assert_eq!(empty.lead, None);
    }
}
