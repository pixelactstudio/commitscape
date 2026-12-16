use clap::{Args, ValueEnum};
use commitscape_metrics::Span;
use commitscape_report::sections::releases::{
    row_of, BaseChannel, ReleaseReport, ReleaseRow, Releases, HEAD,
};
use commitscape_report::sections::Input;

use crate::format::{chosen, Format};
use crate::{make_report, repo_source, Common};

#[derive(Clone, Copy, ValueEnum)]
pub(crate) enum Channel {
    Stable,
    PreRelease,
    All,
}

impl Channel {
    pub(crate) fn base(self) -> BaseChannel {
        match self {
            Channel::Stable => BaseChannel::Stable,
            Channel::PreRelease => BaseChannel::PreRelease,
            Channel::All => BaseChannel::Any,
        }
    }
}

#[derive(Args)]
pub struct ReleaseNotesArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// The release: a tag, on the default branch or off it, or HEAD for
    /// what the next release would hold.
    #[arg(long, default_value = HEAD)]
    tag: String,

    /// The release to count from. Defaults to the newest earlier stable tag
    /// of the same family that the release reaches.
    #[arg(long)]
    base: Option<String>,

    /// Which tags the default base is taken from: the newest earlier stable
    /// release (the default), pre-release (notes since the last release
    /// candidate), or all of them.
    #[arg(long, value_enum, default_value = "stable")]
    channel: Channel,

    /// Markdown release notes, the release's numbers and lists as a table,
    /// or the whole release as JSON.
    #[arg(long, value_enum, default_value = "markdown")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// Print only the sentence thanking the release's people.
    #[arg(long)]
    thanks_only: bool,

    /// Leave Lines Changed out, so no old file contents are read.
    #[arg(long)]
    no_lines: bool,

    /// Given a GitHub project: clone its history without old file
    /// contents. Implies --no-lines.
    #[arg(long)]
    partial: bool,

    #[command(flatten)]
    common: Common,
}

#[derive(Debug)]
pub struct NoRelease(pub String);

impl std::fmt::Display for NoRelease {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for NoRelease {}

fn known(input: &Input<'_>, name: &str) -> anyhow::Result<ReleaseRow> {
    match row_of(input, name) {
        Some(row) => Ok(row),
        None => {
            let rows = Releases::of(input);
            let newest: Vec<&str> = rows
                .tags
                .iter()
                .filter(|t| t.version && t.family == rows.main_family)
                .take(5)
                .map(|t| t.name.as_str())
                .collect();
            let hint = if newest.is_empty() {
                "it has no version tags on its default branch".to_string()
            } else {
                format!("its newest are {}", newest.join(", "))
            };
            Err(NoRelease(format!(
                "{name} is not a version tag of this repository ({hint}); pass --tag HEAD for what is not tagged yet"
            ))
            .into())
        }
    }
}

/// `commitscape release-notes`: prints a release's notes as Markdown (its commits by Commit Kind and a thank-you to its people), or the whole release as JSON.
pub fn run(args: ReleaseNotesArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let path = repo_source(&args.repo, args.partial, &options, args.common.offline)?;
    let count_lines = !(args.no_lines || args.partial);
    let (_, report) = make_report(
        &path,
        &args.common,
        Span::All,
        count_lines,
        None,
        false,
        None,
    )?;
    let input = Input::of_report(&report);
    let row = known(&input, &args.tag)?;
    if let Some(base) = &args.base {
        known(&input, base)?;
    }
    let release =
        ReleaseReport::of_channel(&input, args.base.as_deref(), &args.tag, args.channel.base())
            .ok_or_else(|| {
                NoRelease(row.why_empty.clone().unwrap_or_else(|| {
                    format!("{} has no Release range from the base asked for", args.tag)
                }))
            })?;
    if release.diverged {
        eprintln!(
            "{} does not reach {}: these are the commits it holds that {} does not",
            release.tag,
            release.base.as_deref().unwrap_or_default(),
            release.base.as_deref().unwrap_or_default()
        );
    }
    if let Some(note) = &release.lines_note {
        eprintln!("{note}");
    }
    match (chosen(args.format, args.json), args.thanks_only) {
        (Format::Json, false) => println!("{}", serde_json::to_string_pretty(&release)?),
        (Format::Json, true) => println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({ "thanks": release.thanks }))?
        ),
        (Format::Markdown | Format::Table, true) => println!("{}", release.thanks),
        (Format::Table, false) => {
            let mut value = serde_json::to_value(&release)?;
            if let Some(map) = value.as_object_mut() {
                map.remove("notes");
                map.remove("thanks");
            }
            print!(
                "{}",
                crate::format::render(&value, Format::Table, &release.tag)
            );
        }
        (Format::Markdown, false) => {
            if release.commits == 0 {
                eprintln!(
                    "{} holds no commits since {}",
                    release.tag,
                    release.base.as_deref().unwrap_or("the first commit")
                );
            }
            print!("{}", release.notes);
        }
    }
    Ok(())
}
