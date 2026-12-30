//! WAKE WORD: hearing «Hey <name>» with the browser closed (the owner,
//! 2026-12-29/30: «να ακούει πάντα, λέξη αφύπνισης μέσα στο IOWork»).
//!
//! The microphone and the speech-to-text live in the desktop app and are the
//! Mac's own (SFSpeechRecognizer, on-device) — that half runs only on the
//! person's machine (the `iowork_desktop` crate, macOS-only, not built here).
//! THIS file is the pure half: given a transcript the recogniser produced,
//! decide whether the assistant was called and return what was said after the
//! name. It mirrors `src/lib/assistant/decide.ts` (`heardName`) so the app
//! with the page closed wakes on exactly what the page wakes on, and it is
//! tested here with `cargo test` — no microphone needed.
//!
//! Nothing here records, stores or sends audio: it only reads a string the
//! recogniser already made and answers yes/no plus the remainder.

/// The small words allowed before the name: "hey Ionexa", «έι Ιόνεξα».
const WAKE_LEADS: &[&str] = &["hey", "hi", "ok", "okay", "ei", "e", "eia", "geia"];

/// Lower-case, drop combining accents, and map Greek letters to the Latin
/// sounds a recogniser of the other language tends to hear — so a Greek name
/// heard by an English recogniser (and the reverse) still matches. A compact
/// port of decide.ts `plain` + `latin`.
fn fold(text: &str) -> String {
    let lowered = text.to_lowercase();
    let mut out = String::new();
    for ch in lowered.chars() {
        let mapped = match ch {
            'α' => "a", 'β' => "v", 'γ' => "g", 'δ' => "d", 'ε' => "e", 'ζ' => "z",
            'η' => "i", 'θ' => "th", 'ι' => "i", 'κ' => "k", 'λ' => "l", 'μ' => "m",
            'ν' => "n", 'ξ' => "x", 'ο' => "o", 'π' => "p", 'ρ' => "r", 'σ' | 'ς' => "s",
            'τ' => "t", 'υ' => "i", 'φ' => "f", 'χ' => "ch", 'ψ' => "ps", 'ω' => "o",
            'ά' => "a", 'έ' => "e", 'ή' => "i", 'ί' => "i", 'ό' => "o", 'ύ' => "i", 'ώ' => "o", 'ϊ' => "i", 'ϋ' => "i",
            _ => {
                if ch.is_alphanumeric() { out.push(ch); } else { out.push(' '); }
                continue;
            }
        };
        out.push_str(mapped);
    }
    // the spellings a recogniser and people use for the same sounds (decide.ts latin)
    out.replace("ks", "x").replace("ou", "u").replace('y', "i").replace('h', "")
}

fn words(text: &str) -> Vec<String> {
    fold(text).split_whitespace().map(|w| w.to_string()).collect()
}

/// Was the assistant called in this transcript? Returns `Some(rest)` with
/// whatever was said after the name (possibly empty), or `None` when it was
/// not called. The name may be one or more words; up to two lead words
/// ("hey", «έι») may come before it.
pub fn heard_name(transcript: &str, name: &str) -> Option<String> {
    let want = words(name);
    if want.is_empty() {
        return None;
    }
    let said = words(transcript);
    if said.len() < want.len() {
        return None;
    }
    let max_start = 2usize.min(said.len().saturating_sub(want.len()));
    for start in 0..=max_start {
        if !said[..start].iter().all(|w| WAKE_LEADS.contains(&w.as_str())) {
            continue;
        }
        if (0..want.len()).all(|i| said[start + i] == want[i]) {
            return Some(said[start + want.len()..].join(" "));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_english_wake() {
        assert_eq!(heard_name("Hey Ionexa, open notes", "Ionexa").as_deref(), Some("open notes"));
    }

    #[test]
    fn greek_name_english_ears() {
        // «Ιόνεξα» heard as "ionexa" still wakes the Latin name.
        assert_eq!(heard_name("έι Ιόνεξα τι ώρα είναι", "Ionexa").is_some(), true);
    }

    #[test]
    fn name_alone_wakes_with_empty_rest() {
        assert_eq!(heard_name("Ionexa", "Ionexa").as_deref(), Some(""));
    }

    #[test]
    fn a_mention_in_the_middle_does_not_wake() {
        assert_eq!(heard_name("I told Ionexa yesterday", "Ionexa"), None);
    }

    #[test]
    fn a_two_word_name_must_be_whole() {
        assert_eq!(heard_name("hey mister", "Mister Fox"), None);
        assert_eq!(heard_name("hey mister fox stop", "Mister Fox").as_deref(), Some("stop"));
    }

    #[test]
    fn a_custom_name_wakes_and_keeps_the_command() {
        assert_eq!(heard_name("Μαξ άνοιξε το Safari", "Max").is_some(), true);
    }

    #[test]
    fn an_empty_name_never_wakes() {
        assert_eq!(heard_name("anything at all", ""), None);
    }
}
