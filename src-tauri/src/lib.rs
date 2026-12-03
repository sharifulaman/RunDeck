mod api;
mod detect;
mod git;
mod routes;
mod runner;
mod store;
mod watcher;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use runner::{Event, Manager};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use store::Project;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager as _, State,
};

/// Auto-restart gives up after this many crashes in a minute, so a broken
/// program does not loop forever.
const MAX_RESTARTS_PER_MINUTE: usize = 5;
const RESTART_DELAY: Duration = Duration::from_secs(2);

struct AppState {
    mgr: Manager,
    store_path: PathBuf,
    projects: Mutex<Vec<Project>>,
    /// recent crash restarts per project, to apply the limit above
    restarts: Mutex<HashMap<String, Vec<Instant>>>,
    /// projects waiting the short delay before they are started again
    pending: Mutex<HashSet<String>>,
    sys: Mutex<Option<sysinfo::System>>,
    /// folder watchers of projects with auto-reload, while they are in use
    watchers: Mutex<HashMap<String, watcher::Watch>>,
    /// projects being stopped and started again after a code change
    reloading: Mutex<HashSet<String>>,
}

#[derive(Clone, Serialize)]
struct ReloadPayload {
    id: String,
    files: Vec<String>,
}

#[derive(Clone, Serialize)]
struct OutputPayload {
    id: String,
    /// raw terminal bytes, base64 encoded so colors and symbols survive
    data: String,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    id: String,
    code: Option<u32>,
    by_user: bool,
    restarting: bool,
}

#[derive(Clone, Serialize)]
struct RestartPayload {
    id: String,
    error: Option<String>,
}

#[derive(Serialize)]
struct Usage {
    cpu: f32,
    mem: u64,
}

fn new_id() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("p{nanos:x}")
}

/// A project's main command runs as `<id>`, its extra commands as `<id>::<n>`.
fn task_run_id(id: &str, task: usize) -> String {
    format!("{id}::{task}")
}

fn clean(mut project: Project) -> Result<Project, String> {
    project.name = project.name.trim().to_string();
    project.dir = project.dir.trim().to_string();
    project.cmd = project.cmd.trim().to_string();
    project.tasks.retain(|t| !t.cmd.trim().is_empty());
    for t in &mut project.tasks {
        t.cmd = t.cmd.trim().to_string();
        t.name = t.name.trim().to_string();
        if t.name.is_empty() {
            t.name = t.cmd.split_whitespace().take(2).collect::<Vec<_>>().join(" ");
        }
    }
    if project.port == Some(0) {
        project.port = None;
    }
    if project.name.is_empty() || project.dir.is_empty() || project.cmd.is_empty() {
        return Err("Name, folder and command are all required.".into());
    }
    Ok(project)
}

#[tauri::command]
fn list_projects(state: State<AppState>) -> Vec<Project> {
    state.projects.lock().unwrap().clone()
}

#[tauri::command]
fn save_project(app: AppHandle, state: State<AppState>, project: Project) -> Result<Project, String> {
    let saved = save_inner(&state, project)?;
    // switched on while running → start watching now; off → stop; settings changed → re-arm
    if saved.watch && (state.mgr.is_running(&saved.id) || state.watchers.lock().unwrap().contains_key(&saved.id)) {
        arm_watch(&app, &state, &saved)?;
    } else if !saved.watch {
        state.watchers.lock().unwrap().remove(&saved.id);
    }
    Ok(saved)
}

fn save_inner(state: &AppState, project: Project) -> Result<Project, String> {
    let mut project = clean(project)?;
    let mut list = state.projects.lock().unwrap();
    if project.id.is_empty() {
        project.id = new_id();
        list.push(project.clone());
    } else if let Some(slot) = list.iter_mut().find(|p| p.id == project.id) {
        *slot = project.clone();
    } else {
        list.push(project.clone());
    }
    store::save(&state.store_path, &list)?;
    Ok(project)
}

#[tauri::command]
fn remove_project(state: State<AppState>, id: String) -> Result<(), String> {
    state.pending.lock().unwrap().remove(&id);
    state.watchers.lock().unwrap().remove(&id);
    let prefix = format!("{id}::");
    for run in state.mgr.running_ids() {
        if run == id || run.starts_with(&prefix) {
            let _ = state.mgr.stop(&run);
        }
    }
    let mut list = state.projects.lock().unwrap();
    list.retain(|p| p.id != id);
    store::save(&state.store_path, &list)
}

/// Starts the project's main command, or one of its extra commands when `task` is given.
#[tauri::command]
fn start_project(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    task: Option<usize>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let project = launch(&state, &id, task, cols, rows)?;
    if task.is_none() {
        if project.watch {
            if let Err(e) = arm_watch(&app, &state, &project) {
                // the program runs fine without it; say why reloading will not happen
                let _ = app.emit("project-note", RestartPayload { id: id.clone(), error: Some(e) });
            }
        } else {
            state.watchers.lock().unwrap().remove(&id);
        }
    }
    Ok(())
}

/// Starts a run with the project's current settings, and returns the project.
fn launch(state: &AppState, id: &str, task: Option<usize>, cols: u16, rows: u16) -> Result<Project, String> {
    let id = id.to_string();
    let project = state
        .projects
        .lock()
        .unwrap()
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| "Project not found.".to_string())?;
    let (run_id, cmd) = match task {
        None => (id.clone(), project.cmd.clone()),
        Some(n) => {
            let t = project.tasks.get(n).ok_or_else(|| "That command no longer exists.".to_string())?;
            (task_run_id(&id, n), t.cmd.clone())
        }
    };
    state.pending.lock().unwrap().remove(&run_id);
    if task.is_none() {
        // a fresh start by the user resets the crash counter
        state.restarts.lock().unwrap().remove(&id);
    }
    let env = detect::project_env(&runner::expand_home(&project.dir), project.dotenv, &project.env);
    state.mgr.start(&run_id, &project.dir, &cmd, &env, cols, rows)?;
    Ok(project)
}

/// Start (or restart) watching the project folder for code changes.
fn arm_watch(app: &AppHandle, state: &AppState, project: &Project) -> Result<(), String> {
    let handle = app.clone();
    let id = project.id.clone();
    let w = watcher::watch(&runner::expand_home(&project.dir), &project.watch_ignore, move |files| {
        reload(&handle, &id, files)
    })?;
    state.watchers.lock().unwrap().insert(project.id.clone(), w);
    Ok(())
}

/// Code changed: stop the project if it is running, then start it with the new code.
/// Also starts it if it had stopped on its own (for example on a compile error).
fn reload(handle: &AppHandle, id: &str, files: Vec<String>) {
    let Some(state) = handle.try_state::<AppState>() else { return };
    if !state.reloading.lock().unwrap().insert(id.to_string()) {
        return; // already reloading; the new start will pick up this change too
    }
    state.pending.lock().unwrap().remove(id); // replaces a waiting crash-restart
    let _ = handle.emit("project-reloading", ReloadPayload { id: id.into(), files });

    if state.mgr.is_running(id) {
        let _ = state.mgr.stop(id);
        let deadline = Instant::now() + Duration::from_secs(20);
        while state.mgr.is_running(id) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let (cols, rows) = state.mgr.size(id).unwrap_or((100, 30));
    // Stop pressed while it was reloading: stay stopped
    if !state.watchers.lock().unwrap().contains_key(id) {
        state.reloading.lock().unwrap().remove(id);
        let _ = handle.emit("project-restarted", RestartPayload { id: id.into(), error: Some("Stopped.".into()) });
        return;
    }
    let error = if state.mgr.is_running(id) {
        Some("It did not stop in time, so it was not restarted.".to_string())
    } else {
        state.restarts.lock().unwrap().remove(id);
        launch(&state, id, None, cols, rows).err()
    };
    state.reloading.lock().unwrap().remove(id);
    let _ = handle.emit("project-restarted", RestartPayload { id: id.into(), error });
}

/// Stops a run; for a project waiting to be restarted, cancels the restart.
#[tauri::command]
fn stop_project(state: State<AppState>, id: String) -> Result<(), String> {
    // a Stop you press also stops watching for code changes
    state.watchers.lock().unwrap().remove(&id);
    if state.pending.lock().unwrap().remove(&id) {
        return Ok(());
    }
    state.mgr.stop(&id)
}

/// Sends one request for the API tester (off the main thread, it can take a while).
#[tauri::command]
async fn send_request(request: api::ApiRequest) -> Result<api::ApiResponse, String> {
    tauri::async_runtime::spawn_blocking(move || api::send(request))
        .await
        .map_err(|e| e.to_string())?
}

/// Looks through a project's source files for the routes it defines (for the API tester).
#[tauri::command]
async fn scan_routes(dir: String) -> Result<Vec<routes::Route>, String> {
    let path = runner::expand_home(&dir);
    tauri::async_runtime::spawn_blocking(move || {
        if !path.is_dir() {
            return Err("That folder does not exist.".to_string());
        }
        Ok(routes::scan(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn write_terminal(state: State<AppState>, id: String, data: String) -> Result<(), String> {
    state.mgr.write(&id, data.as_bytes())
}

#[tauri::command]
fn resize_terminal(state: State<AppState>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    state.mgr.resize(&id, cols, rows)
}

#[tauri::command]
fn running_ids(state: State<AppState>) -> Vec<String> {
    state.mgr.running_ids()
}

#[tauri::command]
fn restarting_ids(state: State<AppState>) -> Vec<String> {
    state.pending.lock().unwrap().iter().cloned().collect()
}

fn port_open(port: u16) -> bool {
    use std::net::{SocketAddr, TcpStream};
    let t = Duration::from_millis(250);
    ["127.0.0.1", "::1"].iter().any(|host| {
        format!("{host}:{port}")
            .parse::<SocketAddr>()
            .or_else(|_| format!("[{host}]:{port}").parse())
            .map(|addr| TcpStream::connect_timeout(&addr, t).is_ok())
            .unwrap_or(false)
    })
}

/// Which of these ports something is listening on right now.
#[tauri::command]
async fn port_status(ports: Vec<u16>) -> Vec<u16> {
    let checks: Vec<_> = ports
        .into_iter()
        .map(|p| std::thread::spawn(move || (p, port_open(p))))
        .collect();
    checks
        .into_iter()
        .filter_map(|h| h.join().ok())
        .filter(|(_, open)| *open)
        .map(|(p, _)| p)
        .collect()
}

/// Opens http://localhost:<port> in the default browser.
#[tauri::command]
fn open_port(port: u16) -> Result<(), String> {
    open_url(&format!("http://localhost:{port}"))
}

/// Opens the "add an SSH key" page of GitHub, GitLab or Bitbucket.
#[tauri::command]
fn open_ssh_keys_page(host_id: String) -> Result<(), String> {
    open_url(git::keys_page(&host_id)?)
}

fn open_url(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(url).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(url).status();
    #[cfg(windows)]
    let r = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x0800_0000)
            .status()
    };
    r.map(|_| ()).map_err(|e| format!("Could not open the browser: {e}"))
}

/// CPU (% of one core) and memory (bytes) of each run, counting the programs it started.
#[tauri::command]
async fn stats(state: State<'_, AppState>) -> Result<HashMap<String, Usage>, String> {
    use sysinfo::{ProcessesToUpdate, System};
    let runs = state.mgr.pids();
    let mut guard = state.sys.lock().unwrap();
    if guard.is_none() {
        *guard = System::new().ok();
    }
    let sys = guard.as_mut().ok_or("Usage readings are not available on this system.")?;
    sys.refresh_processes(ProcessesToUpdate::All, true);

    Ok(tree_usage(sys, &runs))
}

/// Adds up each root process and everything below it.
fn tree_usage(sys: &sysinfo::System, runs: &[(String, u32)]) -> HashMap<String, Usage> {
    use sysinfo::Pid;
    let mut kids: HashMap<Pid, Vec<Pid>> = HashMap::new();
    for (pid, p) in sys.processes() {
        if let Some(parent) = p.parent() {
            kids.entry(parent).or_default().push(*pid);
        }
    }
    let mut out = HashMap::new();
    for (run, root) in runs {
        let (mut cpu, mut mem) = (0.0f32, 0u64);
        let mut seen = HashSet::new();
        let mut stack = vec![Pid::from_u32(*root)];
        while let Some(pid) = stack.pop() {
            if !seen.insert(pid) {
                continue;
            }
            if let Some(p) = sys.process(pid) {
                cpu += p.cpu_usage();
                mem += p.memory();
            }
            if let Some(k) = kids.get(&pid) {
                stack.extend(k);
            }
        }
        out.insert(run.clone(), Usage { cpu, mem });
    }
    out
}

#[tauri::command]
fn detect_project(dir: String) -> Option<detect::Detected> {
    detect::detect(&runner::expand_home(dir.trim()))
}

#[tauri::command]
fn export_projects(state: State<AppState>, path: String) -> Result<(), String> {
    let list = state.projects.lock().unwrap().clone();
    store::save(&PathBuf::from(path), &list)
}

/// Adds the projects from an exported file; ones already in the list are skipped.
/// Returns how many were added.
#[tauri::command]
fn import_projects(state: State<AppState>, path: String) -> Result<usize, String> {
    let incoming = store::read_any(&PathBuf::from(path))?;
    let mut list = state.projects.lock().unwrap();
    let mut added = 0;
    for p in incoming {
        let Ok(mut p) = clean(p) else { continue };
        if list.iter().any(|x| x.name == p.name && x.dir == p.dir && x.cmd == p.cmd) {
            continue;
        }
        p.id = format!("{}{added}", new_id());
        list.push(p);
        added += 1;
    }
    store::save(&state.store_path, &list)?;
    Ok(added)
}

#[tauri::command]
fn save_text(path: String, text: String) -> Result<(), String> {
    std::fs::write(path, text).map_err(|e| format!("Could not save: {e}"))
}

/// A project's main command ended on its own with an error: should it start again?
fn wants_restart(state: &AppState, id: &str, code: Option<u32>) -> bool {
    if code == Some(0) || id.contains("::") {
        return false;
    }
    let on = state
        .projects
        .lock()
        .unwrap()
        .iter()
        .any(|p| p.id == id && p.auto_restart);
    if !on {
        return false;
    }
    let mut restarts = state.restarts.lock().unwrap();
    let recent = restarts.entry(id.to_string()).or_default();
    recent.retain(|t| t.elapsed() < Duration::from_secs(60));
    if recent.len() >= MAX_RESTARTS_PER_MINUTE {
        return false;
    }
    recent.push(Instant::now());
    state.pending.lock().unwrap().insert(id.to_string());
    true
}

fn on_exit(handle: &AppHandle, id: String, code: Option<u32>, by_user: bool) {
    let restarting = !by_user
        && handle
            .try_state::<AppState>()
            .map(|s| wants_restart(&s, &id, code))
            .unwrap_or(false);
    let _ = handle.emit(
        "project-exit",
        ExitPayload { id: id.clone(), code, by_user, restarting },
    );
    if !restarting {
        return;
    }
    let handle = handle.clone();
    std::thread::spawn(move || {
        std::thread::sleep(RESTART_DELAY);
        let Some(state) = handle.try_state::<AppState>() else { return };
        // Stop pressed during the wait cancels it
        if !state.pending.lock().unwrap().remove(&id) || state.mgr.is_running(&id) {
            return;
        }
        let error = state.mgr.restart(&id).err();
        let _ = handle.emit("project-restarted", RestartPayload { id, error });
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let emit: Arc<dyn Fn(Event) + Send + Sync> = Arc::new(move |ev| match ev {
                Event::Output { id, data } => {
                    let _ = handle.emit(
                        "pty-output",
                        OutputPayload {
                            id,
                            data: B64.encode(data),
                        },
                    );
                }
                Event::Exit { id, code, by_user } => on_exit(&handle, id, code, by_user),
            });

            let store_path = app.path().app_config_dir()?.join("projects.json");
            let projects = store::load(&store_path);
            app.manage(AppState {
                mgr: Manager::new(emit),
                store_path,
                projects: Mutex::new(projects),
                restarts: Mutex::new(HashMap::new()),
                pending: Mutex::new(HashSet::new()),
                sys: Mutex::new(None),
                watchers: Mutex::new(HashMap::new()),
                reloading: Mutex::new(HashSet::new()),
            });

            // ── System tray ──────────────────────────────────────────────
            let show_i = MenuItem::with_id(app, "show", "Open RunDeck", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &sep, &quit_i])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("RunDeck — click to show/hide")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => {
                        if let Some(s) = app.try_state::<AppState>() {
                            s.mgr.stop_all();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    // Left-click tray icon → toggle window visibility
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) {
                                let _ = w.hide();
                            } else {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            save_project,
            remove_project,
            start_project,
            stop_project,
            write_terminal,
            resize_terminal,
            running_ids,
            restarting_ids,
            port_status,
            open_port,
            stats,
            detect_project,
            export_projects,
            import_projects,
            save_text,
            send_request,
            scan_routes,
            open_ssh_keys_page,
            git::git_setup_info,
            git::git_set_identity,
            git::ssh_generate_key,
            git::ssh_test_host
        ])
        .build(tauri::generate_context!())
        .expect("error while building RunDeck")
        .run(|app, event| match event {
            // X button → hide to tray instead of closing
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "main" => {
                api.prevent_close();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            // Real quit (from tray menu) → stop all processes
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.mgr.stop_all();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(projects: Vec<Project>) -> AppState {
        AppState {
            mgr: Manager::new(Arc::new(|_| {})),
            store_path: std::env::temp_dir().join("rundeck_lib_test/projects.json"),
            projects: Mutex::new(projects),
            restarts: Mutex::new(HashMap::new()),
            pending: Mutex::new(HashSet::new()),
            sys: Mutex::new(None),
            watchers: Mutex::new(HashMap::new()),
            reloading: Mutex::new(HashSet::new()),
        }
    }

    fn project(id: &str, auto_restart: bool) -> Project {
        Project { id: id.into(), name: id.into(), dir: "/tmp".into(), cmd: "x".into(), auto_restart, ..Default::default() }
    }

    #[test]
    fn restart_rules() {
        let s = state(vec![project("a", true), project("b", false)]);
        assert!(!wants_restart(&s, "a", Some(0)), "a clean exit is not a crash");
        assert!(!wants_restart(&s, "b", Some(1)), "auto-restart is off");
        assert!(!wants_restart(&s, "a::0", Some(1)), "extra commands never restart");
        for _ in 0..MAX_RESTARTS_PER_MINUTE {
            assert!(wants_restart(&s, "a", Some(1)));
        }
        assert!(!wants_restart(&s, "a", Some(1)), "gives up after the limit");
        assert!(s.pending.lock().unwrap().contains("a"));
    }

    #[test]
    fn port_check_sees_a_listener() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        assert!(port_open(port));
        drop(l);
        assert!(!port_open(port));
    }

    #[test]
    fn usage_counts_child_processes() {
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", "sleep 5 & sleep 5; wait"])
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_millis(300));
        let mut sys = sysinfo::System::new().unwrap();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
        let runs = vec![("r".to_string(), child.id())];
        let whole = tree_usage(&sys, &runs)["r"].mem;
        let own = sys.process(sysinfo::Pid::from_u32(child.id())).unwrap().memory();
        let _ = child.kill();
        assert!(own > 0 && whole > own, "tree {whole} should exceed shell alone {own}");
    }

    #[test]
    fn clean_trims_and_names_tasks() {
        let mut p = project("x", false);
        p.name = "  api ".into();
        p.port = Some(0);
        p.tasks = vec![
            store::Task { name: "".into(), cmd: " go test ./... ".into() },
            store::Task { name: "Empty".into(), cmd: "  ".into() },
        ];
        let p = clean(p).unwrap();
        assert_eq!(p.name, "api");
        assert_eq!(p.port, None);
        assert_eq!(p.tasks.len(), 1);
        assert_eq!(p.tasks[0].name, "go test");
    }
}
