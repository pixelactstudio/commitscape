use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use anyhow::Context;
use clap::Args;
use commitscape_core::{AuthorId, Index, Oid};
use commitscape_index::graph::CommitGraph;
use commitscape_index::surviving::Counted;
use commitscape_index::{
    load, BlameCommit, BlameSource, BlameThreads, GixError, GixRepo, GixThreads, InParent, Moves,
    OwnError, Past, RepoSource, Standing, Standings, Survival, Survived,
};
use commitscape_metrics::{skipped_files, Analysis, Window};
use commitscape_report::api::{Surviving, SurvivingPerson, SurvivingStatus};
use commitscape_report::sections::ages::{Ages, AgesBy, AgesCounter};

use crate::format::{chosen, render, Format};
use crate::{
    count_lines_kept, now, read_accounts, repo_source, with_accounts, Common, ProgressLine,
};

const FETCHED_AT_ONCE: usize = 20_000;

#[derive(Args)]
pub struct SurvivingArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache as the report command does. Defaults to the
    /// current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A person, by the id the repository's Report gives them (made with the
    /// same cache directory). Give it once for each person.
    #[arg(
        long = "person",
        value_name = "ID",
        required_unless_present = "everyone"
    )]
    people: Vec<u32>,

    /// Count everyone at once from who owns each line at the head, kept in
    /// the cache from one head to the next so a new head works out only the
    /// files that changed. The budget is for working out the ownership; past
    /// it what was done is kept and the next run goes on.
    #[arg(long, conflicts_with = "people")]
    everyone: bool,

    /// How long each person may take. Past it they are not counted, never
    /// estimated.
    #[arg(long, default_value_t = 60, value_name = "N")]
    budget_seconds: u64,

    /// The clone has history without old file contents: leave out the lines
    /// each person added, and fetch the old contents blame needs from the
    /// clone's remote as it goes.
    #[arg(long)]
    partial: bool,

    /// A JSON object of email addresses to GitHub logins, as report takes:
    /// give the same file to get the same person ids.
    #[arg(long, value_name = "FILE")]
    accounts: Option<PathBuf>,

    /// How many file versions a blobless clone may fetch for the count: the
    /// run fails when it lacks more, which a full clone brings sooner.
    #[arg(long, value_name = "N", hide = true)]
    fetch_at_most: Option<usize>,

    /// The commit the repository's head must be: the run stops with exit
    /// code 3 when it is another, so a count is never kept for a head it was
    /// not asked about.
    #[arg(long, value_name = "COMMIT", hide = true)]
    head: Option<String>,

    /// JSON on one line (the default), or each person's count as a table or
    /// Markdown.
    #[arg(long, value_enum, default_value = "json")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    #[command(flatten)]
    common: Common,
}

/// The repository's head is not the commit the count was asked for.
#[derive(Debug)]
pub struct HeadMoved {
    asked: String,
    found: String,
}

impl std::fmt::Display for HeadMoved {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the repository's head is {}, not {}",
            self.found, self.asked
        )
    }
}

impl std::error::Error for HeadMoved {}

/// Counts the asked-for people's Surviving Lines and prints them, with the lines each added, as one JSON document.
pub fn run(args: SurvivingArgs) -> anyhow::Result<()> {
    let format = chosen(args.format, args.json);
    let options = args.common.cache();
    let given = args.accounts.as_deref().map(read_accounts).transpose()?;
    let path = if Path::new(&args.repo).exists() {
        PathBuf::from(&args.repo)
    } else {
        repo_source(&args.repo, args.partial, &options, args.common.offline)?
    };
    let repo = GixRepo::open(&path)?;
    if let Some(asked) = args.head.as_deref() {
        let found = repo.head_commit()?.map(|h| h.to_hex()).unwrap_or_default();
        if !found.eq_ignore_ascii_case(asked) {
            return Err(HeadMoved {
                asked: asked.to_string(),
                found,
            }
            .into());
        }
    }
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    if given.is_some() {
        with_accounts(&repo, &options, &mut loaded.index, given.as_ref())?;
    }
    let count_lines = !args.partial;
    let metrics = args.common.metrics();
    if count_lines {
        count_lines_kept(&repo, &options, &mut loaded, metrics, None, None)?;
    }
    let ignored = repo.blame_ignore_revs()?;
    let standings = args
        .everyone
        .then(|| Standings::of(&loaded, &ignored, metrics.max_changeset_size, &options));
    let kept = standings.as_ref().and_then(Standings::read);
    let trail = (args.everyone && kept.is_none())
        .then(|| loaded.trail(&repo, &options))
        .transpose()?;
    let index = &loaded.index;
    let mut graph = (count_lines || args.everyone)
        .then(|| CommitGraph::of(&repo, &options, index, loaded.lineage))
        .transpose()?;
    let mainline = graph
        .as_mut()
        .map(|g| g.mainline_since(index, None).0.bits)
        .unwrap_or_default();
    let added = count_lines
        .then(|| added_by_person(index, &mainline, metrics))
        .transpose()?;
    let mut survival = Survival::new(index, &ignored, metrics.max_changeset_size, &options)
        .ok_or_else(|| anyhow::anyhow!("the repository has no commit at its head"))?;
    let budget = Duration::from_secs(args.budget_seconds);
    let threads = repo.threads();
    let fetching = Fetching {
        threads: repo.threads(),
        dir: path.clone(),
        offline: args.common.offline,
        most: args.fetch_at_most.unwrap_or(usize::MAX),
    };

    if let (Some(standings), Some(graph)) = (&standings, &graph) {
        let started = Instant::now();
        let (complete, standing) = match (kept, &trail) {
            (Some(kept), _) => (true, kept),
            (None, None) => (false, Standing::default()),
            (None, Some(trail)) => {
                let parents = graph.parent_table();
                let past = Past {
                    trail,
                    parents: &parents,
                };
                let deadline = started.checked_add(budget);
                if index.history_truncated {
                    survival.blame_all(&fetching, deadline)?;
                }
                let (ownership, everyone) = counted(&repo, &fetching, &survival, past, deadline)?;
                match everyone {
                    Some(everyone) => {
                        let apart = skipped_files(index);
                        let standing = survival.standing(&ownership, everyone, &apart);
                        standings.keep(&standing);
                        (true, standing)
                    }
                    None => {
                        let files = ownership.len();
                        (
                            false,
                            Standing {
                                files,
                                ..Standing::default()
                            },
                        )
                    }
                }
            }
        };
        let ages: Option<Ages> = complete.then(|| {
            let whole = Analysis::on(index, &mainline, Window::all(now()), metrics);
            let mut counter = AgesCounter::new(&whole);
            for &(file, time, lines) in &standing.written {
                counter.add(file, time, lines);
            }
            counter.done(AgesBy::Lines)
        });
        let seconds = (started.elapsed().as_secs_f64() * 1000.0).round() / 1000.0;
        let people: Vec<SurvivingPerson> = standing
            .people
            .into_iter()
            .filter_map(|theirs| {
                let Survived::Counted {
                    lines,
                    files,
                    oldest,
                } = theirs.survived
                else {
                    return None;
                };
                let author = theirs.person;
                Some(SurvivingPerson {
                    id: author.0,
                    name: index.authors.get(author).map(|a| a.name.to_string()),
                    status: SurvivingStatus::Counted,
                    surviving: Some(lines),
                    added: added.as_ref().map(|a| a.get(&author).copied().unwrap_or(0)),
                    files,
                    oldest,
                    years: Some(theirs.years),
                    seconds,
                })
            })
            .collect();
        let out = serde_json::json!({
            "head": survival.head().to_hex(),
            "complete": complete,
            "files": standing.files,
            "ages": ages,
            "people": people,
        });
        return printed(&out, format);
    }

    let mut people = Vec::with_capacity(args.people.len());
    for id in args.people {
        let started = Instant::now();
        let author = AuthorId(id);
        let Some(name) = index.authors.get(author).map(|a| a.name.to_string()) else {
            people.push(SurvivingPerson {
                id,
                name: None,
                status: SurvivingStatus::UnknownPerson,
                surviving: None,
                added: None,
                files: 0,
                oldest: None,
                years: None,
                seconds: 0.0,
            });
            continue;
        };
        let survived = if args.partial || repo.is_partial() {
            survival.person(&fetching, author, budget)?
        } else {
            survival.person(&threads, author, budget)?
        };
        let (status, surviving, files, oldest) = match survived {
            Survived::Counted {
                lines,
                files,
                oldest,
            } => (SurvivingStatus::Counted, Some(lines), files, oldest),
            Survived::OverBudget { files } => (SurvivingStatus::OverBudget, None, files, None),
        };
        people.push(SurvivingPerson {
            id,
            name: Some(name),
            status,
            surviving,
            added: added.as_ref().map(|a| a.get(&author).copied().unwrap_or(0)),
            files,
            oldest,
            years: None,
            seconds: (started.elapsed().as_secs_f64() * 1000.0).round() / 1000.0,
        });
    }

    let out = Surviving {
        head: survival.head().to_hex(),
        people,
    };
    printed(&serde_json::to_value(&out)?, format)
}

fn printed(out: &serde_json::Value, format: Format) -> anyhow::Result<()> {
    let mut stdout = std::io::stdout().lock();
    if format == Format::Json {
        serde_json::to_writer(&mut stdout, out)?;
        writeln!(stdout)?;
    } else {
        write!(stdout, "{}", render(out, format, "Surviving Lines"))?;
    }
    Ok(())
}

fn added_by_person(
    index: &Index,
    mainline: &[u8],
    metrics: commitscape_metrics::Options,
) -> anyhow::Result<HashMap<AuthorId, u64>> {
    let analysis = Analysis::on(index, mainline, Window::all(now()), metrics);
    Ok(analysis
        .lines_by_person()
        .into_iter()
        .map(|(author, lines)| (author, lines.added))
        .collect())
}

fn counted(
    repo: &GixRepo,
    fetching: &Fetching,
    survival: &Survival<'_>,
    past: Past<'_>,
    mut deadline: Option<Instant>,
) -> anyhow::Result<Counted> {
    let mut opened: Option<GixRepo> = None;
    let mut fetched: HashSet<Oid> = HashSet::new();
    loop {
        let source = opened.as_ref().unwrap_or(repo);
        match survival.everyone(source, past, survival.previous(), deadline) {
            Err(OwnError::Missing(lacks))
                if !fetching.offline
                    && !lacks.is_empty()
                    && !lacks.iter().any(|blob| fetched.contains(blob)) =>
            {
                fetched.extend(&lacks);
                if fetched.len() > fetching.most {
                    let (lacks, most) = (fetched.len(), fetching.most);
                    anyhow::bail!(
                        "the clone lacks {lacks} file versions or more, and may fetch {most}"
                    );
                }
                let started = Instant::now();
                for some in lacks.chunks(FETCHED_AT_ONCE) {
                    fetch(&fetching.dir, some).or_else(|_| fetch(&fetching.dir, some))?;
                }
                deadline = deadline.and_then(|d| d.checked_add(started.elapsed()));
                opened = Some(GixRepo::open(&fetching.dir)?);
            }
            found => return Ok(found?),
        }
    }
}

fn fetch(dir: &Path, blobs: &[Oid]) -> anyhow::Result<()> {
    let git = |args: &[&str]| {
        let mut git = Command::new("git");
        git.arg("-C").arg(dir).args(args);
        git.env("GIT_TERMINAL_PROMPT", "0");
        git
    };
    let named = git(&["config", "--get", "extensions.partialClone"]).output()?;
    let named = String::from_utf8_lossy(&named.stdout);
    let remote = Some(named.trim()).filter(|n| !n.is_empty());
    let mut fetching = git(&[
        "-c",
        "fetch.negotiationAlgorithm=noop",
        "-c",
        "fetch.writeCommitGraph=false",
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--recurse-submodules=no",
        "--filter=blob:none",
        "--stdin",
        remote.unwrap_or("origin"),
    ])
    .stdin(Stdio::piped())
    .stdout(Stdio::null())
    .stderr(Stdio::piped())
    .spawn()?;
    let ids: String = blobs.iter().map(|id| id.to_hex() + "\n").collect();
    let written = fetching
        .stdin
        .take()
        .map(|mut to| to.write_all(ids.as_bytes()));
    let out = fetching.wait_with_output()?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(anyhow::anyhow!(why)).context(OwnError::<GixError>::Missing(blobs.to_vec()));
    }
    written.transpose()?;
    Ok(())
}

struct Fetching {
    threads: GixThreads,
    dir: PathBuf,
    offline: bool,
    most: usize,
}

struct Fetched {
    repo: GixRepo,
    dir: PathBuf,
    offline: bool,
}

impl BlameThreads for Fetching {
    type Local = Fetched;

    fn local(&self) -> Fetched {
        Fetched {
            repo: self.threads.local(),
            dir: self.dir.clone(),
            offline: self.offline,
        }
    }
}

#[derive(Debug)]
enum FetchError {
    Git(GixError),
    Missing(Oid, String),
}

impl std::fmt::Display for FetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FetchError::Git(e) => e.fmt(f),
            FetchError::Missing(id, why) => {
                write!(
                    f,
                    "could not fetch file contents {id} from the remote: {why}"
                )
            }
        }
    }
}

impl std::error::Error for FetchError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            FetchError::Git(e) => Some(e),
            FetchError::Missing(..) => None,
        }
    }
}

impl BlameSource for Fetched {
    type Error = FetchError;

    fn blame_commit(&self, id: Oid) -> Result<Option<BlameCommit>, Self::Error> {
        self.repo.blame_commit(id).map_err(FetchError::Git)
    }

    fn blame_compare(
        &self,
        commit: Oid,
        parent: Oid,
        paths: &[&[u8]],
    ) -> Result<Vec<InParent>, Self::Error> {
        self.repo
            .blame_compare(commit, parent, paths)
            .map_err(FetchError::Git)
    }

    fn blame_moves(&self, commit: Oid, parent: Oid) -> Result<Moves, Self::Error> {
        self.repo
            .blame_moves(commit, parent)
            .map_err(FetchError::Git)
    }

    fn blame_size(&self, blob: Oid) -> Result<Option<u64>, Self::Error> {
        self.repo.blame_size(blob).map_err(FetchError::Git)
    }

    fn blame_blob(&self, blob: Oid) -> Result<Vec<u8>, Self::Error> {
        if let Ok(bytes) = self.repo.blame_blob(blob) {
            return Ok(bytes);
        }
        let mut git = Command::new("git");
        if self.offline {
            git.env("GIT_NO_LAZY_FETCH", "1");
        }
        let out = git
            .arg("-C")
            .arg(&self.dir)
            .args(["cat-file", "blob", &blob.to_hex()])
            .env("GIT_TERMINAL_PROMPT", "0")
            .output()
            .map_err(|e| FetchError::Missing(blob, e.to_string()))?;
        if !out.status.success() {
            return Err(FetchError::Missing(
                blob,
                String::from_utf8_lossy(&out.stderr).trim().to_string(),
            ));
        }
        Ok(out.stdout)
    }
}
