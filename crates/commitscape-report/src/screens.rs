use std::sync::{Arc, OnceLock};

use commitscape_metrics::facts::Store;
use commitscape_metrics::{Analysis, Coupling, Span};
use rayon::prelude::*;
use serde_json::Value;

use crate::api;
use crate::pack::Pack;
use crate::sections::{self, Asked, Form, Fresh, Held, Input, ToValue};

/// The Windows whose screens are worked out ahead for every head.
pub const SPANS: [Span; 3] = [Span::All, Span::Year, Span::Quarter];

/// The answers of the whole history that are stored for every head.
const WHOLE: [&str; 6] = [
    "/api/stats",
    sections::vitals::PATH,
    sections::outline::PATH,
    sections::falls::PATH,
    sections::ages::PATH,
    sections::signs::PATH,
];

/// The answers stored for each Window of `SPANS`: the screens, and what each page draws first.
const WINDOWED: [&str; 9] = [
    "/api/overview",
    "/api/activity",
    "/api/people",
    "/api/map",
    sections::landscape::PATH,
    sections::crowd::PATH,
    sections::days::PATH,
    sections::waiting::PATH,
    sections::folders::PATH,
];

/// The Window a Card draws the land over.
const LAND: Span = Span::Year;

/// One Window of `SPANS`, with what its answers share worked out once.
struct Standard<'a> {
    label: &'static str,
    a: Analysis<'a>,
    shared: OnceLock<Arc<api::Shared>>,
    store: &'a Store,
}

impl Standard<'_> {
    fn answer<F: Form>(
        &self,
        form: &F,
        input: &Input<'_>,
        path: &str,
        asked: &Asked,
    ) -> Option<F::Out> {
        let (a, cx) = (&self.a, input.context(self.label));
        match path {
            "/api/stats" => form.write(api::Stats::of(
                input.index,
                input.mainline,
                input.anchor,
                input.options,
                input.releases,
            )),
            "/api/overview" => form.write(api::Overview::of(a, &cx, &self.shared(a))),
            "/api/activity" => form.write(api::Activity::of(a, &cx, &self.shared(a))),
            "/api/people" => form.write(api::People::of(a, &cx, &self.shared(a))),
            "/api/map" => form.write(api::MapLevel::of(a, &cx, &self.shared(a), "")?),
            _ => sections::answer_in(form, input, self, path, asked),
        }
    }
}

impl Held for Standard<'_> {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared> {
        if a.window() != self.a.window() {
            return Fresh.shared(a);
        }
        self.shared
            .get_or_init(|| Arc::new(api::Shared::of(a)))
            .clone()
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        Fresh.coupling(a)
    }

    fn store(&self) -> Option<&Store> {
        Some(self.store)
    }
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

/// The standard screens of a pack's head, as the engine answers them before `top` cuts their lists: its stats and Vitals, and the overview, activity, people top of the map, and the answers each page draws first, for the whole history, the last year and the last 90 days.
pub fn standard(pack: &Pack) -> Vec<(String, Value)> {
    standard_in(&ToValue, pack)
}

/// As `standard`, written into the form asked for. The answers are worked out side by side, on every core.
pub fn standard_in<F>(form: &F, pack: &Pack) -> Vec<(String, F::Out)>
where
    F: Form + Sync,
    F::Out: Send,
{
    let input = Input::of_pack(pack);
    let store = Store::default();
    let windows = SPANS.map(|span| Standard {
        label: span.label(),
        a: Analysis::on(
            &pack.index,
            &pack.mainline,
            span.window(pack.anchor),
            pack.options,
        ),
        shared: OnceLock::new(),
        store: &store,
    });
    let mut asks = Vec::new();
    for (span, window) in SPANS.into_iter().zip(&windows) {
        if span == Span::All {
            asks.extend(WHOLE.map(|path| (path, window, None)));
        }
        let land = (span == LAND).then_some(sections::land::PATH);
        let windowed = WINDOWED.into_iter().chain(land);
        asks.extend(windowed.map(|path| (path, window, Some(("window", window.label)))));
    }
    asks.into_par_iter()
        .filter_map(|(path, window, param)| {
            let params = param.as_slice();
            let asked = params
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect();
            let answer = window.answer(form, &input, path, &asked)?;
            Some((key(path, params), answer))
        })
        .collect()
}
