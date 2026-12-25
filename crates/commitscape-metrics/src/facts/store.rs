use std::any::{Any, TypeId};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

type Kept = Arc<dyn Any + Send + Sync>;

struct Once<T>(OnceLock<Arc<T>>);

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

    /// The same for a thing that takes long to make: one thread makes it while the others that ask wait, so nothing it does may run on rayon's pool.
    pub fn keep_once<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Arc<T> {
        let slot = self.keep(|| Once(OnceLock::new()));
        slot.0.get_or_init(|| Arc::new(make())).clone()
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
    use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
    use std::time::Duration;

    use super::*;
    use crate::spread::spread;

    #[test]
    fn one_of_each_type_is_made_once() {
        let store = Store::default();
        assert_eq!(*store.keep(|| 7u32), 7);
        assert_eq!(*store.keep(|| 8u32), 7);
        assert_eq!(*store.keep(|| "seven".to_string()), "seven");
        assert_eq!(*store.keep(|| *store.keep(|| 9u64) + 1), 9);
    }

    #[test]
    fn those_who_ask_at_once_wait_for_the_one_who_makes_it() {
        let (store, made) = (Store::default(), AtomicU32::new(0));
        let asked = spread(vec![(); 6], |()| {
            *store.keep_once(|| {
                std::thread::sleep(Duration::from_millis(20));
                made.fetch_add(1, Relaxed) + 5
            })
        });
        assert_eq!(asked, [5; 6]);
        assert_eq!(made.into_inner(), 1);
    }
}
