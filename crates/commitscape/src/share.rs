use std::io::{BufRead, IsTerminal, Write};
use std::path::PathBuf;

use aes_gcm::aead::Aead;
use aes_gcm::{Aes256Gcm, KeyInit};
use clap::Args;
use commitscape_forge::{GitHubClient, Remote};
use commitscape_index::GixRepo;
use commitscape_report::sections::{deps, head, owners_file, Input};
use hkdf::Hkdf;
use sha2::{Digest, Sha256};

use crate::gather::{
    dependencies, gathered, manifest_files, own_names, owners_at_head, remote_of, GitHubAsked,
};
use crate::{gzip, make_report, Common};

pub const MAX_BYTES: usize = 25 * 1024 * 1024;

#[derive(Args)]
pub struct ShareArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// How long the link works, in hours: 1 to 12.
    #[arg(long, value_name = "HOURS", default_value_t = 4, value_parser = clap::value_parser!(u32).range(1..=12))]
    expires: u32,

    /// Upload without asking first. Needed when nobody is at a terminal to
    /// answer.
    #[arg(long)]
    yes: bool,

    /// Print the link without opening it in the browser.
    #[arg(long)]
    no_open: bool,

    /// Take down a Shared Report: give the link `share` printed.
    #[arg(long, value_name = "LINK", conflicts_with_all = ["list", "yes", "no_open"])]
    delete: Option<String>,

    /// List the Shared Reports this machine made, and when each expires.
    #[arg(long, conflicts_with_all = ["yes", "no_open"])]
    list: bool,

    #[command(flatten)]
    common: Common,
}

const DEFAULT_SITE: &str = "https://app.commitscape.com";

pub fn site() -> String {
    std::env::var("COMMITSCAPE_SITE")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_SITE.to_string())
        .trim_end_matches('/')
        .to_string()
}

const BASE64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk.first().copied().unwrap_or(0),
            chunk.get(1).copied().unwrap_or(0),
            chunk.get(2).copied().unwrap_or(0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        let chars = chunk.len() + 1;
        for i in 0..chars {
            let index = ((n >> (18 - 6 * i)) & 63) as usize;
            out.push(char::from(BASE64URL.get(index).copied().unwrap_or(b'A')));
        }
    }
    out
}

pub fn unbase64url(text: &str) -> Option<Vec<u8>> {
    let mut bits = 0u32;
    let mut count = 0;
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    for c in text.trim_end_matches('=').bytes() {
        let value = BASE64URL.iter().position(|&b| b == c)? as u32;
        bits = (bits << 6) | value;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    Some(out)
}

pub fn delete_token(key: &[u8; 32]) -> String {
    let mut out = [0u8; 32];
    let _ = Hkdf::<Sha256>::new(None, key).expand(b"commitscape delete", &mut out);
    base64url(&out)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn lock(key: &[u8; 32], nonce: &[u8; 12], plain: &[u8]) -> anyhow::Result<Vec<u8>> {
    let cipher =
        Aes256Gcm::new_from_slice(key).map_err(|_| anyhow::anyhow!("a key is 32 bytes"))?;
    let sealed = cipher
        .encrypt(nonce.into(), plain)
        .map_err(|_| anyhow::anyhow!("the Report could not be locked"))?;
    let mut out = Vec::with_capacity(12 + sealed.len());
    out.extend_from_slice(nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

#[cfg(test)]
pub fn unlock(key: &[u8; 32], locked: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = locked.split_at_checked(12)?;
    let nonce: &[u8; 12] = nonce.try_into().ok()?;
    let cipher = Aes256Gcm::new_from_slice(key).ok()?;
    cipher.decrypt(nonce.into(), sealed).ok()
}

fn parse_link(link: &str) -> Option<(String, String, [u8; 32])> {
    let (before, key) = link.split_once('#')?;
    let (origin, id) = before.rsplit_once("/s/")?;
    let key: [u8; 32] = unbase64url(key)?.try_into().ok()?;
    let id_ok = !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    id_ok.then(|| (origin.to_string(), id.to_string(), key))
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct Made {
    link: String,
    name: String,
    expires_at: i64,
}

fn list_file(common: &Common) -> Option<PathBuf> {
    common.cache_root().map(|root| root.join("shares.json"))
}

fn read_list(common: &Common) -> Vec<Made> {
    list_file(common)
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn write_list(common: &Common, list: &[Made]) {
    if let Some(path) = list_file(common) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = write_private(&path, &serde_json::to_vec_pretty(list).unwrap_or_default());
    }
}

fn write_private(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    let mut file = open.open(path)?;
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    file.write_all(bytes)
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .user_agent(concat!("commitscape/", env!("CARGO_PKG_VERSION")))
        .build()
        .into()
}

fn said(status: u16, body: &str) -> String {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("error")?.as_str().map(str::to_string))
        .unwrap_or_else(|| format!("the Site answered {status}"))
}

pub struct Shared {
    pub link: String,
    pub expires_at: i64,
}

/// Encrypts a Report with a new key and uploads it to the Site; the link holds the key.
pub fn upload(name: &str, json: &str, hours: u32, common: &Common) -> anyhow::Result<Shared> {
    let plain = gzip(json.as_bytes())?;
    let mut key = [0u8; 32];
    let mut nonce = [0u8; 12];
    getrandom::fill(&mut key).map_err(|e| anyhow::anyhow!("no randomness here: {e}"))?;
    getrandom::fill(&mut nonce).map_err(|e| anyhow::anyhow!("no randomness here: {e}"))?;
    let locked = lock(&key, &nonce, &plain)?;
    anyhow::ensure!(
        locked.len() <= MAX_BYTES,
        "this Report is {} MB locked, over the Site's 25 MB: commitscape get prints any one of its answers instead",
        locked.len() / (1024 * 1024)
    );
    let site = site();
    let agent = agent();
    let delete_hash = hex(&Sha256::digest(delete_token(&key).as_bytes()));
    let create =
        serde_json::json!({ "bytes": locked.len(), "hours": hours, "deleteHash": delete_hash });
    let mut response = agent
        .post(format!("{site}/api/shares"))
        .header("content-type", "application/json")
        .send(create.to_string())
        .map_err(|e| anyhow::anyhow!("the Site at {site} could not be reached: {e}"))?;
    let status = response.status().as_u16();
    let body = response.body_mut().read_to_string().unwrap_or_default();
    anyhow::ensure!(status == 201, "{}", said(status, &body));
    let made: serde_json::Value = serde_json::from_str(&body)?;
    let field = |name: &str| made.get(name).cloned().unwrap_or_default();
    let id = field("id").as_str().unwrap_or_default().to_string();
    let token = field("uploadToken")
        .as_str()
        .unwrap_or_default()
        .to_string();
    let expires_at = field("expiresAt").as_i64().unwrap_or_default();
    let mut response = agent
        .put(format!("{site}/api/shares/{id}"))
        .header("content-type", "application/octet-stream")
        .header("x-upload-token", &token)
        .send(&locked[..])
        .map_err(|e| anyhow::anyhow!("the upload to {site} failed: {e}"))?;
    let status = response.status().as_u16();
    let body = response.body_mut().read_to_string().unwrap_or_default();
    anyhow::ensure!(status == 200, "{}", said(status, &body));
    let link = format!("{site}/s/{id}#{}", base64url(&key));
    let mut list = read_list(common);
    list.retain(|m| m.expires_at > crate::now());
    list.push(Made {
        link: link.clone(),
        name: name.to_string(),
        expires_at,
    });
    write_list(common, &list);
    Ok(Shared { link, expires_at })
}

pub fn delete(link: &str, common: &Common) -> anyhow::Result<()> {
    let (origin, id, key) = parse_link(link).ok_or_else(|| {
        anyhow::anyhow!("that is not a Shared Report's link: it is <site>/s/<id>#<key>")
    })?;
    let mut response = agent()
        .delete(format!("{origin}/api/shares/{id}"))
        .header("x-delete-token", &delete_token(&key))
        .call()
        .map_err(|e| anyhow::anyhow!("the Site at {origin} could not be reached: {e}"))?;
    let status = response.status().as_u16();
    let body = response.body_mut().read_to_string().unwrap_or_default();
    let mut list = read_list(common);
    list.retain(|m| !m.link.contains(&format!("/s/{id}#")));
    write_list(common, &list);
    match status {
        200 => Ok(()),
        404 | 410 => {
            println!("It was already gone.");
            Ok(())
        }
        _ => Err(anyhow::anyhow!("{}", said(status, &body))),
    }
}

fn from_now(at: i64) -> String {
    let left = (at - crate::now()).max(0);
    let (h, m) = (left / 3600, (left % 3600) / 60);
    if h > 0 {
        format!("in {h} h {m} min")
    } else {
        format!("in {m} min")
    }
}

/// `commitscape share`: shares, lists or deletes Shared Reports.
pub fn run(args: ShareArgs) -> anyhow::Result<()> {
    if args.list {
        let list: Vec<Made> = read_list(&args.common)
            .into_iter()
            .filter(|m| m.expires_at > crate::now())
            .collect();
        if list.is_empty() {
            println!("No Shared Report from this machine is still up.");
        }
        for m in list {
            println!(
                "{}  expires {}\n  {}",
                m.name,
                from_now(m.expires_at),
                m.link
            );
        }
        return Ok(());
    }
    if let Some(link) = &args.delete {
        delete(link, &args.common)?;
        println!("Deleted: the link no longer opens anything.");
        return Ok(());
    }
    let site = site();
    let asking = std::io::stdin().is_terminal();
    let repo = (!args.common.offline)
        .then(|| GixRepo::open(&args.repo).ok())
        .flatten();
    let remote = repo.as_ref().and_then(remote_of);
    let client = repo.as_ref().and_then(|_| GitHubClient::from_env());
    if !args.yes {
        let name = std::fs::canonicalize(&args.repo)
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .unwrap_or_else(|| "this repository".to_string());
        let github = asks_github(remote.as_ref(), client.is_some(), args.common.offline);
        eprintln!("{}", explain(&name, &site, args.expires, github.as_deref()));
        anyhow::ensure!(
            asking,
            "nothing uploaded: with no terminal to answer, pass --yes to upload"
        );
        eprint!("Upload it? [Y/n] ");
        let _ = std::io::stderr().flush();
        let mut answer = String::new();
        std::io::stdin().lock().read_line(&mut answer)?;
        if !agreed(&answer) {
            eprintln!("Nothing was uploaded.");
            return Ok(());
        }
    }
    let mut report = make_report(
        &args.repo,
        &args.common,
        commitscape_metrics::Span::Quarter,
        true,
    )?;
    let name = report.name.clone();
    report.extra = head::of(&report.index, &report.mainline, report.anchor);
    let asked = match &repo {
        Some(repo) => {
            let g = gathered(
                repo,
                remote.as_ref(),
                client.as_ref(),
                None,
                &args.common.cache(),
                None,
            );
            report.extra.extend(g.answers);
            g.github
        }
        None if args.common.offline => {
            if let Ok(repo) = GixRepo::open(&args.repo) {
                let files = manifest_files(&repo);
                let own = own_names(&files);
                let options = args.common.cache();
                let (deps, _) = dependencies(
                    &files,
                    || crate::manifest_history::changes(&repo, &own, true, &options),
                    None,
                    Err("--offline was given".into()),
                    crate::now(),
                    None,
                );
                report
                    .extra
                    .insert(deps::KEY.to_string(), serde_json::to_value(deps)?);
                report.extra.insert(
                    owners_file::KEY.to_string(),
                    serde_json::to_value(owners_at_head(&repo))?,
                );
            }
            GitHubAsked::NotAsked("--offline was given".into())
        }
        None => GitHubAsked::NotAsked("the repository could not be read for its remote".into()),
    };
    if report.extra.contains_key(owners_file::KEY) {
        let file = owners_file::from_answers(&report.extra);
        let compared = owners_file::written(&Input::of_report(&report), file.as_ref());
        report.extra.extend(compared);
    }
    if let Some(line) = without_responses(&asked) {
        eprintln!("{line}");
    }
    let json = commitscape_report::report::data(report);
    let shared = upload(&name, &json, args.expires, &args.common)?;
    println!("{}", shared.link);
    eprintln!(
        "It works in any browser and expires {}. Its page has a Delete button, or: commitscape share --delete <link>",
        from_now(shared.expires_at)
    );
    if asking && !args.no_open && !open(&shared.link) {
        eprintln!("Could not open a browser: open the link above.");
    }
    Ok(())
}

fn asks_github(remote: Option<&Remote>, token: bool, offline: bool) -> Option<String> {
    if offline {
        return Some(
            "  Neither GitHub nor the package registries are asked anything: --offline was given, so its dependencies are listed from its manifests alone."
                .to_string(),
        );
    }
    let deps = if token {
        "  It asks npm, crates.io, the Go proxy, PyPI and GitHub (with your GitHub token) about its dependencies. --offline leaves them out."
    } else {
        "  It asks npm, crates.io, the Go proxy and PyPI about its dependencies. --offline leaves them out."
    };
    let Some(remote) = remote else {
        return Some(deps.to_string());
    };
    let responses = if token {
        format!(
            "  First it asks GitHub, with your GitHub token, whether {}/{} is archived, its stars, and how quickly its last 100 issues and pull requests were answered. --offline skips that.",
            remote.owner, remote.name
        )
    } else {
        "  GitHub is not asked how quickly issues and pull requests are answered: there is no GITHUB_TOKEN, GH_TOKEN or gh sign-in.".to_string()
    };
    Some(format!("{responses}\n{deps}"))
}

fn without_responses(asked: &GitHubAsked) -> Option<String> {
    match asked {
        GitHubAsked::Read => None,
        GitHubAsked::NotAsked(why) => Some(format!(
            "The Report goes without response times: GitHub was not asked ({why})."
        )),
        GitHubAsked::Failed(why) => Some(format!(
            "The Report goes without response times: GitHub did not answer ({why})."
        )),
    }
}

/// How long a link works, as words: `1 hour`, `4 hours`.
pub fn hours_text(hours: u32) -> String {
    if hours == 1 {
        "1 hour".to_string()
    } else {
        format!("{hours} hours")
    }
}

fn explain(name: &str, site: &str, hours: u32, github: Option<&str>) -> String {
    let hours = hours_text(hours);
    let mut lines = vec![
        format!("This uploads {name}'s Report to {site}."),
        "  It holds file paths, people's names and GitHub logins, and commit subjects. No email addresses.".to_string(),
        "  It is locked with a key only the link holds, so the Site cannot read it.".to_string(),
        format!("  The link works for {hours}."),
    ];
    lines.extend(github.map(str::to_string));
    lines.join("\n")
}

fn agreed(answer: &str) -> bool {
    matches!(
        answer.trim().to_ascii_lowercase().as_str(),
        "" | "y" | "yes"
    )
}

fn open(link: &str) -> bool {
    let mut command = if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else if cfg!(windows) {
        let mut c = std::process::Command::new("cmd");
        c.args(["/c", "start", ""]);
        c
    } else {
        std::process::Command::new("xdg-open")
    };
    command
        .arg(link)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(test)]
#[path = "../tests/unit/share.rs"]
mod tests;
