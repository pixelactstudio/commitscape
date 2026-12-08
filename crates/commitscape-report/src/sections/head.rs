use std::collections::BTreeMap;

use commitscape_core::Index;
use serde_json::Value;

use super::affiliation::{self, Affiliation};

/// Every Head Section with its answer, under the key it is asked by: what needs the email addresses a pack drops, worked out from an Index that still holds them. No answer holds an address.
pub fn of(index: &Index, mainline: &[u8], anchor: i64) -> BTreeMap<String, Value> {
    let mut out = BTreeMap::new();
    if let Ok(v) = serde_json::to_value(Affiliation::of(index, mainline, anchor)) {
        out.insert(affiliation::KEY.to_string(), v);
    }
    out
}
