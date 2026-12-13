mod category;
pub mod cli;
mod commands;
mod disks;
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
mod listing;
mod lockers;
mod model;
mod query;
mod remove;
mod scan;
mod scan_gate;
mod view;
mod worktrees;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(commands::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::start_scan,
            commands::cancel_scan,
            commands::get_view,
            commands::get_suggestions,
            commands::get_stale_deps,
            commands::get_growth,
            commands::largest_files,
            commands::search_files,
            commands::export_report,
            commands::delete_paths,
            commands::junk_scan,
            commands::junk_clean,
            commands::junk_preview,
            commands::find_duplicates,
            commands::find_empty,
            commands::delete_broken_links,
            commands::find_worktrees,
            commands::delete_worktrees,
            commands::cancel_duplicates,
            disks::disk_info,
            disks::list_disks,
            commands::home_dir,
            commands::recycle_bin_info,
            commands::empty_recycle_bin,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
