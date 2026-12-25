use commitscape_core::AuthorId;
use commitscape_metrics::Analysis;
use commitscape_report::api;
use commitscape_report::lists::Ask;
use commitscape_report::sections::{self, Held};
use serde::Serialize;
use serde_json::Value;

use crate::loaded::LoadedPack;
use crate::params::{self, Asked};

const SCREENS: [&str; 6] = [
    "/api/overview",
    "/api/activity",
    "/api/people",
    "/api/person",
    "/api/map",
    "/api/file",
];

fn value(answer: impl Serialize) -> Option<Value> {
    serde_json::to_value(answer).ok()
}

fn person_id(asked: &Asked) -> Option<AuthorId> {
    author_in(asked, "id")
}

fn author_in(asked: &Asked, name: &str) -> Option<AuthorId> {
    let n = asked.get(name).map_or(f64::NAN, params::Param::number);
    let whole = n.is_finite() && n.fract() == 0.0;
    (whole && (0.0..=f64::from(u32::MAX)).contains(&n)).then_some(AuthorId(n as u32))
}

/// One Data Source answer from a pack before `top` cuts its lists, exactly as `answer(view, path, askedOf(params))` works it out from the Stored Index: the screens of any Window, `/api/stats` and the Report's Sections; None where that gives null.
pub fn whole(held: &LoadedPack, path: &str, asked: &Asked) -> Option<Value> {
    let pack = &held.pack;
    if path == "/api/stats" {
        return value(api::Stats::of(
            &pack.index,
            &pack.mainline,
            pack.anchor,
            pack.options,
            &pack.releases,
        ));
    }
    if !SCREENS.contains(&path) {
        return sections::answer(&held.section_input(), held, path, &params::texts(asked));
    }
    let asking = params::window_of(pack.anchor, asked)?;
    let cx = held.context(&asking.label);
    if path == "/api/activity" && asked.contains_key("person") {
        let person = author_in(asked, "person")?;
        return value(api::Activity::of_person(
            &pack.index,
            &pack.mainline,
            asking.window,
            pack.options,
            &cx,
            person,
        ));
    }
    let a = Analysis::on(&pack.index, &pack.mainline, asking.window, pack.options);
    match path {
        "/api/overview" => value(api::Overview::of(&a, &cx, &held.shared(&a))),
        "/api/activity" => value(api::Activity::of(&a, &cx, &held.shared(&a))),
        "/api/people" => value(api::People::of(&a, &cx, &held.shared(&a))),
        "/api/person" => {
            let id = person_id(asked)?;
            value(api::Person::of(&a, &cx, &held.shared(&a), id)?)
        }
        "/api/map" => {
            let at = asked
                .get("path")
                .map(params::Param::text)
                .unwrap_or_default();
            value(api::MapLevel::of(&a, &cx, &held.shared(&a), &at)?)
        }
        "/api/file" => {
            let at = asked.get("path").filter(|p| p.is_truthy())?.text();
            let mut file = api::File::of(&a, &cx, &held.coupling(&a), &at)?;
            sections::releases::fill_released(&held.section_input(), &mut file.commits);
            value(file)
        }
        _ => None,
    }
}

/// One Data Source answer from a pack with its lists already cut to the page `ask` names, as JSON, for the answers whose rows cost much more than a page of them; None for every other one.
pub fn page(held: &LoadedPack, path: &str, asked: &Asked, ask: &Ask) -> Option<Vec<u8>> {
    let page = sections::page(&held.section_input(), path, &params::texts(asked), ask)?;
    serde_json::to_vec(&page).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_screen_the_engine_answers_is_in_the_catalog() {
        for path in SCREENS.iter().chain(["/api/stats"].iter()) {
            assert!(
                commitscape_report::catalog::answer_of(path).is_some(),
                "{path}"
            );
        }
    }
}
