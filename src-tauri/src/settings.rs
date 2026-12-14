use crate::error::AppResult;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Settings {
    /// Recently opened galley directories, the most recent first.
    #[serde(default)]
    pub recent_dirs: Vec<String>,
    #[serde(default)]
    pub zoom: Option<f64>,
    #[serde(default)]
    pub paper_width: Option<u32>,
    #[serde(default)]
    pub sidebar_left_width: Option<u32>,
    #[serde(default)]
    pub sidebar_right_width: Option<u32>,
    /// Height of the table of contents below the document tree.
    #[serde(default)]
    pub contents_height: Option<u32>,
    #[serde(default)]
    pub copy_as_markdown: Option<bool>,
    /// The id of the font of the rendered document.
    #[serde(default)]
    pub doc_font: Option<String>,
    /// The id of the font of the editor of write mode.
    #[serde(default)]
    pub editor_font: Option<String>,
    /// The font size of the editor of write mode, in CSS pixels.
    #[serde(default)]
    pub editor_font_size: Option<u32>,
    /// True if the preview of write mode follows the cursor of the editor.
    #[serde(default)]
    pub follow_cursor: Option<bool>,
    /// True if Ctrl + wheel and the pinch of a trackpad change the text size.
    #[serde(default)]
    pub wheel_zoom: Option<bool>,
    /// The options of the PDF export. The frontend checks the values.
    #[serde(default)]
    pub pdf: Option<serde_json::Value>,
    /// Names that the user gives to the tabs of galley directories, by path.
    #[serde(default)]
    pub tab_names: BTreeMap<String, String>,
    /// The session ids of the chats with `claude`, by galley path and
    /// document name.
    #[serde(default)]
    pub chat_sessions: BTreeMap<String, BTreeMap<String, String>>,
    /// The model of the chats, or none for the default model of `claude`.
    #[serde(default)]
    pub chat_model: Option<String>,
    /// The height of the agent output below the annotations.
    #[serde(default)]
    pub chat_height: Option<u32>,
    /// The path of the `claude` binary. Without it, Galley finds `claude` on
    /// the PATH.
    #[serde(default)]
    pub claude_path: Option<String>,
}

const FILE_NAME: &str = "settings.json";
const RECENT_LIMIT: usize = 8;

impl Settings {
    pub fn load(dir: &Path) -> AppResult<Self> {
        let p = dir.join(FILE_NAME);
        if !p.exists() {
            return Ok(Self::default());
        }
        let raw = std::fs::read_to_string(&p)?;
        Ok(serde_json::from_str(&raw).unwrap_or_default())
    }

    pub fn save(&self, dir: &Path) -> AppResult<()> {
        std::fs::create_dir_all(dir)?;
        let p = dir.join(FILE_NAME);
        let tmp = dir.join(format!("{FILE_NAME}.tmp"));
        let raw = serde_json::to_string_pretty(self)?;
        std::fs::write(&tmp, raw)?;
        std::fs::rename(&tmp, &p)?;
        Ok(())
    }

    /// Moves `dir` to the front of the recent directories.
    pub fn push_recent(&mut self, dir: String) {
        self.recent_dirs.retain(|d| d != &dir);
        self.recent_dirs.insert(0, dir);
        self.recent_dirs.truncate(RECENT_LIMIT);
    }

    /// Removes `dir` from the recent directories.
    pub fn remove_recent(&mut self, dir: &str) {
        self.recent_dirs.retain(|d| d != dir);
    }

    /// Sets the tab name of the galley directory `dir`. An empty name removes
    /// the name, so that the tab shows the directory name.
    pub fn set_tab_name(&mut self, dir: &str, name: &str) {
        let name = name.trim();
        if name.is_empty() {
            self.tab_names.remove(dir);
        } else {
            self.tab_names.insert(dir.to_string(), name.to_string());
        }
    }

    /// Sets the session of the chat of `document` in the galley `dir`. `None`
    /// removes it.
    pub fn set_chat_session(&mut self, dir: &str, document: &str, session: Option<&str>) {
        let sessions = self.chat_sessions.entry(dir.to_string()).or_default();
        match session {
            Some(s) => {
                sessions.insert(document.to_string(), s.to_string());
            }
            None => {
                sessions.remove(document);
            }
        }
        if sessions.is_empty() {
            self.chat_sessions.remove(dir);
        }
    }

    /// Loads the settings from `dir`, applies `f` and saves them.
    pub fn update(dir: &Path, f: impl FnOnce(&mut Settings)) -> AppResult<()> {
        let mut s = Self::load(dir)?;
        f(&mut s);
        s.save(dir)
    }
}

pub fn data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("galley")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn round_trip_with_update() {
        let dir = tempdir().unwrap();
        Settings::update(dir.path(), |s| s.push_recent("/tmp/g".into())).unwrap();
        let loaded = Settings::load(dir.path()).unwrap();
        assert_eq!(loaded.recent_dirs, ["/tmp/g"]);
    }

    #[test]
    fn remove_recent_keeps_the_others() {
        let mut s = Settings::default();
        s.push_recent("/g/a".into());
        s.push_recent("/g/b".into());
        s.remove_recent("/g/a");
        s.remove_recent("/g/missing");
        assert_eq!(s.recent_dirs, ["/g/b"]);
    }

    #[test]
    fn push_recent_dedups_and_caps() {
        let mut s = Settings::default();
        for i in 0..20 {
            s.push_recent(format!("/g/{i}"));
        }
        s.push_recent("/g/15".into());
        assert_eq!(s.recent_dirs.len(), RECENT_LIMIT);
        assert_eq!(s.recent_dirs[0], "/g/15");
        assert_eq!(s.recent_dirs.iter().filter(|d| *d == "/g/15").count(), 1);
    }

    #[test]
    fn set_tab_name_trims_and_removes_empty_names() {
        let mut s = Settings::default();
        s.set_tab_name("/g/a", "  Alpha ");
        assert_eq!(s.tab_names.get("/g/a").map(String::as_str), Some("Alpha"));
        s.set_tab_name("/g/a", " ");
        assert!(s.tab_names.is_empty());
    }

    #[test]
    fn set_chat_session_adds_and_removes() {
        let mut s = Settings::default();
        s.set_chat_session("/g/a", "doc", Some("id"));
        assert_eq!(s.chat_sessions["/g/a"]["doc"], "id");
        s.set_chat_session("/g/a", "doc", None);
        assert!(s.chat_sessions.is_empty());
    }

    #[test]
    fn load_missing_file_is_default() {
        let dir = tempdir().unwrap();
        assert!(Settings::load(dir.path()).unwrap().recent_dirs.is_empty());
    }

    #[test]
    fn load_corrupt_file_falls_back_to_default() {
        let dir = tempdir().unwrap();
        std::fs::write(dir.path().join("settings.json"), "{not json").unwrap();
        assert!(Settings::load(dir.path()).unwrap().recent_dirs.is_empty());
    }
}
