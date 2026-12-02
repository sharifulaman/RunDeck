//! Git identity (`git config --global`) and SSH key setup for GitHub, GitLab and Bitbucket.

use serde::Serialize;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};

/// Key types we look for, newest first.
const KEY_NAMES: [&str; 3] = ["id_ed25519", "id_ecdsa", "id_rsa"];

#[derive(Serialize)]
pub struct SshKey {
    pub path: String,
    pub public: String,
}

#[derive(Serialize)]
pub struct Setup {
    /// false when `git` could not be started at all
    pub git: bool,
    pub name: String,
    pub email: String,
    pub key: Option<SshKey>,
}

fn command(program: &str) -> Command {
    let mut c = Command::new(program);
    c.stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no flashing console window
    }
    c
}

fn text(out: &[u8]) -> String {
    String::from_utf8_lossy(out).trim().to_string()
}

fn ssh_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .ok_or("Could not find your home folder.")?;
    Ok(PathBuf::from(home).join(".ssh"))
}

fn find_key() -> Option<SshKey> {
    let dir = ssh_dir().ok()?;
    KEY_NAMES.iter().find_map(|n| {
        let path = dir.join(format!("{n}.pub"));
        let public = std::fs::read_to_string(&path).ok()?.trim().to_string();
        Some(SshKey { path: path.to_string_lossy().into_owned(), public })
    })
}

fn git_get(key: &str) -> Result<String, std::io::Error> {
    // exit code 1 just means "not set"
    let out = command("git").args(["config", "--global", "--get", key]).output()?;
    Ok(text(&out.stdout))
}

#[tauri::command(async)]
pub fn git_setup_info() -> Setup {
    let name = git_get("user.name");
    let git = name.is_ok();
    Setup {
        git,
        name: name.unwrap_or_default(),
        email: git_get("user.email").unwrap_or_default(),
        key: find_key(),
    }
}

fn check(out: std::io::Result<Output>, what: &str) -> Result<Output, String> {
    let out = out.map_err(|e| format!("Could not run {what}: {e}"))?;
    if out.status.success() {
        Ok(out)
    } else {
        let msg = text(&out.stderr);
        Err(if msg.is_empty() { format!("{what} failed.") } else { msg })
    }
}

#[tauri::command(async)]
pub fn git_set_identity(name: String, email: String) -> Result<(), String> {
    let (name, email) = (name.trim(), email.trim());
    if name.is_empty() || email.is_empty() {
        return Err("Enter both a name and an email.".into());
    }
    if !email.contains('@') {
        return Err("That email does not look right.".into());
    }
    for (k, v) in [("user.name", name), ("user.email", email)] {
        check(command("git").args(["config", "--global", k, v]).output(), "git")?;
    }
    Ok(())
}

/// Makes `~/.ssh/id_ed25519` (no passphrase). Never replaces an existing key.
#[tauri::command(async)]
pub fn ssh_generate_key(email: String) -> Result<SshKey, String> {
    if let Some(k) = find_key() {
        return Ok(k);
    }
    let dir = ssh_dir()?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    let path = dir.join("id_ed25519");
    let path_s = path.to_string_lossy().into_owned();
    let label = if email.trim().is_empty() { "rundeck" } else { email.trim() };
    check(
        command("ssh-keygen")
            .args(["-q", "-t", "ed25519", "-C", label, "-N", "", "-f", &path_s])
            .output(),
        "ssh-keygen",
    )?;
    find_key().ok_or_else(|| "The key was made but could not be read.".into())
}

/// The Git hosts we know: (id, ssh host, "add a key" page).
const HOSTS: [(&str, &str, &str); 3] = [
    ("github", "github.com", "https://github.com/settings/ssh/new"),
    ("gitlab", "gitlab.com", "https://gitlab.com/-/user_settings/ssh_keys"),
    ("bitbucket", "bitbucket.org", "https://bitbucket.org/account/settings/ssh-keys/"),
];

fn host(id: &str) -> Result<(&'static str, &'static str), String> {
    HOSTS
        .iter()
        .find(|h| h.0 == id)
        .map(|h| (h.1, h.2))
        .ok_or_else(|| format!("Unknown Git host \"{id}\"."))
}

/// The page where you add an SSH key on that host.
pub fn keys_page(id: &str) -> Result<&'static str, String> {
    host(id).map(|h| h.1)
}

/// Words each host uses when the key works. They exit non-zero even then.
fn worked(line: &str) -> bool {
    let l = line.to_lowercase();
    l.contains("successfully authenticated") // GitHub
        || l.starts_with("welcome to gitlab") // GitLab
        || l.contains("authenticated via ssh key") // Bitbucket
        || l.contains("logged in as")
}

#[derive(Serialize)]
pub struct HostTest {
    pub ok: bool,
    pub message: String,
}

/// `ssh -T git@<host>`: checks that the host accepts your key.
#[tauri::command(async)]
pub fn ssh_test_host(host_id: String) -> Result<HostTest, String> {
    let (addr, _) = host(&host_id)?;
    let out = command("ssh")
        .args([
            "-T",
            "-o", "BatchMode=yes",
            "-o", "ConnectTimeout=10",
            "-o", "StrictHostKeyChecking=accept-new",
            &format!("git@{addr}"),
        ])
        .output()
        .map_err(|e| format!("Could not run ssh: {e}"))?;
    let all = format!("{}
{}", text(&out.stdout), text(&out.stderr));
    let lines: Vec<&str> = all
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("Warning: Permanently added"))
        .collect();
    let ok = lines.iter().any(|l| worked(l));
    let message = if ok {
        lines.iter().find(|l| worked(l)).copied()
    } else {
        lines.first().copied()
    }
    .unwrap_or("No answer.")
    .to_string();
    Ok(HostTest { ok, message })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_needs_both_fields() {
        assert!(git_set_identity("".into(), "a@b.c".into()).is_err());
        assert!(git_set_identity("me".into(), "nope".into()).is_err());
    }

    #[test]
    fn hosts_and_success_lines() {
        assert!(keys_page("gitlab").unwrap().starts_with("https://gitlab.com/"));
        assert!(keys_page("evil").is_err());
        assert!(worked("Hi me! You've successfully authenticated, but GitHub does not provide shell access."));
        assert!(worked("Welcome to GitLab, @me!"));
        assert!(worked("authenticated via ssh key."));
        assert!(!worked("git@github.com: Permission denied (publickey)."));
    }
}
