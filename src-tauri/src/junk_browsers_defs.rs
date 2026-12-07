//! Less common Chromium and Firefox-family browsers on Windows, with the same cache folders as
//! the main browsers in `junk_defs`. Locations checked against Winapp2.ini
//! (<https://github.com/MoscaDotTo/Winapp2>, CC BY-SA 4.0); only cache folders are reused, never
//! profile data.

use crate::junk_defs::JunkDef;
#[cfg(windows)]
use crate::junk_defs::{chromium_caches, def, whole, Base, Rule};
#[cfg(windows)]
use crate::junk_groups::NAVEGADORES;

#[cfg(windows)]
chromium_caches!(CENT_CACHES, "CentBrowser");
#[cfg(windows)]
chromium_caches!(SUPERMIUM_CACHES, "Supermium");
#[cfg(windows)]
chromium_caches!(CROMITE_CACHES, "Cromite");
#[cfg(windows)]
chromium_caches!(HELIUM_CACHES, "imput/Helium");
#[cfg(windows)]
chromium_caches!(SAMSUNG_CACHES, "Samsung/Internet");

/// Firefox forks keep the disposable part of each profile under `%LOCALAPPDATA%`.
#[cfg(windows)]
macro_rules! gecko_caches {
    ($profiles:literal) => {
        vec![
            whole(concat!($profiles, "/*/*cache*")),
            whole(concat!($profiles, "/*/thumbnails")),
        ]
    };
}

#[cfg(windows)]
pub fn definitions() -> Vec<JunkDef> {
    let chromium: [(&'static str, &'static str, &[Rule]); 5] = [
        ("cent-browser", "Cent Browser", CENT_CACHES),
        ("supermium", "Supermium", SUPERMIUM_CACHES),
        ("cromite", "Cromite", CROMITE_CACHES),
        ("helium", "Helium", HELIUM_CACHES),
        ("samsung-internet", "Samsung Internet", SAMSUNG_CACHES),
    ];
    let mut v: Vec<JunkDef> = chromium
        .into_iter()
        .map(|(id, label, rules)| def(id, label, NAVEGADORES, Base::Local, rules.to_vec()))
        .collect();
    v.extend([
        def(
            "zen",
            "Zen Browser",
            NAVEGADORES,
            Base::Local,
            gecko_caches!("Zen/Profiles"),
        ),
        def(
            "floorp",
            "Floorp",
            NAVEGADORES,
            Base::Local,
            gecko_caches!("Floorp/Profiles"),
        ),
        def(
            "pale-moon",
            "Pale Moon",
            NAVEGADORES,
            Base::Local,
            gecko_caches!("Moonchild Productions/Pale Moon/Profiles"),
        ),
        def(
            "mullvad-browser",
            "Mullvad Browser",
            NAVEGADORES,
            Base::Local,
            gecko_caches!("Mullvad/MullvadBrowser/Profiles"),
        ),
    ]);
    v
}

#[cfg(not(windows))]
pub fn definitions() -> Vec<JunkDef> {
    Vec::new()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn every_rule_stays_inside_a_cache_or_thumbnail_folder() {
        for d in definitions() {
            for r in &d.rules {
                let leaf = r.path.rsplit('/').next().unwrap_or_default().to_lowercase();
                assert!(
                    leaf.contains("cache")
                        || matches!(leaf.as_str(), "thumbnails" | "blob_storage" | "crashpad"),
                    "{}: {}",
                    d.id,
                    r.path
                );
            }
        }
    }
}
