use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use commitscape_core::AuthorId;
use commitscape_metrics::{Analysis, Coupling, Span, Window};
use serde::Serialize;
use serde_json::Value;

use crate::api;
use crate::pack::Pack;
use crate::sections::{self, Fresh, Held, Input};

/// The Windows whose screens are worked out ahead for every head.
pub const SPANS: [Span; 3] = [Span::All, Span::Year, Span::Quarter];

/// The answers of the whole history that are stored for every head.
const WHOLE: [&str; 4] = [
    sections::outline::PATH,
    sections::falls::PATH,
    sections::ages::PATH,
    sections::signs::PATH,
];

/// The answers stored for each Window of `SPANS`, besides the screens.
const WINDOWED: [&str; 5] = [
    sections::landscape::PATH,
    sections::crowd::PATH,
    sections::days::PATH,
    sections::waiting::PATH,
    sections::folders::PATH,
];

/// The Window a Card draws the land over.
const LAND: Span = Span::Year;

/// What the whole history's answers share, worked out once.
struct OneWhole {
    window: Window,
    shared: OnceLock<Arc<api::Shared>>,
}

impl Held for OneWhole {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared> {
        if a.window() == self.window {
            self.shared
                .get_or_init(|| Arc::new(api::Shared::of(a)))
                .clone()
        } else {
            Fresh.shared(a)
        }
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        Fresh.coupling(a)
    }
}

fn value(answer: impl Serialize) -> Option<Value> {
    serde_json::to_value(answer).ok()
}

/// The key the Site asks an answer by: its path, then its parameters sorted and escaped as `encodeURIComponent` escapes them.
pub fn key(path: &str, params: &[(&str, &str)]) -> String {
    let mut params = params.to_vec();
    params.sort_unstable();
    let query: Vec<String> = params
        .iter()
        .map(|(k, v)| {
            let mut out = format!("{k}=");
            for b in v.bytes() {
                if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                    out.push(b as char);
                } else {
                    out.push_str(&format!("%{b:02X}"));
                }
            }
            out
        })
        .collect();
    format!("{path}?{}", query.join("&"))
}

/// The standard screens of a pack's head, as the engine answers them before `top` cuts their lists: its stats and Vitals, and the overview, activity, people top of the map, and the answers each page draws first, for the whole history, the last year and the last 90 days. One Window is worked out at a time.
pub fn standard(pack: &Pack) -> Vec<(String, Value)> {
    let colours: HashMap<AuthorId, u8> = pack
        .colours
        .iter()
        .map(|&(id, colour)| (AuthorId(id), colour))
        .collect();
    let login_of: HashMap<AuthorId, String> = pack
        .logins
        .iter()
        .map(|(id, login)| (AuthorId(*id), login.clone()))
        .collect();
    let mut out = Vec::new();
    if let Some(stats) = value(api::Stats::of(
        &pack.index,
        &pack.mainline,
        pack.anchor,
        pack.options,
        &pack.releases,
    )) {
        out.push((key("/api/stats", &[]), stats));
    }
    let input = Input::of_pack(pack);
    if let Some(vitals) = sections::answer(
        &input,
        &Fresh,
        sections::vitals::PATH,
        &sections::Asked::new(),
    ) {
        out.push((key(sections::vitals::PATH, &[]), vitals));
    }
    for span in SPANS {
        let label = span.label();
        let a = Analysis::on(
            &pack.index,
            &pack.mainline,
            span.window(pack.anchor),
            pack.options,
        );
        let held = OneWhole {
            window: Window::all(pack.anchor),
            shared: OnceLock::new(),
        };
        let shared = held.shared(&a);
        let cx = api::Context {
            window: label,
            colours: &colours,
            releases: &pack.releases,
            lines_counted: pack.lines_mainline,
            login_of: &login_of,
            emails: false,
        };
        let window = [("window", label)];
        let answers = [
            ("/api/overview", value(api::Overview::of(&a, &cx, &shared))),
            ("/api/activity", value(api::Activity::of(&a, &cx, &shared))),
            ("/api/people", value(api::People::of(&a, &cx, &shared))),
            (
                "/api/map",
                api::MapLevel::of(&a, &cx, &shared, "").and_then(value),
            ),
        ];
        for (path, answer) in answers {
            if let Some(answer) = answer {
                out.push((key(path, &window), answer));
            }
        }
        drop(shared);
        if span == Span::All {
            for path in WHOLE {
                let none = sections::Asked::new();
                if let Some(answer) = sections::answer(&input, &held, path, &none) {
                    out.push((key(path, &[]), answer));
                }
            }
        }
        drop(held);
        let asked = sections::Asked::from([("window".to_string(), label.to_string())]);
        let land = (span == LAND).then_some(sections::land::PATH);
        for path in WINDOWED.into_iter().chain(land) {
            if let Some(answer) = sections::answer(&input, &Fresh, path, &asked) {
                out.push((key(path, &window), answer));
            }
        }
    }
    out
}
