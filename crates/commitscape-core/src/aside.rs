use std::any::Any;
use std::sync::OnceLock;

/// What was worked out from an Index once and is kept beside it: never written, never compared, and left out of a copy. Whoever changes the Index empties it.
#[derive(Default)]
pub struct Aside(OnceLock<Box<dyn Any + Send + Sync>>);

impl Aside {
    /// What is kept beside the Index, made the first time it is asked for; None when it is of another type.
    pub fn get_or_make<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Option<&T> {
        let kept: &(dyn Any + Send + Sync) = &**self.0.get_or_init(|| Box::new(make()));
        kept.downcast_ref()
    }

    /// What is kept beside the Index, when it is there and of this type.
    pub fn get<T: Any + Send + Sync>(&self) -> Option<&T> {
        let kept: &(dyn Any + Send + Sync) = &**self.0.get()?;
        kept.downcast_ref()
    }
}

impl Clone for Aside {
    fn clone(&self) -> Self {
        Aside::default()
    }
}

impl PartialEq for Aside {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

impl std::fmt::Debug for Aside {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Aside")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_kept_is_made_once_and_left_out_of_a_copy() {
        let aside = Aside::default();
        assert_eq!(aside.get::<u32>(), None);
        assert_eq!(aside.get_or_make(|| 7u32), Some(&7));
        assert_eq!(aside.get_or_make(|| 8u32), Some(&7));
        assert_eq!(aside.get_or_make(|| "other"), None);
        assert_eq!(aside.get::<u32>(), Some(&7));
        let copy = aside.clone();
        assert_eq!(copy, aside);
        assert_eq!(copy.get_or_make(|| 8u32), Some(&8));
    }
}
