//! RULE 4 — NEVER KEYS, PASSWORDS, IDENTITIES. A permanent list that neither
//! the person nor the model can change: these are never read, listed, shown
//! or searched, even inside a folder the person allowed (their whole home,
//! say). Compared without letter case, because Windows and the default macOS
//! volume do not tell `.SSH` from `.ssh`.

/// Folder names that are refused wherever they appear in a path.
pub const DENIED_DIRS: &[&str] = &[
    ".ssh", ".gnupg", ".aws", ".azure", ".kube", "gcloud", ".docker",
    "keychains",                         // macOS Library/Keychains
    "credentials", "protect", "vault",   // Windows Microsoft\Credentials, \Protect, \Vault
    "1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "enpass",
    "google\u{0}chrome", "chromium", "bravesoftware", "firefox", "mozilla", "safari",
    "microsoft\u{0}edge", "opera software", "vivaldi",
    ".bitcoin", ".ethereum", ".electrum", "electrum", "exodus", "metamask", "wallets",
];

/// File names refused by their exact name (any case).
pub const DENIED_NAMES: &[&str] = &[
    ".npmrc", ".netrc", ".pgpass", ".git-credentials", ".pypirc", ".htpasswd",
    "wallet.dat", "login.keychain", "login.keychain-db", "cookies", "login data", "key4.db", "logins.json",
];

/// File-name prefixes refused (`.env`, `.env.local`, `id_rsa`, `id_rsa.pub` …).
pub const DENIED_PREFIXES: &[&str] = &[".env", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"];

/// File extensions refused.
pub const DENIED_EXTENSIONS: &[&str] = &["pem", "key", "p12", "pfx", "kdbx", "keychain", "gpg", "asc", "ovpn"];

fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// Why a path is refused, or None. Every component is checked, so a denied
/// folder anywhere in the path refuses everything under it.
pub fn denied(path: &std::path::Path) -> Option<&'static str> {
    let comps: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            std::path::Component::Normal(s) => Some(lower(&s.to_string_lossy())),
            _ => None,
        })
        .collect();
    // Two-word folders ("Google/Chrome", "Microsoft/Edge") are written with
    // a NUL between them above, so a folder merely named "Google" is fine.
    for (i, c) in comps.iter().enumerate() {
        if let Some(d) = DENIED_DIRS.iter().find(|d| !d.contains('\u{0}') && **d == c.as_str()) {
            return Some(d);
        }
        if i + 1 < comps.len() {
            let pair = format!("{}\u{0}{}", c, comps[i + 1]);
            if let Some(d) = DENIED_DIRS.iter().find(|d| **d == pair.as_str()) {
                return Some(d);
            }
        }
    }
    let name = comps.last()?;
    if let Some(d) = DENIED_NAMES.iter().find(|d| **d == name.as_str()) {
        return Some(d);
    }
    if let Some(d) = DENIED_PREFIXES.iter().find(|p| name.starts_with(**p)) {
        return Some(d);
    }
    if let Some(ext) = name.rsplit_once('.').map(|(_, e)| e) {
        if let Some(d) = DENIED_EXTENSIONS.iter().find(|d| **d == ext) {
            return Some(d);
        }
    }
    None
}
