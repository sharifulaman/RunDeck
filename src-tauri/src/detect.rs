//! Guesses the language, start command, port and handy extra commands from the
//! files in a project folder, and reads `KEY=VALUE` environment text.

use crate::store::Task;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Serialize, Debug, PartialEq)]
pub struct Detected {
    pub lang: String,
    pub cmd: String,
    pub port: Option<u16>,
    pub tasks: Vec<Task>,
}

fn task(name: &str, cmd: &str) -> Task {
    Task { name: name.into(), cmd: cmd.into() }
}

pub fn detect(dir: &Path) -> Option<Detected> {
    let has = |f: &str| dir.join(f).exists();
    let read = |f: &str| fs::read_to_string(dir.join(f)).unwrap_or_default();

    let (lang, cmd, tasks): (&str, String, Vec<Task>) =
        if ["compose.yml", "compose.yaml", "docker-compose.yml", "docker-compose.yaml"].iter().any(|f| has(f)) {
            ("Docker", "docker compose up".into(), vec![
                task("Build", "docker compose build"),
                task("Down", "docker compose down"),
            ])
        } else if has("package.json") {
            let pm = if has("pnpm-lock.yaml") {
                "pnpm"
            } else if has("yarn.lock") {
                "yarn"
            } else if has("bun.lockb") || has("bun.lock") {
                "bun"
            } else {
                "npm"
            };
            let pkg: serde_json::Value = serde_json::from_str(&read("package.json")).unwrap_or_default();
            let scripts = pkg.get("scripts").and_then(|s| s.as_object());
            let has_script = |n: &str| scripts.map(|s| s.contains_key(n)).unwrap_or(false);
            let run = |n: &str| if pm == "npm" && n != "start" && n != "test" { format!("npm run {n}") } else { format!("{pm} {n}") };
            let cmd = if has_script("dev") {
                run("dev")
            } else if has_script("start") {
                run("start")
            } else {
                "node index.js".into()
            };
            let tasks = ["test", "build", "lint"]
                .iter()
                .filter(|n| has_script(n))
                .map(|n| Task { name: capitalize(n), cmd: run(n) })
                .collect();
            ("Node.js", cmd, tasks)
        } else if has("go.mod") {
            let cmd = if has("main.go") { "go run main.go" } else { "go run ." };
            ("Go", cmd.into(), vec![task("Test", "go test ./..."), task("Build", "go build ./...")])
        } else if has("Cargo.toml") {
            ("Rust", "cargo run".into(), vec![task("Test", "cargo test"), task("Build", "cargo build --release")])
        } else if has("manage.py") {
            ("Python", "python manage.py runserver".into(), vec![
                task("Migrate", "python manage.py migrate"),
                task("Test", "python manage.py test"),
            ])
        } else if has("requirements.txt") || has("pyproject.toml") || has("main.py") || has("app.py") {
            let file = if has("main.py") { "main.py" } else if has("app.py") { "app.py" } else { "main.py" };
            ("Python", format!("python {file}"), vec![task("Test", "python -m pytest")])
        } else if has("pom.xml") {
            let mvn = if has("mvnw") { "./mvnw" } else { "mvn" };
            ("Java", format!("{mvn} spring-boot:run"), vec![task("Test", &format!("{mvn} test")), task("Build", &format!("{mvn} package"))])
        } else if has("build.gradle") || has("build.gradle.kts") {
            let gr = if has("gradlew") { "./gradlew" } else { "gradle" };
            ("Java", format!("{gr} bootRun"), vec![task("Test", &format!("{gr} test")), task("Build", &format!("{gr} build"))])
        } else if has("artisan") {
            ("PHP", "php artisan serve".into(), vec![task("Migrate", "php artisan migrate"), task("Test", "php artisan test")])
        } else if has("composer.json") || has("index.php") {
            let root = if has("public/index.php") { " -t public" } else { "" };
            ("PHP", format!("php -S localhost:8000{root}"), vec![])
        } else {
            return None;
        };

    let env = parse_env(&read(".env"));
    let port = env
        .iter()
        .find(|(k, _)| k == "PORT" || k == "APP_PORT" || k == "SERVER_PORT")
        .and_then(|(_, v)| v.parse().ok())
        .or(match lang {
            "PHP" => Some(8000),
            "Python" if cmd.contains("runserver") => Some(8000),
            "Java" => Some(8080),
            _ => None,
        });

    Some(Detected { lang: lang.into(), cmd, port, tasks })
}

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// `KEY=VALUE` per line; blank lines, `# comments` and an optional `export ` are allowed,
/// and values may be wrapped in quotes.
pub fn parse_env(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let line = line.strip_prefix("export ").unwrap_or(line);
            let (k, v) = line.split_once('=')?;
            let k = k.trim();
            if k.is_empty() || k.contains(char::is_whitespace) {
                return None;
            }
            let v = v.trim();
            let v = if v.len() >= 2 && ((v.starts_with('"') && v.ends_with('"')) || (v.starts_with('\'') && v.ends_with('\''))) {
                &v[1..v.len() - 1]
            } else {
                // drop a trailing ` # comment` on unquoted values
                v.split(" #").next().unwrap_or(v).trim_end()
            };
            Some((k.to_string(), v.to_string()))
        })
        .collect()
}

/// The `.env` file (if asked for) and then the project's own lines, which win.
pub fn project_env(dir: &Path, use_dotenv: bool, own: &str) -> Vec<(String, String)> {
    let mut out = if use_dotenv {
        parse_env(&fs::read_to_string(dir.join(".env")).unwrap_or_default())
    } else {
        vec![]
    };
    for (k, v) in parse_env(own) {
        out.retain(|(ok, _)| *ok != k);
        out.push((k, v));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str, files: &[(&str, &str)]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join("rundeck_detect").join(name);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for (f, body) in files {
            fs::write(dir.join(f), body).unwrap();
        }
        dir
    }

    #[test]
    fn node_with_scripts_and_port() {
        let d = folder("node", &[
            ("package.json", r#"{"scripts":{"dev":"vite","test":"vitest","build":"vite build"}}"#),
            (".env", "PORT=3000\n"),
        ]);
        let got = detect(&d).unwrap();
        assert_eq!(got.lang, "Node.js");
        assert_eq!(got.cmd, "npm run dev");
        assert_eq!(got.port, Some(3000));
        let names: Vec<_> = got.tasks.iter().map(|t| t.cmd.as_str()).collect();
        assert_eq!(names, ["npm test", "npm run build"]);
    }

    #[test]
    fn compose_wins_over_language() {
        let d = folder("docker", &[("compose.yml", "services: {}"), ("go.mod", "module x")]);
        assert_eq!(detect(&d).unwrap().lang, "Docker");
    }

    #[test]
    fn go_and_unknown() {
        let d = folder("go", &[("go.mod", "module x")]);
        assert_eq!(detect(&d).unwrap().cmd, "go run .");
        assert_eq!(detect(&folder("empty", &[])), None);
    }

    #[test]
    fn env_text() {
        let env = parse_env("# db\nexport A=1\nB = \"two words\"\nC=x # note\n\nbad line\nD='q'");
        assert_eq!(env, vec![
            ("A".into(), "1".into()),
            ("B".into(), "two words".into()),
            ("C".into(), "x".into()),
            ("D".into(), "q".into()),
        ]);
    }

    #[test]
    fn own_env_overrides_dotenv() {
        let d = folder("envmix", &[(".env", "A=file\nB=file\n")]);
        let env = project_env(&d, true, "B=mine");
        assert_eq!(env, vec![("A".into(), "file".into()), ("B".into(), "mine".into())]);
        assert_eq!(project_env(&d, false, "B=mine"), vec![("B".into(), "mine".into())]);
    }
}
