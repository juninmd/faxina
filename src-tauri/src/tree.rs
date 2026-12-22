//! The one depth-first walk over the scanned tree, shared by the search, the biggest files, the
//! forgotten downloads and the suggestions. Synthetic "small files" buckets are never visited:
//! they have no path of their own.

use std::path::{Path, PathBuf};

use crate::model::Node;

/// Where the walk stands. The path is only assembled on request: most visits reject the node by
/// size or name, and building a `PathBuf` for each of them was the bulk of a whole-drive walk.
pub struct Trail<'t> {
    root: &'t Path,
    names: Vec<&'t str>,
}

impl Trail<'_> {
    pub fn is_root(&self) -> bool {
        self.names.is_empty()
    }

    pub fn path(&self) -> PathBuf {
        // Sized up front: growing the buffer once per folder cost more than the walk itself.
        let len = self.names.iter().map(|n| n.len() + 1).sum::<usize>();
        let mut path = PathBuf::with_capacity(self.root.as_os_str().len() + len + 1);
        path.push(self.root);
        path.extend(&self.names);
        path
    }
}

/// Calls `visit` on `tree` and everything below it, parents first and children in their stored
/// order (largest first after a scan). A visit returning `false` skips what is below that node.
pub fn walk<'t>(
    tree: &'t Node,
    root: &'t Path,
    mut visit: impl FnMut(&'t Node, &Trail<'t>) -> bool,
) {
    let mut trail = Trail {
        root,
        names: Vec::new(),
    };
    step(tree, &mut trail, &mut visit);
}

fn step<'t>(
    node: &'t Node,
    trail: &mut Trail<'t>,
    visit: &mut impl FnMut(&'t Node, &Trail<'t>) -> bool,
) {
    if node.grouped || !visit(node, trail) {
        return;
    }
    for child in &node.children {
        trail.names.push(&child.name);
        step(child, trail, visit);
        trail.names.pop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Kind;

    fn dir(name: &str, children: Vec<Node>) -> Node {
        Node {
            is_dir: true,
            children,
            ..Node::file(name.into(), 1, 1, Kind::Other)
        }
    }

    fn file(name: &str) -> Node {
        Node::file(name.into(), 1, 1, Kind::Other)
    }

    #[test]
    fn paths_follow_the_walk_back_up_and_a_false_skips_only_that_branch() {
        let mut bucket = file("9 arquivos pequenos");
        bucket.grouped = true;
        let tree = dir(
            "/r",
            vec![
                dir("skip", vec![file("hidden")]),
                dir("a", vec![file("x"), bucket]),
                file("y"),
            ],
        );
        let mut seen = Vec::new();
        walk(&tree, Path::new("/r"), |node, trail| {
            assert_eq!(trail.is_root(), node.name == "/r");
            seen.push(trail.path());
            node.name != "skip"
        });
        let expected = ["/r", "/r/skip", "/r/a", "/r/a/x", "/r/y"].map(PathBuf::from);
        assert_eq!(seen, expected);
    }
}
