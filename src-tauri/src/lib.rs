mod capture;
mod chat;
mod cli;
mod commands;
mod copy_image;
mod error;
mod fs;
mod galley;
#[cfg(target_os = "macos")]
mod macos;
mod pdf;
mod protocol;
mod settings;

use commands::{InitialDir, OpenDirs};
use tauri::Manager;

#[cfg(target_os = "macos")]
pub use macos::use_login_shell_path;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let initial = cli::resolve(&args);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol(protocol::SCHEME, protocol::handle)
        .manage(OpenDirs::default())
        .manage(InitialDir(initial))
        .manage(chat::Chats::default())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                copy_image::install(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_initial_dir,
            commands::get_recent_dirs,
            commands::remove_recent_dir,
            commands::get_tab_names,
            commands::set_tab_name,
            commands::create_dir,
            commands::open_dir,
            commands::close_dir,
            commands::scan_dir,
            commands::init_rules,
            commands::read_rules,
            commands::write_rules,
            commands::rules_template,
            commands::read_file,
            commands::read_binary,
            commands::read_annotations,
            commands::write_annotations,
            commands::create_document,
            commands::write_document,
            commands::new_snapshot,
            commands::delete_document,
            commands::delete_snapshots,
            commands::hash_files,
            commands::search,
            commands::open_in_file_manager,
            commands::export_pdf,
            commands::capture_region,
            commands::write_region_image,
            commands::write_image,
            commands::import_image,
            commands::clipboard_image,
            commands::clipboard_files,
            commands::save_preferences,
            commands::load_preferences,
            commands::chat_claude_path,
            commands::chat_sessions,
            commands::set_chat_session,
            commands::chat_history,
            commands::chat_send,
            commands::chat_interrupt,
            commands::chat_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
