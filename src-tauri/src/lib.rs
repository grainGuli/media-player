mod media;

use media::MediaItem;
use std::path::PathBuf;

fn config_file() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("tauri-media-player")
        .join("folders.json")
}

#[tauri::command]
fn default_folders() -> Vec<String> {
    let mut out = Vec::new();
    if let Some(home) = dirs::home_dir() {
        for sub in ["Music", "Videos", "Pictures"] {
            let path = home.join(sub);
            if path.is_dir() {
                out.push(path.to_string_lossy().to_string());
            }
        }
    }
    out
}

#[tauri::command]
fn load_folders() -> Vec<String> {
    let stored: Vec<String> = std::fs::read_to_string(config_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let folders: Vec<String> = stored
        .into_iter()
        .filter(|p| PathBuf::from(p).is_dir())
        .collect();
    if folders.is_empty() {
        default_folders()
    } else {
        folders
    }
}

#[tauri::command]
fn save_folders(folders: Vec<String>) -> Result<(), String> {
    let path = config_file();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&folders).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
async fn scan_media(folders: Vec<String>) -> Result<Vec<MediaItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let paths: Vec<PathBuf> = folders.into_iter().map(PathBuf::from).collect();
        media::scan(&paths)
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            default_folders,
            load_folders,
            save_folders,
            scan_media
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
