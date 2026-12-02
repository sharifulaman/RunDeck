//! Starts, stops and talks to project processes through a real pseudo-terminal.
//! This module has no Tauri dependency: it reports what happens through a callback.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone)]
pub enum Event {
    Output { id: String, data: Vec<u8> },
    /// `by_user` is true when Stop was pressed, false when it ended on its own.
    Exit { id: String, code: Option<u32>, by_user: bool },
}

/// How a run was started, kept so it can be started again the same way.
#[derive(Clone)]
struct Spec {
    dir: String,
    cmd: String,
    env: Vec<(String, String)>,
    cols: u16,
    rows: u16,
}

type Emit = Arc<dyn Fn(Event) + Send + Sync>;

struct Proc {
    pid: Option<u32>,
    /// For `docker compose up`: the folder and the command that stops its containers.
    cleanup: Option<(PathBuf, String)>,
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
}

pub struct Manager {
    procs: Arc<Mutex<HashMap<String, Arc<Proc>>>>,
    specs: Mutex<HashMap<String, Spec>>,
    stopping: Arc<Mutex<HashSet<String>>>,
    emit: Emit,
}

impl Manager {
    pub fn new(emit: Emit) -> Self {
        Manager {
            procs: Arc::new(Mutex::new(HashMap::new())),
            specs: Mutex::new(HashMap::new()),
            stopping: Arc::new(Mutex::new(HashSet::new())),
            emit,
        }
    }

    pub fn is_running(&self, id: &str) -> bool {
        self.procs.lock().unwrap().contains_key(id)
    }

    pub fn running_ids(&self) -> Vec<String> {
        self.procs.lock().unwrap().keys().cloned().collect()
    }

    /// (run id, process id) of everything running, for CPU / memory readings.
    pub fn pids(&self) -> Vec<(String, u32)> {
        self.procs
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(id, p)| p.pid.map(|pid| (id.clone(), pid)))
            .collect()
    }

    /// The terminal size a run last had.
    pub fn size(&self, id: &str) -> Option<(u16, u16)> {
        self.specs.lock().unwrap().get(id).map(|s| (s.cols, s.rows))
    }

    /// Start a run again exactly as it was last started (used by auto-restart).
    pub fn restart(&self, id: &str) -> Result<(), String> {
        let spec = self
            .specs
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| "Nothing to restart.".to_string())?;
        self.start(id, &spec.dir, &spec.cmd, &spec.env, spec.cols, spec.rows)
    }

    /// Run `cmd` inside `dir`, like typing it in a terminal opened in that folder.
    pub fn start(
        &self,
        id: &str,
        dir: &str,
        cmd: &str,
        env: &[(String, String)],
        cols: u16,
        rows: u16,
    ) -> Result<(), String> {
        if self.is_running(id) {
            return Err("This project is already running.".into());
        }
        if cmd.trim().is_empty() {
            return Err("The command is empty.".into());
        }
        let cwd = expand_home(dir);
        if !cwd.is_dir() {
            return Err(format!("Folder not found: {}", cwd.display()));
        }

        let pair = native_pty_system()
            .openpty(PtySize {
                rows: rows.max(2),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;

        let mut builder = shell_command(cmd);
        builder.cwd(&cwd);
        builder.env("TERM", "xterm-256color");
        for (k, v) in env {
            builder.env(k, v);
        }

        let slave = pair.slave;
        let master = pair.master;
        let mut child = slave
            .spawn_command(builder)
            .map_err(|e| format!("Could not start: {e}"))?;
        drop(slave);

        let pid = child.process_id();
        let mut reader = master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = master.take_writer().map_err(|e| e.to_string())?;

        let proc = Arc::new(Proc {
            pid,
            cleanup: compose_stop_command(cmd).map(|c| (cwd.clone(), c)),
            master: Mutex::new(master),
            writer: Mutex::new(writer),
        });
        self.procs.lock().unwrap().insert(id.to_string(), proc.clone());
        self.stopping.lock().unwrap().remove(id);
        self.specs.lock().unwrap().insert(
            id.to_string(),
            Spec { dir: dir.into(), cmd: cmd.into(), env: env.to_vec(), cols, rows },
        );

        // Output: forward every chunk as soon as it arrives.
        {
            let emit = self.emit.clone();
            let id = id.to_string();
            thread::spawn(move || {
                let mut buf = [0u8; 4096];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => emit(Event::Output {
                            id: id.clone(),
                            data: buf[..n].to_vec(),
                        }),
                    }
                }
            });
        }

        // Exit: wait for the process, then forget it and tell the UI.
        {
            let emit = self.emit.clone();
            let procs = self.procs.clone();
            let stopping = self.stopping.clone();
            let id = id.to_string();
            thread::spawn(move || {
                let code = child.wait().ok().map(|s| s.exit_code());
                let by_user = stopping.lock().unwrap().remove(&id);
                {
                    let mut map = procs.lock().unwrap();
                    if let Some(cur) = map.get(&id) {
                        if Arc::ptr_eq(cur, &proc) {
                            map.remove(&id);
                        }
                    }
                }
                emit(Event::Exit { id, code, by_user });
            });
        }
        Ok(())
    }

    /// Stop the project and everything it started (not just the first process).
    pub fn stop(&self, id: &str) -> Result<(), String> {
        self.stop_inner(id).map(|_| ())
    }

    fn stop_inner(&self, id: &str) -> Result<thread::JoinHandle<()>, String> {
        let proc = self
            .procs
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| "This project is not running.".to_string())?;
        let pid = proc.pid.ok_or_else(|| "No process id available.".to_string())?;
        self.stopping.lock().unwrap().insert(id.to_string());
        terminate(pid, false);

        // If it ignores the polite request, force it after 3 seconds.
        // Docker Compose: killing the CLI leaves the containers running, so stop
        // them properly first and only then force whatever is left.
        let procs = self.procs.clone();
        let id = id.to_string();
        Ok(thread::spawn(move || {
            if let Some((dir, cmd)) = &proc.cleanup {
                run_quietly(dir, cmd);
            }
            for _ in 0..30 {
                thread::sleep(Duration::from_millis(100));
                let still = procs
                    .lock()
                    .unwrap()
                    .get(&id)
                    .map(|c| Arc::ptr_eq(c, &proc))
                    .unwrap_or(false);
                if !still {
                    return;
                }
            }
            terminate(pid, true);
        }))
    }

    /// Keystrokes from the terminal view.
    pub fn write(&self, id: &str, data: &[u8]) -> Result<(), String> {
        let proc = match self.procs.lock().unwrap().get(id).cloned() {
            Some(p) => p,
            None => return Ok(()),
        };
        let mut w = proc.writer.lock().unwrap();
        w.write_all(data).map_err(|e| e.to_string())?;
        w.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), String> {
        if let Some(spec) = self.specs.lock().unwrap().get_mut(id) {
            spec.cols = cols;
            spec.rows = rows;
        }
        let proc = match self.procs.lock().unwrap().get(id).cloned() {
            Some(p) => p,
            None => return Ok(()),
        };
        let master = proc.master.lock().unwrap();
        master
            .resize(PtySize {
                rows: rows.max(2),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }

    /// Called when the app closes, so no project is left running by accident.
    /// Waits until everything has stopped, so Docker containers are not left behind.
    pub fn stop_all(&self) {
        let waits: Vec<_> = self
            .running_ids()
            .iter()
            .filter_map(|id| self.stop_inner(id).ok())
            .collect();
        for w in waits {
            let _ = w.join();
        }
    }
}

pub fn expand_home(dir: &str) -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_default();
    if dir == "~" {
        PathBuf::from(home)
    } else if let Some(rest) = dir.strip_prefix("~/").or_else(|| dir.strip_prefix("~\\")) {
        PathBuf::from(home).join(rest)
    } else {
        PathBuf::from(dir)
    }
}

/// `docker compose -f dev.yml up --build` → `docker compose -f dev.yml stop`.
/// Only for a single plain compose command (no `&&`, `;`, pipes).
fn compose_stop_command(cmd: &str) -> Option<String> {
    if cmd.contains(['&', ';', '|', '\n']) {
        return None;
    }
    let words: Vec<&str> = cmd.split_whitespace().collect();
    let base = match words.as_slice() {
        ["docker", "compose", ..] => 2,
        ["docker-compose", ..] => 1,
        _ => return None,
    };
    let up = words.iter().skip(base).position(|w| *w == "up")? + base;
    let mut stop: Vec<&str> = words[..up].to_vec();
    stop.push("stop");
    Some(stop.join(" "))
}

/// Run a short helper command in `dir` and wait for it, without a terminal.
fn run_quietly(dir: &PathBuf, cmd: &str) {
    #[cfg(unix)]
    let mut c = {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        let mut c = std::process::Command::new(shell);
        c.args(["-l", "-c", cmd]).env("PATH", path_with_tools());
        c
    };
    #[cfg(windows)]
    let mut c = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("cmd.exe");
        c.args(["/C", cmd]).creation_flags(0x0800_0000);
        c
    };
    let _ = c
        .current_dir(dir)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
}

#[cfg(unix)]
fn shell_command(cmd: &str) -> CommandBuilder {
    // A login shell, so tools installed by nvm, pyenv, Homebrew, etc. are found
    // even when the app was opened from the Dock or a launcher.
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut b = CommandBuilder::new(shell);
    b.args(["-l", "-c", cmd]);
    b.env("PATH", path_with_tools());
    b
}

/// PATH plus the folders Docker Desktop, Homebrew and MacPorts install into, so
/// `docker` is found even when the user's shell setup does not add them.
#[cfg(unix)]
fn path_with_tools() -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let mut parts: Vec<String> = std::env::var("PATH")
        .unwrap_or_else(|_| "/usr/bin:/bin:/usr/sbin:/sbin".into())
        .split(':')
        .map(String::from)
        .collect();
    for extra in [
        format!("{home}/.docker/bin"),
        "/usr/local/bin".into(),
        "/opt/homebrew/bin".into(),
        "/opt/local/bin".into(),
        "/Applications/Docker.app/Contents/Resources/bin".into(),
    ] {
        if !parts.contains(&extra) {
            parts.push(extra);
        }
    }
    parts.join(":")
}

#[cfg(windows)]
fn shell_command(cmd: &str) -> CommandBuilder {
    let mut b = CommandBuilder::new("cmd.exe");
    b.args(["/C", cmd]);
    b
}

#[cfg(unix)]
fn terminate(pid: u32, force: bool) {
    let sig = if force { libc::SIGKILL } else { libc::SIGTERM };
    unsafe {
        // The pty makes the process a session leader, so its pid is its group id:
        // this reaches `go run` and the program it started.
        if libc::killpg(pid as i32, sig) != 0 {
            libc::kill(pid as i32, sig);
        }
    }
}

#[cfg(windows)]
fn terminate(pid: u32, _force: bool) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(0x0800_0000) // no flashing console window
        .status();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Instant;

    fn manager() -> (Manager, mpsc::Receiver<Event>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let emit: Emit = Arc::new(move |ev| {
            let _ = tx.lock().unwrap().send(ev);
        });
        (Manager::new(emit), rx)
    }

    fn collect_until_exit(rx: &mpsc::Receiver<Event>, secs: u64) -> (String, Option<u32>) {
        let deadline = Instant::now() + Duration::from_secs(secs);
        let mut out = Vec::new();
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Event::Output { data, .. }) => out.extend(data),
                Ok(Event::Exit { code, .. }) => {
                    // let the reader thread flush trailing output
                    thread::sleep(Duration::from_millis(200));
                    while let Ok(Event::Output { data, .. }) = rx.try_recv() {
                        out.extend(data);
                    }
                    return (String::from_utf8_lossy(&out).to_string(), code);
                }
                Err(_) => {}
            }
        }
        panic!("process did not exit in time; output so far: {}", String::from_utf8_lossy(&out));
    }

    #[test]
    fn runs_in_the_project_folder() {
        let dir = std::env::temp_dir().join("rundeck_test_dir");
        std::fs::create_dir_all(&dir).unwrap();
        let (m, rx) = manager();
        m.start("a", dir.to_str().unwrap(), "pwd; echo hello-from-test", &[], 80, 24).unwrap();
        let (out, code) = collect_until_exit(&rx, 10);
        assert!(out.contains("hello-from-test"), "output was: {out}");
        assert!(out.contains("rundeck_test_dir"), "output was: {out}");
        assert_eq!(code, Some(0));
        assert!(!m.is_running("a"));
    }

    #[test]
    fn stop_kills_the_whole_group() {
        let dir = std::env::temp_dir();
        let (m, rx) = manager();
        // a shell that starts a child; both must die
        m.start("b", dir.to_str().unwrap(), "sleep 60 & sleep 60", &[], 80, 24).unwrap();
        thread::sleep(Duration::from_millis(500));
        assert!(m.is_running("b"));
        m.stop("b").unwrap();
        let (_out, _code) = collect_until_exit(&rx, 10);
        assert!(!m.is_running("b"));
    }

    #[test]
    fn env_reaches_the_command_and_stop_is_marked_as_user() {
        let dir = std::env::temp_dir();
        let (m, rx) = manager();
        let env = vec![("RUNDECK_TEST_VAR".to_string(), "hello env".to_string())];
        m.start("e", dir.to_str().unwrap(), "echo \"$RUNDECK_TEST_VAR\"; exit 3", &env, 80, 24).unwrap();
        let mut out = String::new();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            assert!(Instant::now() < deadline);
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Event::Output { data, .. }) => out.push_str(&String::from_utf8_lossy(&data)),
                Ok(Event::Exit { code, by_user, .. }) => {
                    assert_eq!(code, Some(3));
                    assert!(!by_user, "it ended on its own");
                    break;
                }
                Err(_) => {}
            }
        }
        thread::sleep(Duration::from_millis(200));
        while let Ok(Event::Output { data, .. }) = rx.try_recv() {
            out.push_str(&String::from_utf8_lossy(&data));
        }
        assert!(out.contains("hello env"), "{out}");

        // restart runs the same command again
        m.restart("e").unwrap();
        let (out2, _) = collect_until_exit(&rx, 10);
        assert!(out2.contains("hello env"), "{out2}");

        m.start("f", dir.to_str().unwrap(), "sleep 30", &[], 80, 24).unwrap();
        thread::sleep(Duration::from_millis(300));
        m.stop("f").unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            assert!(Instant::now() < deadline);
            if let Ok(Event::Exit { by_user, .. }) = rx.recv_timeout(Duration::from_millis(200)) {
                assert!(by_user);
                break;
            }
        }
    }

    #[test]
    fn compose_stop_is_derived_from_up() {
        assert_eq!(compose_stop_command("docker compose up").as_deref(), Some("docker compose stop"));
        assert_eq!(
            compose_stop_command("docker compose -f dev.yml up --build").as_deref(),
            Some("docker compose -f dev.yml stop")
        );
        assert_eq!(compose_stop_command("docker-compose up -d").as_deref(), Some("docker-compose stop"));
        assert_eq!(compose_stop_command("docker compose build"), None);
        assert_eq!(compose_stop_command("go run main.go"), None);
        assert_eq!(compose_stop_command("docker compose up && echo hi"), None);
    }

    #[test]
    fn docker_folder_is_on_path() {
        let home = std::env::var("HOME").unwrap();
        assert!(path_with_tools().split(':').any(|p| p == format!("{home}/.docker/bin")));
    }

    /// Needs Docker running: `cargo test -- --ignored`
    #[test]
    #[ignore]
    fn stop_stops_compose_containers() {
        let dir = std::env::temp_dir().join("rundeck_compose_test");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("compose.yml"),
            "name: rundeck_compose_test\nservices:\n  app:\n    image: alpine\n    command: sleep 300\n",
        )
        .unwrap();
        let running = || {
            let out = std::process::Command::new("/bin/sh")
                .args(["-c", "docker ps -q --filter name=rundeck_compose_test"])
                .env("PATH", path_with_tools())
                .output()
                .unwrap();
            !String::from_utf8_lossy(&out.stdout).trim().is_empty()
        };
        let (m, rx) = manager();
        m.start("d", dir.to_str().unwrap(), "docker compose up", &[], 80, 24).unwrap();
        let deadline = Instant::now() + Duration::from_secs(120);
        while !running() {
            assert!(Instant::now() < deadline, "container never started");
            thread::sleep(Duration::from_millis(500));
        }
        m.stop_all();
        let _ = collect_until_exit(&rx, 30);
        assert!(!running(), "container still running after Stop");
        run_quietly(&dir, "docker compose down");
    }

    #[test]
    fn missing_folder_is_a_clear_error() {
        let (m, _rx) = manager();
        let err = m.start("c", "/definitely/not/here", "echo hi", &[], 80, 24).unwrap_err();
        assert!(err.contains("Folder not found"), "{err}");
    }
}
