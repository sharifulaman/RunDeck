//! Saves the project list as a small JSON file in the app's config folder.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub lang: String,
    pub dir: String,
    pub cmd: String,
    /// The port the program listens on, for the status dot and "Open in browser".
    #[serde(default)]
    pub port: Option<u16>,
    /// `KEY=VALUE` lines given to the command.
    #[serde(default)]
    pub env: String,
    /// Also load `.env` from the project folder (the lines above win).
    #[serde(default)]
    pub dotenv: bool,
    /// Start it again when it crashes (exits with an error on its own).
    #[serde(default)]
    pub auto_restart: bool,
    /// Restart when a source file in the folder changes.
    #[serde(default)]
    pub watch: bool,
    /// Extra names / `*.ext` / paths the watcher should not react to.
    #[serde(default)]
    pub watch_ignore: String,
    /// Extra one-off commands such as Test, Build, Migrate.
    #[serde(default)]
    pub tasks: Vec<Task>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Task {
    pub name: String,
    pub cmd: String,
}

#[derive(Serialize, Deserialize, Default)]
struct File {
    projects: Vec<Project>,
}

/// A missing or unreadable file simply means "no projects yet".
pub fn load(path: &Path) -> Vec<Project> {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<File>(&s).ok())
        .map(|f| f.projects)
        .unwrap_or_default()
}

/// Reads a file written by `save` (an exported list), or a bare JSON array of projects.
pub fn read_any(path: &Path) -> Result<Vec<Project>, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("Could not read the file: {e}"))?;
    serde_json::from_str::<File>(&text)
        .map(|f| f.projects)
        .or_else(|_| serde_json::from_str::<Vec<Project>>(&text))
        .map_err(|_| "This file is not a RunDeck project list.".to_string())
}

pub fn save(path: &Path, projects: &[Project]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&File {
        projects: projects.to_vec(),
    })
    .map_err(|e| e.to_string())?;
    // write to a temp file first so a crash can never leave a half-written list
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let path = std::env::temp_dir().join("rundeck_store_test/projects.json");
        let _ = fs::remove_file(&path);
        assert!(load(&path).is_empty());
        let list = vec![Project {
            id: "1".into(),
            name: "shop-api".into(),
            lang: "Go".into(),
            dir: "~/shop".into(),
            cmd: "go run main.go".into(),
            port: Some(8080),
            auto_restart: true,
            tasks: vec![Task { name: "Test".into(), cmd: "go test ./...".into() }],
            ..Default::default()
        }];
        save(&path, &list).unwrap();
        let back = load(&path);
        assert_eq!(back.len(), 1);
        assert_eq!(back[0], list[0]);
        assert_eq!(read_any(&path).unwrap(), list);
    }

    #[test]
    fn old_files_still_load() {
        let path = std::env::temp_dir().join("rundeck_store_old/projects.json");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, r#"{"projects":[{"id":"1","name":"a","lang":"Go","dir":"/x","cmd":"go run ."}]}"#).unwrap();
        let back = load(&path);
        assert_eq!(back[0].port, None);
        assert!(back[0].tasks.is_empty());
    }
}
