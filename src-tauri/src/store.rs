//! Saves the project list as a small JSON file in the app's config folder.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Project {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub lang: String,
    pub dir: String,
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
        }];
        save(&path, &list).unwrap();
        let back = load(&path);
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].cmd, "go run main.go");
    }
}
