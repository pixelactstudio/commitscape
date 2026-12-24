use std::any::{Any, TypeId};
use std::sync::{Arc, Mutex, PoisonError};

type Kept = Arc<dyn Any + Send + Sync>;

/// Things worked out once and kept beside what they were worked out from: one of each type, made the first time it is asked for.
#[derive(Default)]
pub struct Store(Mutex<Vec<(TypeId, Kept)>>);

impl Store {
    /// The kept thing of a type. Making it holds no lock, so two that ask at once may both make it, and both get the first one kept.
    pub fn keep<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Arc<T> {
        if let Some(hit) = self.held() {
            return hit;
        }
        let made = Arc::new(make());
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let id = TypeId::of::<T>();
        let first = kept
            .iter()
            .find(|(t, _)| *t == id)
            .and_then(|(_, k)| k.clone().downcast::<T>().ok());
        match first {
            Some(first) => first,
            None => {
                kept.push((id, made.clone()));
                made
            }
        }
    }

    fn held<T: Any + Send + Sync>(&self) -> Option<Arc<T>> {
        let id = TypeId::of::<T>();
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.iter()
            .find(|(t, _)| *t == id)
            .and_then(|(_, k)| k.clone().downcast::<T>().ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_of_each_type_is_made_once() {
        let store = Store::default();
        assert_eq!(*store.keep(|| 7u32), 7);
        assert_eq!(*store.keep(|| 8u32), 7);
        assert_eq!(*store.keep(|| "seven".to_string()), "seven");
        assert_eq!(*store.keep(|| *store.keep(|| 9u64) + 1), 9);
    }
}
