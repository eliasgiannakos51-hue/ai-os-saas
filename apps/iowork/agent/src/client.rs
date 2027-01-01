//! The HTTPS calls to IONEXA. Outbound only (plan §3).

use crate::agent::Report;
use crate::wire::WireCommand;
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;

/// Where IONEXA answers. The production address today is the Vercel one
/// (docs/OWNER.md, the repository's homepage): ionexa.ai does not answer
/// for the app yet, and a computer pointed there could never connect
/// (found 2026-12-05, before the owner's first pairing). A build can set
/// IOWORK_BASE_URL (.github/workflows/iowork-desktop.yml) when the domain moves.
pub const DEFAULT_BASE: &str = match option_env!("IOWORK_BASE_URL") {
    Some(u) => u,
    None => "https://ai-os-saas-five.vercel.app",
};

/// What one poll answers.
#[derive(Debug, Default, Deserialize)]
pub struct Polled {
    #[serde(default)]
    pub commands: Vec<WireCommand>,
    /// Stopped from IONEXA: drop it if waiting, end it if running.
    #[serde(default)]
    pub cancelled: Vec<String>,
}

#[derive(Debug, Clone)]
pub enum ClientError {
    /// The token is no longer valid (disconnected, or 30 days idle): pair again.
    NotPaired,
    /// The switch is off for everyone.
    NotEnabled,
    Server(String),
    Network(String),
}

/// What IONEXA answers to words asked from this window.
#[derive(Debug, Default, Clone, Deserialize, serde::Serialize, PartialEq)]
pub struct Asked {
    /// A plan is on its way with the next poll, to wait here for the press.
    #[serde(default)]
    pub queued: bool,
    #[serde(default)]
    pub say: String,
    /// A page it answers with, for the person to open themselves.
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStart {
    pub code: String,
    pub display: String,
    pub claim_secret: String,
    #[serde(default)]
    pub expires_in_minutes: u64,
    #[serde(default)]
    pub poll_seconds: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum PairState {
    Waiting,
    Paired { token: String, device_id: String, account: Option<String> },
    Expired,
    /// IONEXA will not finish this pairing (409: the code was used already,
    /// or the account has as many computers as it may). The code is dropped
    /// and the reason shown; polling it again could never succeed.
    Refused(String),
}

pub struct Client {
    base: String,
    agent: ureq::Agent,
}

impl ClientError {
    /// Worth asking again: the network, or the server for a moment.
    pub fn passing(&self) -> bool {
        match self {
            ClientError::Network(_) => true,
            ClientError::Server(s) => s.starts_with('5') || s.starts_with("429"),
            _ => false,
        }
    }
}

impl std::fmt::Display for ClientError {
    /// What the window shows: words, not the type's insides.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ClientError::NotPaired => write!(f, "this computer is not connected to IONEXA any more — press Connect"),
            ClientError::NotEnabled => write!(f, "IOWork is not open for this account yet"),
            ClientError::Network(e) => write!(f, "no answer from IONEXA (internet?) — trying again: {e}"),
            ClientError::Server(s) => match s.split_once(' ') {
                // «502 <IONEXA's own words>» shows the words alone.
                Some((code, said)) if code.len() == 3 && code.bytes().all(|b| b.is_ascii_digit()) && !said.starts_with('{') && !said.is_empty() => write!(f, "{said}"),
                _ => write!(f, "IONEXA answered {s}"),
            },
        }
    }
}

fn err(e: ureq::Error) -> ClientError {
    match e {
        ureq::Error::Status(401, _) => ClientError::NotPaired,
        ureq::Error::Status(403, _) => ClientError::NotEnabled,
        ureq::Error::Status(410, _) => ClientError::Server("expired".into()),
        ureq::Error::Status(code, r) => {
            // IONEXA's own words for the person when it gives them
            // (2026-12-16: «IONEXA answered 502 {"ok":false,…}» reached the
            // closing message as it was); the raw reply otherwise.
            let body = r.into_string().unwrap_or_default();
            let say = serde_json::from_str::<serde_json::Value>(&body).ok().and_then(|v| v["say"].as_str().map(str::to_string));
            // The status stays first: passing() reads it.
            ClientError::Server(format!("{code} {}", say.unwrap_or(body)))
        }
        other => ClientError::Network(other.to_string()),
    }
}

impl Client {
    /// Only https, except a local development server.
    pub fn new(base: &str) -> Result<Self, ClientError> {
        let b = base.trim_end_matches('/');
        let local = b.starts_with("http://localhost:") || b.starts_with("http://127.0.0.1:");
        if !b.starts_with("https://") && !local {
            return Err(ClientError::Server("IONEXA's address must be https".into()));
        }
        let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).build();
        Ok(Self { base: b.to_string(), agent })
    }

    pub fn pair_start(&self, label: &str, platform: &str) -> Result<PairStart, ClientError> {
        self.agent
            .post(&format!("{}/api/iowork/pair", self.base))
            .send_json(json!({ "label": label, "platform": platform }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))
    }

    pub fn pair_poll(&self, claim_secret: &str) -> Result<PairState, ClientError> {
        let r = self.agent.post(&format!("{}/api/iowork/pair/token", self.base)).send_json(json!({ "claimSecret": claim_secret }));
        let v: serde_json::Value = match r {
            Ok(r) => r.into_json().map_err(|e| ClientError::Network(e.to_string()))?,
            Err(ureq::Error::Status(410, _)) | Err(ureq::Error::Status(404, _)) => return Ok(PairState::Expired),
            Err(ureq::Error::Status(409, r)) => {
                let body: serde_json::Value = r.into_json().unwrap_or_default();
                return Ok(PairState::Refused(body["code"].as_str().unwrap_or("already_used").to_string()));
            }
            Err(e) => return Err(err(e)),
        };
        if v["status"] == "paired" {
            Ok(PairState::Paired {
                token: v["token"].as_str().unwrap_or_default().to_string(),
                device_id: v["deviceId"].as_str().unwrap_or_default().to_string(),
                account: v["account"].as_str().map(str::to_string),
            })
        } else {
            Ok(PairState::Waiting)
        }
    }

    /// `started`: the first poll since the app opened. IONEXA then closes
    /// what this computer had taken and can no longer finish (a waiting
    /// approval lives only in the app's memory), instead of leaving the
    /// chat waiting for it.
    pub fn poll(&self, token: &str, started: bool) -> Result<Vec<WireCommand>, ClientError> {
        Ok(self.poll_all(token, started, None)?.commands)
    }

    /// The poll with everything it answers: new commands, and the ids the
    /// person stopped from IONEXA (the Stop button, 2026-12-08).
    /// `load`: how busy this computer is, when a reading is due (load.rs).
    pub fn poll_all(&self, token: &str, started: bool, load: Option<&crate::load::Load>) -> Result<Polled, ClientError> {
        let mut body = json!({ "started": started });
        if let Some(load) = load {
            body["load"] = json!(load);
        }
        let a: Polled = self
            .agent
            .post(&format!("{}/api/iowork/device/poll", self.base))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(body)
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))?;
        Ok(a)
    }

    /// One look, one action (POST /api/iowork/device/step).
    /// `step_index`: which step of a batch this screen task is (None for a
    /// screen task on its own). The server reads the task's words from what
    /// it stored for that step, never from this computer.
    pub fn step(&self, token: &str, command_id: &str, step_index: Option<usize>, shot: &crate::screen_task::Shot, history: &[String]) -> Result<crate::screen_task::Step, ClientError> {
        let v: serde_json::Value = self
            .agent
            .post(&format!("{}/api/iowork/device/step", self.base))
            .timeout(Duration::from_secs(90))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "commandId": command_id, "stepIndex": step_index, "screenshot": shot.jpeg_base64, "width": shot.width, "height": shot.height, "history": history }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))?;
        Ok(crate::screen_task::read_step(&v["step"]))
    }

    /// What IONEXA found on the web for one research step, written out.
    pub fn research(&self, token: &str, command_id: &str, step_index: Option<usize>) -> Result<String, ClientError> {
        let v: serde_json::Value = self
            .agent
            .post(&format!("{}/api/iowork/device/research", self.base))
            .timeout(Duration::from_secs(290))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "commandId": command_id, "stepIndex": step_index }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))?;
        v["text"].as_str().filter(|t| !t.trim().is_empty()).map(str::to_string).ok_or_else(|| ClientError::Network("IONEXA found nothing to write".into()))
    }

    /// A file IONEXA made for one make_file step, as its bytes.
    pub fn make(&self, token: &str, command_id: &str, step_index: Option<usize>, sources: &[(String, Vec<u8>)]) -> Result<Vec<u8>, ClientError> {
        let sources: Vec<serde_json::Value> = sources.iter().map(|(name, b)| json!({ "name": name, "data": base64_encode(b) })).collect();
        let v: serde_json::Value = self
            .agent
            .post(&format!("{}/api/iowork/device/make", self.base))
            .timeout(Duration::from_secs(295))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "commandId": command_id, "stepIndex": step_index, "sources": sources }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))?;
        let data = v["data"].as_str().ok_or_else(|| ClientError::Network("IONEXA sent no file".into()))?;
        base64_decode(data).ok_or_else(|| ClientError::Network("IONEXA sent a file that does not decode".into()))
    }

    /// Personal emails to a list (an email_many step): IONEXA writes them
    /// from the sources, through the same route as a made file.
    pub fn emails(&self, token: &str, command_id: &str, step_index: Option<usize>, sources: &[(String, Vec<u8>)]) -> Result<Vec<(String, String, String)>, ClientError> {
        let sources: Vec<serde_json::Value> = sources.iter().map(|(name, b)| json!({ "name": name, "data": base64_encode(b) })).collect();
        let v: serde_json::Value = self
            .agent
            .post(&format!("{}/api/iowork/device/make", self.base))
            .timeout(Duration::from_secs(295))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "commandId": command_id, "stepIndex": step_index, "sources": sources }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))?;
        let list = v["emails"].as_array().ok_or_else(|| ClientError::Network("IONEXA sent no emails".into()))?;
        Ok(list
            .iter()
            .filter_map(|e| Some((e["to"].as_str()?.to_string(), e["subject"].as_str().unwrap_or("").to_string(), e["body"].as_str()?.to_string())))
            .collect())
    }

    /// The person's words from this window's own field, with the names of what is in the
    /// folders they allowed. What comes back runs nothing: a plan arrives with the next poll
    /// and waits for the press here (`press` in its args).
    pub fn ask(&self, token: &str, words: &str, files: &[String]) -> Result<Asked, ClientError> {
        self.agent
            .post(&format!("{}/api/iowork/device/ask", self.base))
            .timeout(Duration::from_secs(290))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "words": words, "files": files }))
            .map_err(err)?
            .into_json()
            .map_err(|e| ClientError::Network(e.to_string()))
    }

    pub fn report(&self, token: &str, report: &Report) -> Result<(), ClientError> {
        self.agent
            .post(&format!("{}/api/iowork/device/result", self.base))
            .set("Authorization", &format!("Bearer {token}"))
            .send_json(json!({ "id": report.id, "status": report.status, "result": report.result }))
            .map_err(err)?;
        Ok(())
    }
}

/// Standard base64 (RFC 4648, with padding), for the files a made file is made from.
pub fn base64_encode(b: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Standard base64 (RFC 4648, with padding), as api/iowork/device/make sends
/// it — a few lines rather than a crate for the one place that reads it.
pub fn base64_decode(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = s.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if clean.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(clean.len() / 4 * 3);
    for chunk in clean.chunks(4) {
        let pad = chunk.iter().rev().take_while(|&&b| b == b'=').count();
        if pad > 2 {
            return None;
        }
        let mut n: u32 = 0;
        for (i, &b) in chunk.iter().enumerate() {
            let v = if i >= 4 - pad { 0 } else { val(b)? };
            n = (n << 6) | v;
        }
        out.push((n >> 16) as u8);
        if pad < 2 {
            out.push((n >> 8) as u8);
        }
        if pad < 1 {
            out.push(n as u8);
        }
    }
    Some(out)
}
