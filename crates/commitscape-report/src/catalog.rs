use serde::Serialize;

use crate::lists;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Param {
    pub name: &'static str,
    pub about: &'static str,
    pub required: bool,
    pub values: &'static [&'static str],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Screen,
    Section,
    Head,
    Gathered,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Answer {
    pub path: &'static str,
    pub title: &'static str,
    pub about: &'static str,
    pub answer_type: &'static str,
    pub kind: Kind,
    pub window: bool,
    pub params: &'static [Param],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ListEntry {
    pub name: &'static str,
    pub top: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub path: &'static str,
    pub title: &'static str,
    pub about: &'static str,
    #[serde(rename = "type")]
    pub answer_type: &'static str,
    pub kind: Kind,
    pub window: bool,
    pub params: Vec<Param>,
    pub lists: Vec<ListEntry>,
    pub csv: bool,
}

pub const WINDOWS: &[&str] = &["30d", "90d", "1y", "all"];

pub const WINDOW_PARAMS: &[Param] = &[
    Param {
        name: "window",
        about: "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: WINDOWS,
    },
    Param {
        name: "from",
        about: "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: &[],
    },
    Param {
        name: "to",
        about: "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: &[],
    },
];

const fn param(name: &'static str, about: &'static str) -> Param {
    Param {
        name,
        about,
        required: false,
        values: &[],
    }
}

const fn needed(name: &'static str, about: &'static str) -> Param {
    Param {
        name,
        about,
        required: true,
        values: &[],
    }
}

const PERSON_ID: Param = needed(
    "id",
    "The person's id, from the people answer (`person.id`).",
);

const CHANNELS: &[&str] = &["stable", "pre-release", "all"];

pub const ANSWERS: &[Answer] = &[
    Answer {
        path: "/api/overview",
        title: "Overview",
        about: "A repository's size, age, languages, the people who built it most and what happened when.",
        answer_type: "Overview",
        kind: Kind::Screen,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/activity",
        title: "Activity",
        about: "Commits over time, the weekly rhythm, the kinds of commits and the releases in the Window.",
        answer_type: "Activity",
        kind: Kind::Screen,
        window: true,
        params: &[param(
            "person",
            "Only one person's commits: their id, from the people answer (`person.id`).",
        )],
    },
    Answer {
        path: "/api/people",
        title: "People",
        about: "Everyone who committed in the Window: commits, lines, the folders they worked in, and whether each is Active, Quiet or Gone.",
        answer_type: "People",
        kind: Kind::Screen,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/person",
        title: "Person",
        about: "One person's work in the repository: when they committed, the files and areas they worked on.",
        answer_type: "Person",
        kind: Kind::Screen,
        window: true,
        params: &[PERSON_ID],
    },
    Answer {
        path: "/api/map",
        title: "Map",
        about: "The code by folder: lines, changes and who holds each file and folder.",
        answer_type: "MapLevel",
        kind: Kind::Screen,
        window: true,
        params: &[param(
            "path",
            "The folder to open, like `src/`; the top level when left out.",
        )],
    },
    Answer {
        path: "/api/file",
        title: "File",
        about: "One file: its commits, who owns it, and the files that change with it.",
        answer_type: "File",
        kind: Kind::Screen,
        window: true,
        params: &[needed("path", "The file's path at HEAD, like `src/main.rs`.")],
    },
    Answer {
        path: "/api/stats",
        title: "Stats",
        about: "The Report's headline numbers over the whole history: commits, people, Bus Factor, maintainers, lines of code.",
        answer_type: "Stats",
        kind: Kind::Screen,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/vitals",
        title: "Vitals",
        about: "Whether the repository is alive: Bus Factor, Active people, release rhythm, the activity trend and its status words.",
        answer_type: "Vitals",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/risk",
        title: "Risk",
        about: "Where the code is fragile and who can deal with it: a summary, Hotspots, Change Coupling, Coupling Groups, areas whose owners left or went quiet, Knowledge Islands and the folder tree.",
        answer_type: "Risk",
        kind: Kind::Section,
        window: true,
        params: &[Param {
            name: "rank",
            about: "How Hotspots are ranked: Churn times lines (the default) or Churn times Complexity.",
            required: false,
            values: &["lines", "complexity"],
        }],
    },
    Answer {
        path: "/api/risk/person",
        title: "If this person left",
        about: "What the code would lose if one person left: the areas they lead or hold alone, their Hotspots, the files only they changed, and how much code would have no Active main owner.",
        answer_type: "RiskPerson",
        kind: Kind::Section,
        window: true,
        params: &[PERSON_ID],
    },
    Answer {
        path: "/api/risk/people",
        title: "If these people left",
        about: "What the code would lose if several people left at once: the areas whose Active owners are all among them, the code files they hold as main owner that would have no Active main owner, and how much code would have none.",
        answer_type: "RiskPeople",
        kind: Kind::Section,
        window: true,
        params: &[needed(
            "ids",
            "The people's ids, from the people answer (`person.id`), split by commas: `3,7,12`.",
        )],
    },
    Answer {
        path: "/api/risk/trend",
        title: "Risk trend",
        about: "Risk quarter by quarter over the whole history: commits, people, Bus Factor, Active people, who joined and went quiet, Knowledge Islands.",
        answer_type: "RiskTrend",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/files",
        title: "Files",
        about: "Every file at HEAD: its Role, class, lines, Complexity, Churn, fixes, authors, dates, whether it is a Hotspot, and its main owner.",
        answer_type: "FileTable",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/codeowners",
        title: "CODEOWNERS",
        about: "The repository's CODEOWNERS rules set against who really changes the files each rule covers.",
        answer_type: "CodeOwners",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/releases",
        title: "Releases",
        about: "Every tag with its release range: commits, people, kinds, waits, families and channels, the release rhythm by year, and the work not released yet.",
        answer_type: "Releases",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/release",
        title: "Release",
        about: "One release: its range from its base and how many commits it holds (`/api/release/commits` lists them), the people and areas in it, and its notes.",
        answer_type: "ReleaseReport",
        kind: Kind::Section,
        window: false,
        params: &[
            needed("tag", "The tag's name, like `v19.1.0`."),
            param(
                "base",
                "The tag to count from; the release's default base when left out.",
            ),
            Param {
                name: "channel",
                about: "Which tags may be the default base: stable ones (the default), pre-releases too, or every tag.",
                required: false,
                values: CHANNELS,
            },
        ],
    },
    Answer {
        path: "/api/release/commits",
        title: "Release commits",
        about: "The commits one release brought: its Release range from its base, Merge Commits left out, newest first, each with its author, Commit Kind and lines.",
        answer_type: "ReleaseCommits",
        kind: Kind::Section,
        window: false,
        params: &[
            needed("tag", "The tag's name, like `v19.1.0`."),
            param(
                "base",
                "The tag to count from; the release's default base when left out.",
            ),
            Param {
                name: "channel",
                about: "Which tags may be the default base: stable ones (the default), pre-releases too, or every tag.",
                required: false,
                values: CHANNELS,
            },
        ],
    },
    Answer {
        path: "/api/released",
        title: "Released in",
        about: "Which release first holds a commit: the first stable tag of the main family and the first tag of any kind.",
        answer_type: "Released",
        kind: Kind::Section,
        window: false,
        params: &[
            param("sha", "The commit's sha, whole or its first 7 or more characters."),
            param(
                "pull",
                "Instead of a sha, a merged pull request's number: its merge commit is asked.",
            ),
        ],
    },
    Answer {
        path: "/api/landscape",
        title: "Landscape",
        about: "What the first page draws at once: the Window beside the one before it, commits over time by Top folder and by person, who led each month, and the releases.",
        answer_type: "Landscape",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/outline",
        title: "Outline",
        about: "A repository in short, at its head: size, the last year beside the year before, who keeps it, Bus Factor now and a year ago, releases, three years of weekly commits, and an area whose owner left.",
        answer_type: "Outline",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/ages",
        title: "Ages",
        about: "The code lines at HEAD by the year they were written, for the whole repository and each Top folder.",
        answer_type: "Ages",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/crowd",
        title: "Crowd",
        about: "Everyone who made the repository: how many are Active, Quiet and Gone, the weekly commits of the busiest over all the years, who came and left each year, and how many of each year's newcomers are still here.",
        answer_type: "Crowd",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/lives",
        title: "Lives",
        about: "The weekly commits of some people over all the years.",
        answer_type: "Lives",
        kind: Kind::Section,
        window: true,
        params: &[needed(
            "ids",
            "The people's ids, from the people answer (`person.id`), split by commas: `3,7,12`.",
        )],
    },
    Answer {
        path: "/api/person/parts",
        title: "Person's parts",
        about: "One person beside everybody: their commits over time, the code they are the main owner of, and their parts of it, each with the files in it and who Active knows it next.",
        answer_type: "PersonParts",
        kind: Kind::Section,
        window: true,
        params: &[PERSON_ID],
    },
    Answer {
        path: "/api/falls",
        title: "What falls",
        about: "What falls if a person goes: for each Active person who holds code, the lines, parts and files that would be left without an Active main owner, and who knows each next.",
        answer_type: "Falls",
        kind: Kind::Section,
        window: false,
        params: &[param(
            "id",
            "Only one person, Active or not: their id, from the people answer (`person.id`).",
        )],
    },
    Answer {
        path: "/api/days",
        title: "Days",
        about: "The Window day by day: commits, people and lines, its largest day, first and last commits, and the kinds of commits a month.",
        answer_type: "Days",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/waiting",
        title: "Waiting for a release",
        about: "How many commits waited for a stable release at the end of each day, and the releases that took them.",
        answer_type: "WaitingDays",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/folders",
        title: "Folders",
        about: "The Top folders and the folders right inside each: lines, commits over time, last change, Hotspots and who commits most.",
        answer_type: "Folders",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/folder",
        title: "Folder",
        about: "One folder: its lines, commits and fixes beside the repository's, who holds it, what changed since their last commit, who knows it next, and its folders and files.",
        answer_type: "FolderFacts",
        kind: Kind::Section,
        window: true,
        params: &[param("path", "The folder, like `src/`; the root when left out."),
        param(
            "id",
            "A person's id, from the people answer (`person.id`), to add their own part.",
        )],
    },
    Answer {
        path: "/api/file/facts",
        title: "File facts",
        about: "One file beside the others: how many are longer, its rank by Churn, its fixes beside the repository's, its first and last commit, and the releases that held it.",
        answer_type: "FileFacts",
        kind: Kind::Section,
        window: true,
        params: &[needed("path", "The file's path at HEAD, like `src/main.rs`."),
        param(
            "id",
            "A person's id, from the people answer (`person.id`), to add their own part.",
        )],
    },
    Answer {
        path: "/api/commit/facts",
        title: "Commit facts",
        about: "What stands around one commit: its files with their Churn and Hotspots, whether a test changed with its code, and what changed the same files after it.",
        answer_type: "CommitFacts",
        kind: Kind::Section,
        window: false,
        params: &[needed("sha", "The commit's sha, whole or its first 7 or more characters.")],
    },
    Answer {
        path: "/api/signs",
        title: "Signs",
        about: "Six signs of a repository's life over four years: the year's commits and people, days between releases, Bus Factor and the code without an Active owner.",
        answer_type: "Signs",
        kind: Kind::Section,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/land",
        title: "Land",
        about: "The 400 longest files with their commits and main owner's Presence, and the rest by Top folder: enough to draw the code small.",
        answer_type: "Land",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
    Answer {
        path: "/api/yours",
        title: "Yours",
        about: "One person's part of what the stored answers draw: their commits by Top folder, along the same periods, and in each release.",
        answer_type: "Yours",
        kind: Kind::Section,
        window: true,
        params: &[PERSON_ID],
    },
    Answer {
        path: "/api/affiliation",
        title: "Affiliation",
        about: "Which companies the commits come from, by the email domains of their authors.",
        answer_type: "Affiliation",
        kind: Kind::Head,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/responses",
        title: "Responses",
        about: "How fast issues and pull requests are answered on GitHub.",
        answer_type: "Responses",
        kind: Kind::Gathered,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/deps",
        title: "Dependencies",
        about: "The repository's dependencies from its manifests, each with its version, how far behind it is, known vulnerabilities and licence.",
        answer_type: "Dependencies",
        kind: Kind::Gathered,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/signals",
        title: "Signals",
        about: "What others say of the repository: its OpenSSF Scorecard result, GitHub's community standards, how many packages depend on the packages it publishes (deps.dev), and its stars and forks over time.",
        answer_type: "Signals",
        kind: Kind::Gathered,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/digest",
        title: "Digest",
        about: "One week of the repository: the commits and people, who committed for the first time, the pull requests merged, the releases, and what changed in its Vitals since the week before.",
        answer_type: "Digest",
        kind: Kind::Gathered,
        window: false,
        params: &[param(
            "from",
            "The week's start, a Monday at 00:00 UTC in Unix seconds; the last whole week when left out.",
        )],
    },
    Answer {
        path: "/api/codeowners/file",
        title: "CODEOWNERS file",
        about: "The repository's own CODEOWNERS file at HEAD, from .github/, the root or docs/; null when it has none.",
        answer_type: "OwnersFile",
        kind: Kind::Gathered,
        window: false,
        params: &[],
    },
    Answer {
        path: "/api/codeowners/compare",
        title: "CODEOWNERS check",
        about: "The repository's own CODEOWNERS file set against its history: the share of files a rule covers, the owners it names who are no longer Active, and the folders whose most frequent committers it does not name.",
        answer_type: "OwnersCompared",
        kind: Kind::Section,
        window: true,
        params: &[],
    },
];

/// The catalog entry of an answer's path, if the Report has that answer.
pub fn answer_of(path: &str) -> Option<&'static Answer> {
    ANSWERS.iter().find(|a| a.path == path)
}

/// Every answer a Report has, with every param it takes (the Window's first for a windowed answer), its lists and whether it can be asked as CSV.
pub fn entries() -> Vec<Entry> {
    ANSWERS
        .iter()
        .map(|a| {
            let lists: Vec<ListEntry> = lists::lists_of(a.path)
                .iter()
                .map(|l| ListEntry {
                    name: l.name,
                    top: l.top,
                })
                .collect();
            let windows: &[Param] = if a.window { WINDOW_PARAMS } else { &[] };
            Entry {
                path: a.path,
                title: a.title,
                about: a.about,
                answer_type: a.answer_type,
                kind: a.kind,
                window: a.window,
                params: windows.iter().chain(a.params).copied().collect(),
                csv: !lists.is_empty(),
                lists,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sections;
    use commitscape_metrics::Span;

    const SCREENS: &[&str] = &[
        "/api/overview",
        "/api/activity",
        "/api/people",
        "/api/person",
        "/api/map",
        "/api/file",
        "/api/stats",
    ];

    fn path_of(key: &str) -> &str {
        key.split_once('?').map_or(key, |(p, _)| p)
    }

    #[test]
    fn every_answer_a_report_has_is_in_the_catalog_once() {
        let known = SCREENS
            .iter()
            .chain(sections::WINDOWED)
            .chain(sections::UNWINDOWED)
            .copied()
            .chain(sections::ON_DEMAND.iter().copied())
            .chain([sections::risk::PERSON_PATH])
            .chain(sections::HEAD_KEYS.iter().map(|k| path_of(k)))
            .chain(sections::GATHERED_KEYS.iter().map(|k| path_of(k)))
            .chain(lists::PATHS.iter().map(|(p, _)| *p));
        for path in known {
            assert!(answer_of(path).is_some(), "{path} is not in the catalog");
        }
        for (i, a) in ANSWERS.iter().enumerate() {
            assert!(
                ANSWERS.iter().skip(i + 1).all(|b| b.path != a.path),
                "{}",
                a.path
            );
        }
    }

    #[test]
    fn the_catalog_says_which_answers_take_a_window() {
        for path in sections::WINDOWED {
            assert_eq!(answer_of(path).map(|a| a.window), Some(true), "{path}");
        }
        for path in sections::UNWINDOWED {
            assert_eq!(answer_of(path).map(|a| a.window), Some(false), "{path}");
        }
        let labels: Vec<&str> = Span::EVERY.iter().map(|s| s.label()).collect();
        assert_eq!(labels, WINDOWS);
    }

    #[test]
    fn answers_with_lists_can_be_asked_as_csv() {
        let all = entries();
        let risk = all.iter().find(|e| e.path == "/api/risk");
        assert_eq!(risk.map(|e| e.csv), Some(true));
        assert_eq!(
            risk.and_then(|e| e.lists.first()).map(|l| l.name),
            Some("hotspots")
        );
        assert_eq!(
            risk.and_then(|e| e.params.first()).map(|p| p.name),
            Some("window")
        );
        let vitals = all.iter().find(|e| e.path == "/api/vitals");
        assert_eq!(vitals.map(|e| (e.csv, e.params.len())), Some((false, 0)));
    }

    fn web_catalog() -> String {
        let rows: Vec<String> = entries()
            .iter()
            .map(|e| serde_json::to_string(e).unwrap_or_default())
            .collect();
        format!(
            "// Generated from crates/commitscape-report/src/catalog.rs by its tests. Do not edit.\n\nexport type CatalogParam = {{ name: string; about: string; required: boolean; values: string[] }};\n\nexport type CatalogList = {{ name: string; top: number | null }};\n\nexport type CatalogEntry = {{ path: string; title: string; about: string; type: string; kind: \"screen\" | \"section\" | \"head\" | \"gathered\"; window: boolean; params: CatalogParam[]; lists: CatalogList[]; csv: boolean }};\n\nexport const CATALOG_WINDOWS: readonly string[] = {};\n\nexport const CATALOG: readonly CatalogEntry[] = [\n  {},\n];\n",
            serde_json::to_string(WINDOWS).unwrap_or_default(),
            rows.join(",\n  "),
        )
    }

    #[test]
    fn the_web_apps_catalog_matches() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/data/src/catalog.ts");
        let now = web_catalog();
        if std::env::var_os("COMMITSCAPE_UPDATE_TYPES").is_some() {
            let _ = std::fs::write(&path, &now);
            return;
        }
        let written = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            written == now,
            "packages/data/src/catalog.ts is out of date: run COMMITSCAPE_UPDATE_TYPES=1 cargo test -p commitscape-report"
        );
    }
}
