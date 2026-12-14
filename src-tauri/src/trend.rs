//! The size of one root across every scan the history keeps, and what grew between each pair of
//! neighbouring scans. Read-only over `history.json`; the "what grew" screen used to read only the
//! last pair.

use std::collections::HashMap;

use serde::Serialize;

use crate::history::{self, FolderGrowth, Snapshot};

/// Folders listed per step; the screen shows a short list for the step the user picked.
const PER_STEP: usize = 5;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub taken_at: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// Total size at the end of the step minus at its start; negative when the root shrank.
    pub delta: i64,
    pub grown: Vec<FolderGrowth>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Trend {
    pub root: String,
    /// Oldest first.
    pub points: Vec<Point>,
    /// `steps[i]` goes from `points[i]` to `points[i + 1]`.
    pub steps: Vec<Step>,
    /// Folders below the root that grew in every step, when there are at least two steps.
    pub steady: Vec<String>,
}

/// The trend of `root`; `None` until it has been scanned at least twice.
pub fn of(store: &[Snapshot], root: &str) -> Option<Trend> {
    let mut snaps: Vec<&Snapshot> = store.iter().filter(|s| s.root == root).collect();
    // The store keeps insertion order, but a clock moved backwards must not scramble the chart.
    snaps.sort_by_key(|s| s.taken_at);
    if snaps.len() < 2 {
        return None;
    }
    let steps: Vec<Step> = snaps
        .windows(2)
        .map(|w| {
            let g = history::compare(w[0], w[1]);
            Step {
                delta: g.delta,
                grown: g.grown.into_iter().take(PER_STEP).collect(),
            }
        })
        .collect();
    Some(Trend {
        root: root.to_owned(),
        points: snaps
            .iter()
            .map(|s| Point {
                taken_at: s.taken_at,
                total: s.total,
            })
            .collect(),
        steady: steady(&steps, root),
        steps,
    })
}

/// The root itself grows whenever anything does, so it is never news here.
fn steady(steps: &[Step], root: &str) -> Vec<String> {
    if steps.len() < 2 {
        return Vec::new();
    }
    let mut seen: HashMap<&str, usize> = HashMap::new();
    for s in steps {
        for g in &s.grown {
            *seen.entry(g.path.as_str()).or_default() += 1;
        }
    }
    let mut out: Vec<String> = seen
        .into_iter()
        .filter(|&(p, n)| n == steps.len() && p != root)
        .map(|(p, _)| p.to_owned())
        .collect();
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::Folder;

    const MB: u64 = 1 << 20;

    fn snap(root: &str, at: u64, folders: &[(&str, u64)]) -> Snapshot {
        Snapshot {
            root: root.into(),
            taken_at: at,
            total: folders.iter().map(|f| f.1).max().unwrap_or(0),
            folders: folders
                .iter()
                .map(|&(p, size)| Folder {
                    path: p.into(),
                    size,
                })
                .collect(),
        }
    }

    #[test]
    fn needs_two_scans_of_the_same_root() {
        let store = vec![
            snap("/a", 1, &[("/a", 500 * MB)]),
            snap("/b", 2, &[("/b", 500 * MB)]),
        ];
        assert_eq!(of(&store, "/a"), None);
    }

    #[test]
    fn every_kept_scan_becomes_a_point_and_each_pair_a_step() {
        let store = vec![
            snap(
                "/a",
                30,
                &[("/a", 900 * MB), ("/a/v", 700 * MB), ("/a/c", 200 * MB)],
            ),
            snap("/b", 15, &[("/b", 500 * MB)]),
            snap(
                "/a",
                10,
                &[("/a", 500 * MB), ("/a/v", 400 * MB), ("/a/c", 100 * MB)],
            ),
            snap(
                "/a",
                20,
                &[("/a", 700 * MB), ("/a/v", 550 * MB), ("/a/c", 150 * MB)],
            ),
        ];
        let t = of(&store, "/a").unwrap();
        let at: Vec<u64> = t.points.iter().map(|p| p.taken_at).collect();
        assert_eq!(at, [10, 20, 30], "oldest first, other roots left out");
        assert_eq!(t.steps.len(), 2);
        assert_eq!(t.steps[0].delta, (200 * MB) as i64);
        // `/a/v` grew past the noise floor in both steps; `/a/c` never did.
        assert_eq!(t.steady, ["/a/v"]);
    }

    #[test]
    fn a_folder_that_grew_once_is_not_steady() {
        let store = vec![
            snap("/a", 1, &[("/a", 500 * MB), ("/a/v", 400 * MB)]),
            snap("/a", 2, &[("/a", 700 * MB), ("/a/v", 600 * MB)]),
            snap("/a", 3, &[("/a", 700 * MB), ("/a/v", 600 * MB)]),
        ];
        assert!(of(&store, "/a").unwrap().steady.is_empty());
    }
}
