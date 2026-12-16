use clap::Args;
use commitscape_report::sections::releases::LIST_PATH;
use commitscape_report::sections::Asked;

use crate::format::{chosen, Format};
use crate::release_notes::Channel;
use crate::Common;

#[derive(Args)]
pub struct ReleasesArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A table, the whole answer as JSON (the tags cut to the page asked,
    /// with their total), or Markdown.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// The tag family to list, by the name before its version
    /// (`eslint-plugin-react-hooks`), or all. Defaults to the main family.
    #[arg(long)]
    family: Option<String>,

    /// The channel to list: stable releases, pre-releases, or all.
    #[arg(long, value_enum, default_value = "stable")]
    channel: Channel,

    /// Only the tags of one release line, such as 19.1.
    #[arg(long)]
    line: Option<String>,

    /// How many tags to list, newest first.
    #[arg(long, default_value_t = 20)]
    top: usize,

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

fn channel_word(c: Channel) -> &'static str {
    match c {
        Channel::Stable => "stable",
        Channel::PreRelease => "pre-release",
        Channel::All => "all",
    }
}

/// `commitscape releases`: kept for one release as another name for `commitscape get /api/releases`, which it says on stderr.
pub fn run(args: ReleasesArgs) -> anyhow::Result<()> {
    eprintln!(
        "commitscape releases goes away in the next release: run commitscape get /api/releases (params family, channel, line and top) instead."
    );
    let mut asked = Asked::new();
    asked.insert("top".to_string(), args.top.to_string());
    asked.insert(
        "channel".to_string(),
        channel_word(args.channel).to_string(),
    );
    if let Some(f) = args.family {
        asked.insert("family".to_string(), f);
    }
    if let Some(l) = args.line {
        asked.insert("line".to_string(), l);
    }
    crate::get::printed(
        &args.repo,
        LIST_PATH,
        &asked,
        chosen(args.format, args.json),
        &args.common,
        !(args.no_lines || args.partial),
        args.partial,
        "releases",
    )
}
