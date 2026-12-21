mod background;
mod category;
pub mod cli;
mod commands;
mod disks;
mod downloads;
mod dupes;
mod empty;
mod export;
mod guard;
mod history;
mod junk;
mod junk_ai_defs;
mod junk_apps_defs;
mod junk_browsers_defs;
mod junk_builds;
mod junk_defs;
mod junk_desktop_defs;
mod junk_desktop_extra_defs;
mod junk_electron_defs;
mod junk_groups;
mod junk_leftovers_defs;
mod junk_models;
mod junk_native_defs;
mod junk_optin_defs;
mod junk_projects;
mod junk_tools_defs;
mod junk_volumes;
#[cfg(windows)]
mod junk_windows_apps_defs;
#[cfg(windows)]
mod junk_windows_defs;
mod listing;
mod lockers;
mod model;
mod query;
mod recycle_bin;
mod remove;
mod scan;
mod scan_gate;
mod tree;
mod trend;
mod undo;
mod vdisk;
mod view;
mod worktrees;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First: a second launch (say, from the Start menu while the login start sits in the tray)
        // hands over to the running app instead of opening another window and scanning twice.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            background::show(app)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args([background::FLAG])
                .build(),
        )
        .setup(|app| Ok(background::setup(app)?))
        .on_window_event(background::on_window_event)
        .manage(commands::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::scan_cmd::start_scan,
            commands::scan_cmd::cancel_scan,
            commands::scan_cmd::get_view,
            commands::scan_cmd::get_suggestions,
            commands::scan_cmd::get_stale_deps,
            commands::scan_cmd::get_growth,
            commands::insight_cmd::forgotten_downloads,
            commands::insight_cmd::get_trend,
            commands::scan_cmd::largest_files,
            commands::scan_cmd::search_files,
            commands::scan_cmd::export_report,
            commands::delete::delete_paths,
            commands::junk_cmd::junk_scan,
            commands::junk_cmd::cancel_junk_scan,
            commands::junk_cmd::junk_clean,
            commands::junk_cmd::junk_preview,
            commands::dupes_cmd::find_duplicates,
            commands::empty_cmd::find_empty,
            commands::empty_cmd::delete_broken_links,
            commands::worktrees_cmd::find_worktrees,
            commands::worktrees_cmd::delete_worktrees,
            commands::dupes_cmd::cancel_duplicates,
            disks::disk_info,
            disks::list_disks,
            commands::system::home_dir,
            commands::system::recycle_bin_info,
            commands::system::empty_recycle_bin,
            commands::undo_cmd::restore_last,
            commands::vdisk_cmd::find_vdisks,
            commands::vdisk_cmd::compact_vdisk,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
