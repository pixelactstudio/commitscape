use commitscape_core::AuthorId;
use commitscape_metrics::Analysis;
use commitscape_report::api;
use commitscape_report::lists::{Ask, Cutter};
use commitscape_report::sections::{self, Form, Held, ToBytes};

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

fn person_id(asked: &Asked) -> Option<AuthorId> {
    author_in(asked, "id")
}

fn author_in(asked: &Asked, name: &str) -> Option<AuthorId> {
    let n = asked.get(name).map_or(f64::NAN, params::Param::number);
    let whole = n.is_finite() && n.fract() == 0.0;
    (whole && (0.0..=f64::from(u32::MAX)).contains(&n)).then_some(AuthorId(n as u32))
}

fn told<F: Form>(form: &F, held: &LoadedPack, path: &str, asked: &Asked) -> Option<F::Out> {
    let pack = &held.pack;
    if path == "/api/stats" {
        return form.write(api::Stats::of(
            &pack.index,
            &pack.mainline,
            pack.anchor,
            pack.options,
            &pack.releases,
        ));
    }
    if !SCREENS.contains(&path) {
        let texts = params::texts(asked);
        return sections::answer_in(form, &held.section_input(), held, path, &texts);
    }
    let asking = params::window_of(pack.anchor, asked)?;
    let cx = held.context(&asking.label);
    if path == "/api/activity" && asked.contains_key("person") {
        let person = author_in(asked, "person")?;
        return form.write(api::Activity::of_person(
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
        "/api/overview" => form.cut(api::Overview::of(&a, &cx, &held.shared(&a))),
        "/api/activity" => form.write(api::Activity::of(&a, &cx, &held.shared(&a))),
        "/api/people" => form.cut(api::People::of(&a, &cx, &held.shared(&a))),
        "/api/person" => {
            let id = person_id(asked)?;
            form.cut(api::Person::of(&a, &cx, &held.shared(&a), id)?)
        }
        "/api/map" => {
            let at = asked
                .get("path")
                .map(params::Param::text)
                .unwrap_or_default();
            form.cut(api::MapLevel::of(&a, &cx, &held.shared(&a), &at)?)
        }
        "/api/file" => {
            let at = asked.get("path").filter(|p| p.is_truthy())?.text();
            let input = held.section_input();
            let (file, ()) = rayon::join(
                || api::File::of(&a, &cx, &held.coupling(&a), &at),
                || sections::releases::ready_released(&input, held),
            );
            let mut file = file?;
            sections::releases::fill_released(&input, held, &mut file.commits);
            form.cut(file)
        }
        _ => None,
    }
}

/// The JSON of one Data Source answer from a pack before `top` cuts its lists, exactly as `answer(view, path, askedOf(params))` works it out from the Stored Index: the screens of any Window, `/api/stats` and the Report's Sections; None where that gives null.
pub fn whole(held: &LoadedPack, path: &str, asked: &Asked) -> Option<Vec<u8>> {
    told(&ToBytes(None), held, path, asked)
}

/// The JSON of the same answer with its lists cut to the page `ask` names, of which only the rows shown are written.
pub fn page(held: &LoadedPack, path: &str, asked: &Asked, ask: &Ask) -> Option<Vec<u8>> {
    told(&ToBytes(Some(Cutter::new(path, ask))), held, path, asked)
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
