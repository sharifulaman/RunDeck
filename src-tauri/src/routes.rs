//! Finds the HTTP routes a project defines by reading its source files, so the API
//! tester can suggest calls. No AI: plain pattern matching for the common frameworks
//! (Go, Node, Python, Java/Spring, PHP/Laravel, Rust). It is a best guess: routes that are
//! built in loops, or mounted under a prefix in another file, may be missing or lack that prefix.

use regex::Regex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;

const MAX_FILES: usize = 4000;
const MAX_BYTES: u64 = 400 * 1024;
const MAX_ROUTES: usize = 500;
const MAX_DEPTH: usize = 12;
const SKIP_DIRS: [&str; 21] = [
    "node_modules", "target", "vendor", "dist", "build", "out", "venv", "env", "__pycache__", "site-packages",
    "bin", "obj", "storage", "cache", "coverage", "test", "tests", "__tests__", "e2e", "cypress", "testdata",
];
const METHOD_ORDER: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
/// Variables that are HTTP clients, not routers: `axios.get("/users")` is a call, not a route.
const CLIENTS: [&str; 12] = ["axios", "http", "https", "request", "req", "res", "got", "superagent", "client", "fetch", "ky", "agent"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Route {
    pub method: String,
    pub path: String,
    pub file: String,
    pub line: usize,
    /// example JSON body, when the handler's fields could be found
    pub body: Option<String>,
    /// name of the handler function (Go), used to look up its body
    #[serde(skip)]
    pub handler: Option<String>,
}

struct Re {
    go_group: Regex,
    go_route: Regex,
    go_handle: Regex,
    node_route: Regex,
    nest_ctrl: Regex,
    nest_method: Regex,
    py_deco: Regex,
    py_methods: Regex,
    py_prefix: Regex,
    py_django: Regex,
    java_class: Regex,
    java_req: Regex,
    java_map: Regex,
    java_str: Regex,
    java_verb: Regex,
    php_route: Regex,
    php_res: Regex,
    rs_actix: Regex,
    rs_axum: Regex,
    rs_verb: Regex,
    go_handler: Regex,
    go_func: Regex,
    go_bind: Regex,
    go_type: Regex,
    go_field: Regex,
    node_body: Regex,
}

impl Re {
    fn new() -> Re {
        let r = |p: &str| Regex::new(p).expect("route pattern");
        Re {
            go_group: r(r#"(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)""#),
            go_route: r(r#"(\w+)\.(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|Get|Post|Put|Patch|Delete|Head|Options)\(\s*"([^"]*)""#),
            go_handle: r(r#"(\w+)\.(?:HandleFunc|Handle)\(\s*"(?:(GET|POST|PUT|PATCH|DELETE)\s+)?([^"]*)""#),
            node_route: r(r##"(\w+)\.(get|post|put|patch|delete|head|options|all)\(\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)"##),
            nest_ctrl: r(r##"@Controller\(\s*(?:['"`]([^'"`]*)['"`])?"##),
            nest_method: r(r##"@(Get|Post|Put|Patch|Delete|Options|Head|All)\(\s*(?:['"`]([^'"`]*)['"`])?"##),
            py_deco: r(r#"^\s*@(\w+)\.(route|get|post|put|patch|delete)\(\s*r?['"]([^'"]*)['"](.*)$"#),
            py_methods: r(r#"(?i)methods\s*=\s*[\[\(]([^\]\)]*)[\]\)]"#),
            py_prefix: r(r#"(?:APIRouter|Blueprint)\(.*?(?:prefix|url_prefix)\s*=\s*['"]([^'"]*)['"]"#),
            py_django: r(r#"^\s*(?:re_)?path\(\s*r?['"]([^'"]*)['"]"#),
            java_class: r(r"\b(?:class|interface)\s+\w+"),
            java_req: r(r"@RequestMapping\(([^)]*)\)"),
            java_map: r(r"@(Get|Post|Put|Patch|Delete)Mapping(?:\(([^)]*)\))?"),
            java_str: r(r#""([^"]*)""#),
            java_verb: r(r"RequestMethod\.(\w+)"),
            php_route: r(r#"Route::(get|post|put|patch|delete|options|any)\(\s*['"]([^'"]*)['"]"#),
            php_res: r(r#"Route::(?:apiResource|resource)\(\s*['"]([^'"]+)['"]"#),
            rs_actix: r(r#"#\[(get|post|put|patch|delete)\(\s*"([^"]+)""#),
            rs_axum: r(r#"\.route\(\s*"([^"]+)"\s*,(.*)$"#),
            rs_verb: r(r"\b(get|post|put|patch|delete)\("),
            go_handler: r(r"([A-Za-z_][\w.]*)\s*\)\s*(?://.*)?$"),
            go_func: r(r"^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\("),
            go_bind: r(r"(?:ShouldBindJSON|BindJSON|ShouldBind|Bind|BodyParser|Decode|ReadJSON)\(\s*&?(\w+)"),
            go_type: r(r"^type\s+(\w+)\s+struct\s*\{"),
            go_field: r(r#"^\s*(\w+)\s+([\w.*\[\]]+)\s*(?:`([^`]*)`)?"#),
            node_body: r(r"\{([^}]*)\}\s*=\s*req\.body"),
        }
    }
}

/// "/api" + "users/" → "/api/users"
fn join(prefix: &str, path: &str) -> String {
    let mut out = String::from("/");
    for part in [prefix, path] {
        for seg in part.split('/').filter(|s| !s.is_empty()) {
            if out.len() > 1 {
                out.push('/');
            }
            out.push_str(seg);
        }
    }
    out
}

fn verb(m: &str) -> String {
    match m.to_uppercase().as_str() {
        "ALL" | "ANY" | "HANDLE" | "ROUTE" => "GET".to_string(),
        other => other.to_string(),
    }
}

fn push(out: &mut Vec<Route>, method: &str, path: &str, file: &str, line: usize) {
    out.push(Route { method: verb(method), path: path.to_string(), file: file.to_string(), line, body: None, handler: None });
}

/// `r.POST("/x", h.Create)` → remember `Create` on the route just added.
fn set_handler(re: &Re, line: &str, out: &mut [Route]) {
    if let (Some(c), Some(last)) = (re.go_handler.captures(line), out.last_mut()) {
        last.handler = c[1].rsplit('.').next().map(str::to_string);
    }
}

fn go(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    let mut prefixes: HashMap<String, String> = HashMap::new();
    for (i, line) in text.lines().enumerate() {
        if let Some(c) = re.go_group.captures(line) {
            let base = prefixes.get(&c[2]).cloned().unwrap_or_default();
            prefixes.insert(c[1].to_string(), join(&base, &c[3]));
            continue;
        }
        if let Some(c) = re.go_route.captures(line) {
            if c[3].is_empty() || c[3].starts_with('/') {
                let pre = prefixes.get(&c[1]).cloned().unwrap_or_default();
                push(out, &c[2], &join(&pre, &c[3]), file, i + 1);
                set_handler(re, line, out);
            }
        } else if let Some(c) = re.go_handle.captures(line) {
            if c[3].starts_with('/') {
                let pre = prefixes.get(&c[1]).cloned().unwrap_or_default();
                push(out, c.get(2).map_or("GET", |m| m.as_str()), &join(&pre, &c[3]), file, i + 1);
                set_handler(re, line, out);
            }
        }
    }
}

fn node(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    let lines: Vec<&str> = text.lines().collect();
    let mut controller = String::new();
    for (i, line) in lines.iter().enumerate() {
        if let Some(c) = re.nest_ctrl.captures(line) {
            controller = c.get(1).map_or("", |m| m.as_str()).to_string();
            continue;
        }
        if let Some(c) = re.nest_method.captures(line) {
            let path = c.get(2).map_or("", |m| m.as_str());
            push(out, &c[1], &join(&controller, path), file, i + 1);
            continue;
        }
        if let Some(c) = re.node_route.captures(line) {
            if CLIENTS.contains(&&c[1]) {
                continue;
            }
            let path = (3..=5).find_map(|n| c.get(n)).map_or("", |m| m.as_str());
            if path.starts_with('/') || path == "*" {
                push(out, &c[2], &join("", path), file, i + 1);
                // the handler usually follows: look for `const { a, b } = req.body` before the next route
                let end = (i + 40).min(lines.len());
                for next in &lines[i + 1..end] {
                    if re.node_route.is_match(next) {
                        break;
                    }
                    if let Some(f) = re.node_body.captures(next) {
                        let keys: Vec<(String, String)> = f[1]
                            .split(',')
                            .map(|k| k.split([':', '=']).next().unwrap_or("").trim().to_string())
                            .filter(|k| !k.is_empty() && k.chars().all(|ch| ch.is_alphanumeric() || ch == '_'))
                            .map(|k| (k, "string".to_string()))
                            .collect();
                        if !keys.is_empty() {
                            out.last_mut().unwrap().body = Some(object(&HashMap::new(), &keys, 0, 0));
                        }
                        break;
                    }
                }
            }
        }
    }
}

type Fields = Vec<(String, String)>;

/// A JSON example for the fields: strings "", numbers 0, flags false, known structs nested.
fn object(types: &HashMap<String, Fields>, fields: &Fields, depth: usize, indent: usize) -> String {
    if fields.is_empty() {
        return "{}".into();
    }
    let pad = "  ".repeat(indent + 1);
    let rows: Vec<String> = fields
        .iter()
        .map(|(key, ty)| format!("{pad}\"{key}\": {}", value_for(types, key, ty, depth, indent + 1)))
        .collect();
    format!("{{\n{}\n{}}}", rows.join(",\n"), "  ".repeat(indent))
}

fn value_for(types: &HashMap<String, Fields>, key: &str, ty: &str, depth: usize, indent: usize) -> String {
    let t = ty.trim_start_matches('*');
    if t.starts_with("[]") {
        return "[]".into();
    }
    if t.starts_with("map[") {
        return "{}".into();
    }
    let base = t.rsplit('.').next().unwrap_or(t);
    match base {
        "string" => {
            let k = key.to_lowercase();
            if k.contains("email") {
                "\"user@example.com\"".into()
            } else if k.contains("password") {
                "\"password\"".into()
            } else {
                "\"\"".into()
            }
        }
        "bool" => "false".into(),
        "Time" => "\"2026-01-01T00:00:00Z\"".into(),
        n if n.starts_with("int") || n.starts_with("uint") || n.starts_with("float") || n == "byte" => "0".into(),
        n if depth < 3 && types.contains_key(n) => object(types, &types[n], depth + 1, indent),
        _ => "null".into(),
    }
}

/// Fill `body` for Go routes: handler → the variable it binds the JSON to → that struct's json fields.
fn go_bodies(re: &Re, sources: &[(String, String)], routes: &mut [Route]) {
    let mut types: HashMap<String, Fields> = HashMap::new();
    let mut funcs: HashMap<String, (usize, usize)> = HashMap::new();
    for (fi, (_, text)) in sources.iter().enumerate() {
        let lines: Vec<&str> = text.lines().collect();
        let mut li = 0;
        while li < lines.len() {
            let line = lines[li];
            if let Some(c) = re.go_func.captures(line) {
                funcs.entry(c[1].to_string()).or_insert((fi, li));
            } else if let Some(c) = re.go_type.captures(line) {
                let mut fields = Vec::new();
                li += 1;
                while li < lines.len() && lines[li].trim() != "}" {
                    let l = lines[li];
                    if !l.trim_start().starts_with("//") {
                        if let Some(f) = re.go_field.captures(l) {
                            let tag = f.get(3).map_or("", |m| m.as_str());
                            let json = tag.split("json:\"").nth(1).and_then(|r| r.split('"').next()).map(|r| r.split(',').next().unwrap_or(""));
                            match json {
                                Some("-") => {}
                                Some(n) if !n.is_empty() => fields.push((n.to_string(), f[2].to_string())),
                                _ => fields.push((f[1].to_string(), f[2].to_string())),
                            }
                        }
                    }
                    li += 1;
                }
                types.insert(c[1].to_string(), fields);
            }
            li += 1;
        }
    }

    for r in routes.iter_mut() {
        if !matches!(r.method.as_str(), "POST" | "PUT" | "PATCH") || !r.file.ends_with(".go") {
            continue;
        }
        let Some((fi, start)) = r.handler.as_ref().and_then(|h| funcs.get(h)).copied() else { continue };
        let body: Vec<&str> = sources[fi].1.lines().skip(start).take(120).enumerate().take_while(|(n, l)| *n == 0 || !l.starts_with("func ")).map(|(_, l)| l).collect();
        let text = body.join("\n");
        let Some(var) = re.go_bind.captures(&text).map(|c| c[1].to_string()) else { continue };
        let v = regex::escape(&var);
        let decl = [format!(r"var\s+{v}\s+([\w.*]+)"), format!(r"\b{v}\s*:?=\s*&?([\w.]+)\{{"), format!(r"\b{v}\s*:?=\s*new\(([\w.]+)\)")]
            .iter()
            .find_map(|p| Regex::new(p).ok().and_then(|rx| rx.captures(&text).map(|c| c[1].to_string())));
        let Some(ty) = decl else { continue };
        let name = ty.trim_start_matches('*').rsplit('.').next().unwrap_or("").to_string();
        if let Some(fields) = types.get(&name) {
            r.body = Some(object(&types, fields, 0, 0));
        }
    }
}

fn python(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    if file.ends_with("urls.py") {
        for (i, line) in text.lines().enumerate() {
            if let Some(c) = re.py_django.captures(line) {
                let path = c[1].trim_start_matches('^').trim_end_matches('$');
                push(out, "GET", &join("", path), file, i + 1);
            }
        }
        return;
    }
    let prefix = text.lines().find_map(|l| re.py_prefix.captures(l).map(|c| c[1].to_string())).unwrap_or_default();
    for (i, line) in text.lines().enumerate() {
        let Some(c) = re.py_deco.captures(line) else { continue };
        let path = join(&prefix, &c[3]);
        if &c[2] == "route" {
            let listed: Vec<String> = re
                .py_methods
                .captures(&c[4])
                .map(|m| m[1].split(',').map(|s| s.trim().trim_matches(|ch| ch == '"' || ch == '\'').to_uppercase()).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default();
            if listed.is_empty() {
                push(out, "GET", &path, file, i + 1);
            }
            for m in listed {
                push(out, &m, &path, file, i + 1);
            }
        } else {
            push(out, &c[2], &path, file, i + 1);
        }
    }
}

fn java(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    let first = |args: &str| re.java_str.captures(args).map_or(String::new(), |c| c[1].to_string());
    let mut prefix = String::new();
    let mut in_class = false;
    for (i, line) in text.lines().enumerate() {
        if !in_class {
            if let Some(c) = re.java_req.captures(line) {
                prefix = first(&c[1]);
            }
        } else if let Some(c) = re.java_req.captures(line) {
            let verbs: Vec<String> = re.java_verb.captures_iter(&c[1]).map(|m| m[1].to_string()).collect();
            let path = join(&prefix, &first(&c[1]));
            if verbs.is_empty() {
                push(out, "GET", &path, file, i + 1);
            }
            for m in verbs {
                push(out, &m, &path, file, i + 1);
            }
        } else if let Some(c) = re.java_map.captures(line) {
            let path = join(&prefix, &first(c.get(2).map_or("", |m| m.as_str())));
            push(out, &c[1], &path, file, i + 1);
        }
        if re.java_class.is_match(line) {
            in_class = true;
        }
    }
}

fn php(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    let prefix = if file.ends_with("routes/api.php") { "/api" } else { "" };
    for (i, line) in text.lines().enumerate() {
        if let Some(c) = re.php_route.captures(line) {
            push(out, &c[1], &join(prefix, &c[2]), file, i + 1);
        } else if let Some(c) = re.php_res.captures(line) {
            let base = join(prefix, &c[1]);
            let one = format!("{base}/{{id}}");
            for (m, p) in [("GET", &base), ("POST", &base), ("GET", &one), ("PUT", &one), ("DELETE", &one)] {
                push(out, m, p, file, i + 1);
            }
        }
    }
}

fn rust(re: &Re, text: &str, file: &str, out: &mut Vec<Route>) {
    for (i, line) in text.lines().enumerate() {
        if let Some(c) = re.rs_actix.captures(line) {
            push(out, &c[1], &join("", &c[2]), file, i + 1);
        } else if let Some(c) = re.rs_axum.captures(line) {
            for v in re.rs_verb.captures_iter(&c[2]) {
                push(out, &v[1], &join("", &c[1]), file, i + 1);
            }
        }
    }
}

fn parse(re: &Re, ext: &str, text: &str, file: &str, out: &mut Vec<Route>) {
    match ext {
        "go" => go(re, text, file, out),
        "js" | "mjs" | "cjs" | "ts" => node(re, text, file, out),
        "py" => python(re, text, file, out),
        "java" | "kt" => java(re, text, file, out),
        "php" if file.contains("routes/") || text.contains("Route::") => php(re, text, file, out),
        "rs" => rust(re, text, file, out),
        _ => {}
    }
}

fn is_test_file(name: &str) -> bool {
    name.contains(".test.") || name.contains(".spec.") || name.ends_with(".d.ts") || name.ends_with("_test.go") || name.ends_with("Test.java")
}

/// Every route found under `root`, without duplicates, sorted by path.
pub fn scan(root: &Path) -> Vec<Route> {
    let re = Re::new();
    let mut found = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    let mut files = 0;
    let mut go_sources: Vec<(String, String)> = Vec::new();
    while let Some((dir, depth)) = stack.pop() {
        let Ok(read) = std::fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(kind) = entry.file_type() else { continue };
            let path = entry.path();
            if kind.is_dir() {
                if depth < MAX_DEPTH && !name.starts_with('.') && !SKIP_DIRS.contains(&name.as_str()) {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            let Some(ext) = path.extension().and_then(|e| e.to_str()).map(str::to_lowercase) else { continue };
            if is_test_file(&name) || entry.metadata().map_or(true, |m| m.len() > MAX_BYTES) {
                continue;
            }
            files += 1;
            if files > MAX_FILES {
                break;
            }
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            let rel = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
            parse(&re, &ext, &text, &rel, &mut found);
            if ext == "go" {
                go_sources.push((rel, text));
            }
        }
    }

    go_bodies(&re, &go_sources, &mut found);
    let mut seen = HashSet::new();
    found.retain(|r| seen.insert((r.method.clone(), r.path.clone())));
    let rank = |m: &str| METHOD_ORDER.iter().position(|x| *x == m).unwrap_or(99);
    found.sort_by(|a, b| a.path.cmp(&b.path).then(rank(&a.method).cmp(&rank(&b.method))));
    found.truncate(MAX_ROUTES);
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(ext: &str, file: &str, text: &str) -> Vec<(String, String)> {
        let mut out = Vec::new();
        parse(&Re::new(), ext, text, file, &mut out);
        out.into_iter().map(|r| (r.method, r.path)).collect()
    }
    fn has(list: &[(String, String)], m: &str, p: &str) -> bool {
        list.iter().any(|(a, b)| a == m && b == p)
    }

    #[test]
    fn joins_paths_cleanly() {
        assert_eq!(join("", ""), "/");
        assert_eq!(join("/api/", "/users/"), "/api/users");
        assert_eq!(join("api", "v1//x"), "/api/v1/x");
    }

    #[test]
    fn go_groups_and_std_handlers() {
        let r = run(
            "go",
            "main.go",
            r#"
api := r.Group("/api")
v1 := api.Group("/v1")
v1.GET("/users/:id", h)
v1.POST("", h)
r.DELETE("/ping", h)
mux.HandleFunc("PUT /things/{id}", h)
http.HandleFunc("/old", h)
resp, _ := http.Get("https://example.com/x")
"#,
        );
        assert!(has(&r, "GET", "/api/v1/users/:id"));
        assert!(has(&r, "POST", "/api/v1"));
        assert!(has(&r, "DELETE", "/ping"));
        assert!(has(&r, "PUT", "/things/{id}"));
        assert!(has(&r, "GET", "/old"));
        assert_eq!(r.len(), 5, "an outgoing http.Get is not a route: {r:?}");
    }

    #[test]
    fn node_express_and_nest_but_not_clients() {
        let r = run(
            "ts",
            "a.ts",
            "app.get('/health', h)\nrouter.post(\"/login\", h)\naxios.get('/users')\nmap.get('key')\nr.delete(`/x/:id`, h)",
        );
        assert!(has(&r, "GET", "/health") && has(&r, "POST", "/login") && has(&r, "DELETE", "/x/:id"));
        assert_eq!(r.len(), 3, "{r:?}");
        let n = run("ts", "c.ts", "@Controller('cats')\nexport class C {\n @Get()\n a() {}\n @Post(':id')\n b() {}\n}");
        assert!(has(&n, "GET", "/cats") && has(&n, "POST", "/cats/:id"), "{n:?}");
    }

    #[test]
    fn python_flask_fastapi_django() {
        let r = run(
            "py",
            "app.py",
            "router = APIRouter(prefix=\"/items\")\n@router.get(\"/{id}\")\n@app.route('/login', methods=['POST', 'put'])\n@app.route('/home')\n",
        );
        assert!(has(&r, "GET", "/items/{id}") && has(&r, "POST", "/items/login") && has(&r, "PUT", "/items/login"));
        assert!(has(&r, "GET", "/items/home"));
        let d = run("py", "shop/urls.py", "urlpatterns = [\n  path('products/<int:pk>/', v),\n  re_path(r'^about/$', v),\n]");
        assert!(has(&d, "GET", "/products/<int:pk>") && has(&d, "GET", "/about"), "{d:?}");
    }

    #[test]
    fn java_spring_with_class_prefix() {
        let r = run(
            "java",
            "UserController.java",
            "@RestController\n@RequestMapping(\"/api/users\")\npublic class UserController {\n  @GetMapping\n  x() {}\n  @PostMapping(\"/{id}/roles\")\n  y() {}\n  @RequestMapping(value = \"/old\", method = RequestMethod.PUT)\n  z() {}\n}",
        );
        assert!(has(&r, "GET", "/api/users"), "{r:?}");
        assert!(has(&r, "POST", "/api/users/{id}/roles"));
        assert!(has(&r, "PUT", "/api/users/old"));
    }

    #[test]
    fn php_laravel_and_rust() {
        let r = run("php", "routes/api.php", "Route::get('/ping', f);\nRoute::apiResource('posts', C::class);");
        assert!(has(&r, "GET", "/api/ping") && has(&r, "DELETE", "/api/posts/{id}") && has(&r, "POST", "/api/posts"), "{r:?}");
        let x = run("rs", "main.rs", "#[get(\"/a\")]\nfn a(){}\nlet app = Router::new().route(\"/b\", get(h).post(h2));");
        assert!(has(&x, "GET", "/a") && has(&x, "GET", "/b") && has(&x, "POST", "/b"), "{x:?}");
    }

    #[test]
    fn scans_a_folder_and_skips_dependencies() {
        let dir = std::env::temp_dir().join("rundeck_routes").join("scan");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("node_modules/dep")).unwrap();
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(dir.join("src/server.js"), "app.get('/a', h)\napp.get('/a', h2)\napp.post('/a', h)").unwrap();
        std::fs::write(dir.join("node_modules/dep/x.js"), "app.get('/hidden', h)").unwrap();
        let found = scan(&dir);
        let list: Vec<_> = found.iter().map(|r| (r.method.as_str(), r.path.as_str(), r.file.as_str())).collect();
        assert_eq!(list, vec![("GET", "/a", "src/server.js"), ("POST", "/a", "src/server.js")]);
        assert_eq!(found[0].line, 1);
    }

    #[test]
    fn go_body_comes_from_the_bound_struct() {
        let dir = std::env::temp_dir().join("rundeck_routes").join("gobody");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("handlers")).unwrap();
        std::fs::write(
            dir.join("main.go"),
            "api := r.Group(\"/api\")\napi.POST(\"/login\", h.Login)\napi.PUT(\"/users/:id\", mw, h.Update)\napi.GET(\"/users\", h.List)\n",
        )
        .unwrap();
        std::fs::write(
            dir.join("handlers/auth.go"),
            "package handlers\n\ntype LoginRequest struct {\n\tEmail    string `json:\"email\" binding:\"required\"`\n\tPassword string `json:\"password\"`\n\tRemember bool   `json:\"remember,omitempty\"`\n\tSecret   string `json:\"-\"`\n\tMeta     Extra  `json:\"meta\"`\n}\n\ntype Extra struct {\n\tAge  int      `json:\"age\"`\n\tTags []string `json:\"tags\"`\n}\n\nfunc (h *Handler) Login(c *gin.Context) {\n\tvar req models.LoginRequest\n\tif err := c.ShouldBindJSON(&req); err != nil {\n\t}\n}\n\nfunc (h *Handler) Update(c *gin.Context) {\n\tin := LoginRequest{}\n\tc.BodyParser(&in)\n}\n",
        )
        .unwrap();
        let found = scan(&dir);
        let get = |m: &str, p: &str| found.iter().find(|r| r.method == m && r.path == p).unwrap();
        let login = get("POST", "/api/login").body.clone().unwrap();
        assert_eq!(
            login,
            "{\n  \"email\": \"user@example.com\",\n  \"password\": \"password\",\n  \"remember\": false,\n  \"meta\": {\n    \"age\": 0,\n    \"tags\": []\n  }\n}"
        );
        assert!(get("PUT", "/api/users/:id").body.is_some());
        assert!(get("GET", "/api/users").body.is_none(), "GET has no body");
    }

    #[test]
    fn node_body_comes_from_req_body_fields() {
        let mut out = Vec::new();
        parse(&Re::new(), "js", "const { email, password: pw, remember = false } = req.body;", "x.js", &mut out);
        assert!(out.is_empty());
        parse(
            &Re::new(),
            "js",
            "app.post('/login', (req, res) => {\n  const { email, password: pw } = req.body;\n})\napp.get('/me', h)",
            "x.js",
            &mut out,
        );
        assert_eq!(out[0].body.as_deref(), Some("{\n  \"email\": \"user@example.com\",\n  \"password\": \"password\"\n}"));
        assert_eq!(out[1].body, None);
    }
}
