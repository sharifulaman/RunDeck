//! Sends one HTTP request for the API tester and returns what came back.
//! It runs here, not in the web view, so the browser's CORS rules do not block it.

use serde::{Deserialize, Serialize};
use std::io::Read;
use std::time::{Duration, Instant};

/// Bigger responses are cut here, so a huge download cannot freeze the screen.
const MAX_BODY: u64 = 5 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(30);
const METHODS: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

#[derive(Deserialize)]
pub struct ApiRequest {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct ApiResponse {
    pub status: u16,
    pub status_text: String,
    pub ms: u64,
    /// bytes received (before any cut)
    pub size: usize,
    pub truncated: bool,
    pub headers: Vec<(String, String)>,
    pub body: String,
}

fn valid_header_name(n: &str) -> bool {
    !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || "-_.!#$%&'*+^`|~".contains(c))
}

pub fn send(req: ApiRequest) -> Result<ApiResponse, String> {
    let method = req.method.trim().to_uppercase();
    if !METHODS.contains(&method.as_str()) {
        return Err(format!("\"{}\" is not a supported method.", req.method));
    }
    let url = req.url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("The address must start with http:// or https://".into());
    }

    let agent = ureq::AgentBuilder::new().timeout(TIMEOUT).redirects(5).build();
    let mut request = agent.request(&method, url);
    for (name, value) in &req.headers {
        let name = name.trim();
        if name.is_empty() && value.trim().is_empty() {
            continue;
        }
        if !valid_header_name(name) {
            return Err(format!("\"{name}\" is not a valid header name."));
        }
        if value.contains('\n') || value.contains('\r') {
            return Err(format!("The value of header \"{name}\" has a line break."));
        }
        request = request.set(name, value.trim());
    }

    let started = Instant::now();
    let sent = match req.body.filter(|b| !b.is_empty() && method != "GET" && method != "HEAD") {
        Some(body) => request.send_string(&body),
        None => request.call(),
    };
    let response = match sent {
        Ok(r) => r,
        // 4xx and 5xx are answers too: show them like any other
        Err(ureq::Error::Status(_, r)) => r,
        Err(ureq::Error::Transport(t)) => {
            let hint = if t.kind() == ureq::ErrorKind::ConnectionFailed {
                " Is the project running and is the port right?"
            } else {
                ""
            };
            return Err(format!("{t}.{hint}"));
        }
    };

    let status = response.status();
    let status_text = response.status_text().to_string();
    let headers = response
        .headers_names()
        .into_iter()
        .flat_map(|n| response.all(&n).into_iter().map(move |v| (n.clone(), v.to_string())).collect::<Vec<_>>())
        .collect();

    let mut bytes = Vec::new();
    response
        .into_reader()
        .take(MAX_BODY + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Could not read the response: {e}"))?;
    let ms = started.elapsed().as_millis() as u64;
    let truncated = bytes.len() as u64 > MAX_BODY;
    if truncated {
        bytes.truncate(MAX_BODY as usize);
    }
    Ok(ApiResponse {
        status,
        status_text,
        ms,
        size: bytes.len(),
        truncated,
        headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    /// A one-shot server that answers with `reply` and returns the request text it received.
    fn serve(reply: &'static str) -> (u16, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let n = s.read(&mut buf).unwrap();
            s.write_all(reply.as_bytes()).unwrap();
            String::from_utf8_lossy(&buf[..n]).into_owned()
        });
        (port, handle)
    }

    fn req(method: &str, url: String, body: Option<&str>) -> ApiRequest {
        ApiRequest {
            method: method.into(),
            url,
            headers: vec![("X-Test".into(), "yes".into())],
            body: body.map(Into::into),
        }
    }

    #[test]
    fn sends_a_post_and_reads_the_answer() {
        let (port, server) = serve("HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}");
        let r = send(req("post", format!("http://127.0.0.1:{port}/items"), Some("{\"a\":1}"))).unwrap();
        assert_eq!(r.status, 201);
        assert_eq!(r.body, "{\"ok\":true}");
        assert!(r.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("content-type") && v == "application/json"));
        let seen = server.join().unwrap();
        assert!(seen.starts_with("POST /items "));
        assert!(seen.to_lowercase().contains("x-test: yes"));
        assert!(seen.ends_with("{\"a\":1}"));
    }

    #[test]
    fn error_statuses_are_answers_not_failures() {
        let (port, _s) = serve("HTTP/1.1 404 Not Found\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnope");
        let r = send(req("GET", format!("http://127.0.0.1:{port}/x"), None)).unwrap();
        assert_eq!((r.status, r.body.as_str()), (404, "nope"));
    }

    #[test]
    fn bad_input_is_explained() {
        assert!(send(req("FETCH", "http://localhost".into(), None)).unwrap_err().contains("not a supported method"));
        assert!(send(req("GET", "localhost:3000".into(), None)).unwrap_err().contains("http://"));
        let mut r = req("GET", "http://localhost".into(), None);
        r.headers = vec![("Bad Name".into(), "x".into())];
        assert!(send(r).unwrap_err().contains("not a valid header name"));
    }

    #[test]
    fn nothing_listening_says_so() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // freed right away
        let e = send(req("GET", format!("http://127.0.0.1:{port}/"), None)).unwrap_err();
        assert!(e.contains("Is the project running"), "{e}");
    }
}
