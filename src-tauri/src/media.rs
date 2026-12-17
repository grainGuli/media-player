use lofty::{file::AudioFile, file::TaggedFileExt, read_from_path, tag::Accessor};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Audio,
    Video,
    Image,
}

impl MediaKind {
    #[allow(dead_code)]
    pub fn label(self) -> &'static str {
        match self {
            MediaKind::Audio => "音乐",
            MediaKind::Video => "视频",
            MediaKind::Image => "图片",
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct MediaItem {
    pub path: String,
    pub name: String,
    pub kind: MediaKind,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: Option<f64>,
}

const AUDIO_EXT: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "oga", "m4a", "aac", "wma", "aiff", "aif", "opus", "mp2",
];
const VIDEO_EXT: &[&str] = &[
    "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "mpg", "mpeg", "3gp", "ts", "rmvb",
];
const IMAGE_EXT: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "bmp", "tif", "tiff", "ico", "svg",
];

pub fn kind_for(path: &Path) -> Option<MediaKind> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if AUDIO_EXT.contains(&ext.as_str()) {
        Some(MediaKind::Audio)
    } else if VIDEO_EXT.contains(&ext.as_str()) {
        Some(MediaKind::Video)
    } else if IMAGE_EXT.contains(&ext.as_str()) {
        Some(MediaKind::Image)
    } else {
        None
    }
}

fn read_audio_meta(path: &Path) -> (String, String, String, Option<f64>) {
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("未知曲目")
        .to_string();
    match read_from_path(path) {
        Ok(tagged) => {
            let tag = tagged.primary_tag();
            let title = tag
                .and_then(|t| t.title())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty());
            let artist = tag
                .and_then(|t| t.artist())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty());
            let album = tag
                .and_then(|t| t.album())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty());
            let duration = tagged.properties().duration().as_secs_f64();
            let duration = if duration.is_finite() && duration > 0.0 {
                Some(duration)
            } else {
                None
            };
            (
                title.unwrap_or_else(|| name.clone()),
                artist.unwrap_or_default(),
                album.unwrap_or_default(),
                duration,
            )
        }
        Err(_) => (name, String::new(), String::new(), None),
    }
}

fn make_item(path: PathBuf) -> Option<MediaItem> {
    let kind = kind_for(&path)?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let (title, artist, album, duration) = if kind == MediaKind::Audio {
        read_audio_meta(&path)
    } else {
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&name)
            .to_string();
        (stem, String::new(), String::new(), None)
    };
    Some(MediaItem {
        path: path.to_string_lossy().to_string(),
        name,
        kind,
        title,
        artist,
        album,
        duration,
    })
}

fn walk(dir: &Path, depth: u32, seen: &mut HashSet<PathBuf>, out: &mut Vec<MediaItem>) {
    if depth > 10 {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || name.starts_with('~') {
            continue;
        }
        if path.is_dir() {
            let canonical = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
            if seen.insert(canonical) {
                walk(&path, depth + 1, seen, out);
            }
        } else if let Some(item) = make_item(path) {
            out.push(item);
        }
    }
}

/// Recursively scan the given folders for supported media files.
pub fn scan(folders: &[PathBuf]) -> Vec<MediaItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for folder in folders {
        if folder.is_dir() {
            let canonical = fs::canonicalize(folder).unwrap_or_else(|_| folder.clone());
            if seen.insert(canonical) {
                walk(folder, 0, &mut seen, &mut items);
            }
        }
    }
    items.sort_by(|a, b| {
        a.kind
            .cmp(&b.kind)
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });
    items
}