//! A FILE FROM THE WEB, SAVED IN A FOLDER (2026-12-18, the owner's list
//! «Κατέβασμα αρχείων — Ανάλογα: αν επιτρέπεται από τον ιστότοπο»).
//!
//! The computer fetches one https:// address itself (no browser, no
//! cookies, no sign-in: only what the site gives anyone) and saves it as a
//! new file through Worker::save_bytes — inside the allowed folders, never
//! over a file, and ONLY a document, picture, sound or video: never a
//! program, an installer, a script or an archive that could carry one.

use iowork_core::guard::plain_name;
use std::io::Read;
use std::time::Duration;

/// A download may be at most this big.
pub const MAX_DOWNLOAD: u64 = 50 * 1024 * 1024;

/// What may be downloaded: documents (ops::is_document's list) plus sound
/// and video. Never dmg, pkg, exe, msi, app, zip, sh, command or the like.
pub const DOWNLOAD_KINDS: &[&str] = &[
    "pdf", "txt", "md", "rtf", "csv", "json", "docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "ods", "odp", "epub",
    "png", "jpg", "jpeg", "gif", "webp", "heic", "svg", "mp3", "m4a", "wav", "mp4", "mov", "webm",
];

/// The extension for a content type, when the address has none.
fn ext_for(content_type: &str) -> Option<&'static str> {
    let t = content_type.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    Some(match t.as_str() {
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        "text/csv" => "csv",
        "application/json" => "json",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "audio/mpeg" => "mp3",
        "video/mp4" => "mp4",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "docx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => "pptx",
        _ => return None,
    })
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The file's name: the one the person gave, else the server's
/// (Content-Disposition), else the address's last part; its extension from
/// the name or the content type. None when it is not a kind that may be
/// downloaded or not one plain name.
pub fn file_name(asked: Option<&str>, url: &str, disposition: Option<&str>, content_type: &str) -> Option<String> {
    let from_disposition = disposition.and_then(|d| {
        let lower = d.to_ascii_lowercase();
        let at = lower.find("filename*=utf-8''").map(|i| (i + 17, true)).or_else(|| lower.find("filename=").map(|i| (i + 9, false)))?;
        let raw = d[at.0..].split(';').next()?.trim().trim_matches('"');
        Some(if at.1 { percent_decode(raw) } else { raw.to_string() })
    });
    // An address's last part names the page that served it («get.php»), not
    // the file: such an ending is dropped and the content type's is used.
    let from_url = url.split(['?', '#']).next().and_then(|p| p.rsplit('/').next()).map(percent_decode).filter(|n| !n.is_empty()).map(|n| {
        match n.rsplit_once('.') {
            Some((stem, e)) if ["php", "asp", "aspx", "jsp", "cgi", "html", "htm", "do", "action"].contains(&e.to_ascii_lowercase().as_str()) => stem.to_string(),
            _ => n,
        }
    });
    let mut name = asked.map(str::to_string).or(from_disposition).or(from_url).unwrap_or_else(|| "download".into());
    name = name.trim().to_string();
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).filter(|e| DOWNLOAD_KINDS.contains(&e.as_str()));
    if ext.is_none() {
        let e = ext_for(content_type)?;
        // A name that has another kind's ending («setup.exe») is refused, not renamed.
        if name.rsplit_once('.').map(|(_, e2)| !e2.is_empty() && e2.len() <= 12 && e2.chars().all(|c| c.is_ascii_alphanumeric())).unwrap_or(false) {
            return None;
        }
        name = format!("{name}.{e}");
    }
    plain_name(&name).ok()?;
    Some(name)
}

/// Fetches the address: https only all the way (a redirect to http is
/// refused), at most MAX_DOWNLOAD, within two minutes.
pub fn fetch(url: &str, asked_name: Option<&str>) -> Result<(String, Vec<u8>), String> {
    let url = iowork_core::system::web_page(url).map_err(|_| "only an https:// address can be downloaded".to_string())?;
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(120)).redirects(5).build();
    let resp = agent.get(&url).set("User-Agent", "IOWork").call().map_err(|e| match e {
        ureq::Error::Status(code, _) => format!("the site answered {code} — it may not allow downloading this"),
        other => other.to_string(),
    })?;
    if !resp.get_url().starts_with("https://") {
        return Err("the site sent the download to a non-https address — not downloaded".into());
    }
    if resp.header("Content-Length").and_then(|l| l.parse::<u64>().ok()).map(|l| l > MAX_DOWNLOAD).unwrap_or(false) {
        return Err("the file is over 50 MB".into());
    }
    let content_type = resp.content_type().to_string();
    let final_url = resp.get_url().to_string();
    let disposition = resp.header("Content-Disposition").map(str::to_string);
    let name = file_name(asked_name, &final_url, disposition.as_deref(), &content_type)
        .ok_or_else(|| "this is not a document, picture, sound or video — IOWork never downloads programs or archives".to_string())?;
    if content_type.starts_with("text/html") && !name.to_ascii_lowercase().ends_with(".html") {
        return Err("the address opens a web page, not a file (the site may want you signed in)".into());
    }
    let mut bytes = Vec::new();
    resp.into_reader().take(MAX_DOWNLOAD + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_DOWNLOAD {
        return Err("the file is over 50 MB".into());
    }
    Ok((name, bytes))
}
