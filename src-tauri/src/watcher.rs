//! Watches a project folder and reports when source files change, so the
//! project can be restarted with the new code.

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, DebouncedEventBatch, Debouncer};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Saving several files at once (or an editor writing a file in steps) gives one restart.
const SETTLE: Duration = Duration::from_millis(500);

/// Folders that are build output, dependencies or tool data, never source code.
const IGNORED_DIRS: &[&str] = &[
    ".git", ".hg", ".svn", "node_modules", "target", "dist", "build", "out", "obj",
    "vendor", "__pycache__", ".venv", "venv", ".mypy_cache", ".pytest_cache", ".ruff_cache",
    ".idea", ".vscode", ".next", ".nuxt", ".svelte-kit", ".turbo", ".parcel-cache", "coverage",
    ".cache", "tmp", ".gradle", "storage", "logs",
];

/// Files that programs write while they run (logs, databases) or editors leave behind.
const IGNORED_SUFFIXES: &[&str] = &[
    ".log", ".tmp", ".swp", ".swx", ".swo", "~", ".DS_Store", ".db", ".sqlite", ".sqlite3",
    "-journal", "-wal", "-shm", ".pid", ".lock",
];

/// Keeps watching until dropped.
pub struct Watch {
    _debouncer: Debouncer<RecommendedWatcher>,
}

/// Extra patterns typed by the user, separated by commas or new lines:
/// `uploads` (a folder or file name), `*.csv` (an ending), `data/cache` (a path in the project).
pub fn parse_ignore(text: &str) -> Vec<String> {
    text.split([',', '\n'])
        .map(|s| s.trim().trim_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

/// `rel` is the changed path relative to the project folder.
pub fn ignored(rel: &Path, extra: &[String]) -> bool {
    let names: Vec<String> = rel.iter().map(|c| c.to_string_lossy().to_string()).collect();
    let Some(file) = names.last() else { return true };
    if names[..names.len() - 1].iter().any(|n| IGNORED_DIRS.contains(&n.as_str()))
        || IGNORED_DIRS.contains(&file.as_str())
        || IGNORED_SUFFIXES.iter().any(|s| file.ends_with(s))
        || file.starts_with(".#")
    {
        return true;
    }
    let rel_str = names.join("/");
    extra.iter().any(|p| {
        if let Some(ending) = p.strip_prefix('*') {
            file.ends_with(ending)
        } else if p.contains('/') {
            rel_str == *p || rel_str.starts_with(&format!("{p}/"))
        } else {
            names.iter().any(|n| n == p)
        }
    })
}

/// Calls `on_change` with the changed files (relative paths) after edits settle.
pub fn watch(
    dir: &Path,
    extra_ignore: &str,
    on_change: impl Fn(Vec<String>) + Send + 'static,
) -> Result<Watch, String> {
    let root: PathBuf = dir.to_path_buf();
    // The system may report /private/var/... for /var/..., so match against both.
    let real_root = std::fs::canonicalize(dir).unwrap_or_else(|_| root.clone());
    let extra = parse_ignore(extra_ignore);

    let mut debouncer = new_debouncer(SETTLE, move |res: DebounceEventResult| {
        let Ok(DebouncedEventBatch::Events(events)) = res else { return };
        let mut files: Vec<String> = events
            .iter()
            .filter_map(|e| {
                let rel = e.path.strip_prefix(&real_root).or_else(|_| e.path.strip_prefix(&root)).ok()?;
                if rel.as_os_str().is_empty() || ignored(rel, &extra) || e.path.is_dir() {
                    return None;
                }
                Some(rel.to_string_lossy().replace('\\', "/"))
            })
            .collect();
        files.sort();
        files.dedup();
        if !files.is_empty() {
            on_change(files);
        }
    })
    .map_err(|e| format!("Could not watch the folder: {e}"))?;

    debouncer
        .watcher()
        .watch(dir, RecursiveMode::Recursive)
        .map_err(|e| format!("Could not watch the folder: {e}"))?;
    Ok(Watch { _debouncer: debouncer })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::thread;

    #[test]
    fn what_counts_as_a_code_change() {
        let none: Vec<String> = vec![];
        assert!(!ignored(Path::new("main.go"), &none));
        assert!(!ignored(Path::new("src/routes/user.ts"), &none));
        assert!(ignored(Path::new("node_modules/x/index.js"), &none));
        assert!(ignored(Path::new(".git/index"), &none));
        assert!(ignored(Path::new("target/debug/app"), &none));
        assert!(ignored(Path::new("app.log"), &none));
        assert!(ignored(Path::new("data.sqlite3-journal"), &none));
        assert!(ignored(Path::new("src/.main.go.swp"), &none));

        let extra = parse_ignore("uploads, *.csv\ndata/cache");
        assert!(ignored(Path::new("uploads/a.png"), &extra));
        assert!(ignored(Path::new("report.csv"), &extra));
        assert!(ignored(Path::new("data/cache/x.json"), &extra));
        assert!(!ignored(Path::new("data/seed.json"), &extra));
    }

    #[test]
    fn reports_source_changes_but_not_ignored_ones() {
        let dir = std::env::temp_dir().join("rundeck_watch_test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("node_modules")).unwrap();
        let (tx, rx) = mpsc::channel();
        let _w = watch(&dir, "", move |files| {
            let _ = tx.send(files);
        })
        .unwrap();
        thread::sleep(Duration::from_millis(500)); // let the watcher start

        std::fs::write(dir.join("node_modules/dep.js"), "x").unwrap();
        std::fs::write(dir.join("server.log"), "x").unwrap();
        assert!(
            rx.recv_timeout(Duration::from_secs(2)).is_err(),
            "ignored files must not count as a change"
        );

        std::fs::write(dir.join("main.go"), "package main").unwrap();
        let files = rx.recv_timeout(Duration::from_secs(5)).expect("no change reported");
        assert_eq!(files, vec!["main.go".to_string()]);
    }
}
