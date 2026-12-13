use std::sync::atomic::{AtomicBool, Ordering};

/// Admits one disk scan at a time: two scans would share one `Progress`, reset each other's
/// counters and cancel flag, and leave the older root authorising removals meanwhile.
#[derive(Default)]
pub struct ScanGate(AtomicBool);

/// Proof that a scan holds the gate; dropping it (also while unwinding) lets the next one in.
pub struct ScanSlot<'a>(&'a AtomicBool);

impl ScanGate {
    /// `None` while another scan holds the gate.
    pub fn try_enter(&self) -> Option<ScanSlot<'_>> {
        self.0
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| ScanSlot(&self.0))
    }
}

impl Drop for ScanSlot<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::panic::{catch_unwind, AssertUnwindSafe};

    #[test]
    fn a_second_scan_is_refused_while_the_first_runs() {
        let gate = ScanGate::default();
        let first = gate.try_enter();
        assert!(first.is_some());
        assert!(gate.try_enter().is_none());
        drop(first);
        assert!(gate.try_enter().is_some());
    }

    #[test]
    fn a_panicking_scan_still_frees_the_gate() {
        let gate = ScanGate::default();
        let outcome = catch_unwind(AssertUnwindSafe(|| {
            let _slot = gate.try_enter().expect("gate starts free");
            panic!("scan failed");
        }));
        assert!(outcome.is_err());
        assert!(gate.try_enter().is_some());
    }

    #[test]
    fn only_one_of_many_racing_scans_gets_in() {
        let gate = ScanGate::default();
        let barrier = std::sync::Barrier::new(8);
        let admitted: usize = std::thread::scope(|s| {
            let handles: Vec<_> = (0..8)
                .map(|_| {
                    s.spawn(|| {
                        barrier.wait();
                        // Held until every thread has tried, so a late one cannot slip in.
                        let slot = gate.try_enter();
                        barrier.wait();
                        usize::from(slot.is_some())
                    })
                })
                .collect();
            handles.into_iter().map(|h| h.join().unwrap()).sum()
        });
        assert_eq!(admitted, 1);
    }
}
