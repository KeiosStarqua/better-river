//! Display-name sanitisation, duplicate-name refusal, and short member-ID tags
//! for names two or more current members share (ported from `ui/src/util`).

use river_core::room_state::member::MemberId;
use river_core::room_state::member_info::MemberInfoV1;
use river_core::room_state::ChatRoomStateV1;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};

pub(crate) const NAME_TAG_SEPARATOR: &str = " · ";
pub(crate) const MIN_TAG_LEN: usize = 4;
pub(crate) const MAX_TAG_LEN: usize = 13;
pub(crate) const UNNAMED: &str = "Unnamed";
pub(crate) const UNKNOWN_MEMBER: &str = "Unknown";
pub(crate) const EMOJI_REJECTION: &str = "Nicknames can't contain emoji";
pub(crate) const NAME_TAKEN_REFUSAL: &str = "Someone in this room already uses this name, or one \
     that looks the same. Choose a different name.";
pub(crate) const NAME_TAKEN_ON_JOIN: &str = "Someone in this room already uses your name; \
     others will see a short ID next to it. You can change your name in your \
     member info.";
pub(crate) const NAME_TAG_TOOLTIP: &str = "Start of this member's ID. Shown because \
     another member's name looks the same.";
pub(crate) const LOOKS_TAGGED_TOOLTIP: &str = "Start of this member's ID. Shown because \
     this name ends in something that looks like an ID.";

pub(crate) fn tag_tooltip(name: &str) -> &'static str {
    if looks_tagged(name) {
        LOOKS_TAGGED_TOOLTIP
    } else {
        NAME_TAG_TOOLTIP
    }
}

pub(crate) fn tag_reason(name: &str) -> &'static str {
    if looks_tagged(name) {
        "because this name ends in something that looks like an ID."
    } else {
        "because another member's name looks the same."
    }
}

pub(crate) fn tagged(name: &str, tag: Option<&str>) -> String {
    match tag {
        Some(tag) => format!("{name}{NAME_TAG_SEPARATOR}{tag}"),
        None => name.to_owned(),
    }
}

// ---------------------------------------------------------------------------
// Display-name sanitisation
// ---------------------------------------------------------------------------

fn is_format_control(c: char) -> bool {
    if c == '\u{200C}' || c == '\u{200D}' {
        return false;
    }
    matches!(u32::from(c),
        0x00AD
        | 0x0600..=0x0605
        | 0x061C
        | 0x06DD
        | 0x070F
        | 0x0890..=0x0891
        | 0x08E2
        | 0x180E
        | 0x200B..=0x200F
        | 0x202A..=0x202E
        | 0x2060..=0x2064
        | 0x2066..=0x206F
        | 0xFEFF
        | 0xFFF9..=0xFFFB
        | 0x110BD | 0x110CD
        | 0x13430..=0x1343F
        | 0x1BCA0..=0x1BCA3
        | 0x1D173..=0x1D17A
        | 0xE0001
        | 0xE0020..=0xE007F
    )
}

pub(crate) fn is_display_hidden(c: char) -> bool {
    if c.is_control() || is_format_control(c) {
        return true;
    }
    matches!(u32::from(c),
        0x00A9 | 0x00AE
        | 0x203C | 0x2049
        | 0x200B | 0x200E | 0x200F
        | 0x2028..=0x2029
        | 0x202A..=0x202E
        | 0x2060..=0x2064 | 0x2066..=0x206F
        | 0x2122 | 0x2139
        | 0x2190..=0x21FF
        | 0x2300..=0x23FF
        | 0x2460..=0x24FF
        | 0x25A0..=0x27BF
        | 0x2900..=0x297F
        | 0x2B00..=0x2BFF
        | 0x20D0..=0x20F0
        | 0x0488..=0x0489 | 0x1ABE | 0xA670..=0xA672
        | 0x3030 | 0x303D | 0x3297 | 0x3299
        | 0xFE00..=0xFE0F
        | 0xFEFF
        | 0x00AD | 0x061C | 0x180E | 0xFFF0..=0xFFFB
        | 0x115F | 0x1160 | 0x2800 | 0x3164 | 0xFFA0
        | 0x034F | 0x180B..=0x180D | 0x180F | 0x17B4..=0x17B5 | 0x2065
        | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A
        | 0x066D | 0x06DE | 0xA673
        | 0x10100..=0x101FC
        | 0xFFED..=0xFFEE
        | 0x1FB00..=0x1FBFF | 0x1CC00..=0x1CEBF
        | 0xE000..=0xF8FF
        | 0x1F000..=0x1FAFF
        | 0xE0000..=0xE0FFF
        | 0xF0000..=0xFFFFD
        | 0x100000..=0x10FFFD
    )
}

fn is_variation_selector_supplement(c: char) -> bool {
    matches!(u32::from(c), 0xE0100..=0xE01EF)
}

fn is_ideograph(c: char) -> bool {
    matches!(u32::from(c),
        0x3400..=0x4DBF | 0x4E00..=0x9FFF
        | 0xF900..=0xFAFF
        | 0x20000..=0x323AF
    )
}

fn selects_an_ideograph_variant(chars: &[char], i: usize) -> bool {
    i > 0 && chars.get(i - 1).copied().is_some_and(is_ideograph)
}

pub(crate) fn contains_hidden_chars(s: &str) -> bool {
    let chars: Vec<char> = s.chars().collect();
    chars.iter().enumerate().any(|(i, c)| {
        if is_variation_selector_supplement(*c) {
            return !selects_an_ideograph_variant(&chars, i);
        }
        is_display_hidden(*c)
    })
}

pub(crate) fn sanitize_display_name(raw: &str) -> String {
    let raw_chars: Vec<char> = raw.chars().collect();
    let stripped: Vec<char> = raw_chars
        .iter()
        .enumerate()
        .filter_map(|(i, &c)| {
            if is_variation_selector_supplement(c) {
                return selects_an_ideograph_variant(&raw_chars, i).then_some(c);
            }
            match (is_display_hidden(c), c.is_whitespace()) {
                (true, true) => Some(' '),
                (true, false) => None,
                (false, _) => Some(c),
            }
        })
        .collect();

    let is_joiner = |c: char| c == '\u{200C}' || c == '\u{200D}';
    let joins_letters =
        |c: Option<&char>| c.is_some_and(|c| !c.is_ascii() && !c.is_whitespace() && !is_joiner(*c));
    let kept: Vec<char> = stripped
        .iter()
        .enumerate()
        .filter(|(i, c)| {
            !is_joiner(**c)
                || (*i > 0
                    && joins_letters(stripped.get(i - 1))
                    && stripped
                        .get(i + 1)
                        .is_none_or(|n| joins_letters(Some(n)) || n.is_whitespace()))
        })
        .map(|(_, c)| *c)
        .collect();

    let looks_like_a_plain_space =
        |c: char| matches!(u32::from(c), 0x00A0 | 0x2000..=0x200A | 0x202F | 0x205F);
    let mut collapsed = String::with_capacity(kept.len());
    let mut last_was_space = false;
    for c in kept {
        let c = if looks_like_a_plain_space(c) { ' ' } else { c };
        let is_space = c == ' ';
        if !(is_space && last_was_space) {
            collapsed.push(c);
        }
        last_was_space = is_space;
    }

    let trimmed = collapsed.trim();
    if trimmed.is_empty() {
        UNNAMED.to_string()
    } else {
        trimmed.to_string()
    }
}

fn unseal_nickname(
    record: Option<&river_core::room_state::member_info::AuthorizedMemberInfo>,
    secrets: &HashMap<u32, [u8; 32]>,
) -> Option<String> {
    let sealed = &record?.member_info.preferred_nickname;
    river_core::ecies::unseal_bytes_with_secrets(sealed, secrets)
        .ok()
        .map(|bytes| String::from_utf8_lossy(&bytes).to_string())
}

/// The displayed name of a member (sanitised), or `None` when there is no
/// member_info record.
pub(crate) fn display_nickname(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    member_id: &MemberId,
) -> Option<String> {
    let record = state.member_info.canonical(*member_id);
    let Some(record) = record else {
        return None;
    };
    let sealed = &record.member_info.preferred_nickname;
    let raw = match river_core::ecies::unseal_bytes_with_secrets(sealed, secrets) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).to_string(),
        Err(_) => sealed.to_string_lossy(),
    };
    Some(sanitize_display_name(&raw))
}

/// The name the member chose, with its folds, or `None` for a placeholder.
fn chosen_name(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    id: &MemberId,
) -> Option<(String, NameFolds)> {
    let record = state.member_info.canonical(*id);
    let raw = unseal_nickname(record, secrets)?;
    let name = sanitize_display_name(&raw);
    if name == UNNAMED && fold_name(&raw)[0].is_none() {
        return None;
    }
    let folds = NameFolds::of(&name);
    folds.looks[0].is_some().then_some((name, folds))
}

// ---------------------------------------------------------------------------
// Confusable folds
// ---------------------------------------------------------------------------

fn strip_latin_accent(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'Ā' | 'Ă' | 'Ą' => 'A',
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => 'c',
        'Ç' | 'Ć' | 'Ĉ' | 'Ċ' | 'Č' => 'C',
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e',
        'È' | 'É' | 'Ê' | 'Ë' | 'Ē' | 'Ĕ' | 'Ė' | 'Ę' | 'Ě' => 'E',
        'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => 'i',
        'Ì' | 'Í' | 'Î' | 'Ï' | 'Ĩ' | 'Ī' | 'Ĭ' | 'Į' => 'I',
        'ñ' | 'ń' | 'ņ' | 'ň' => 'n',
        'Ñ' | 'Ń' | 'Ņ' | 'Ň' => 'N',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => 'o',
        'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ø' | 'Ō' | 'Ŏ' | 'Ő' => 'O',
        'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u',
        'Ù' | 'Ú' | 'Û' | 'Ü' | 'Ũ' | 'Ū' | 'Ŭ' | 'Ů' | 'Ű' | 'Ų' => 'U',
        'ý' | 'ÿ' | 'ŷ' => 'y',
        'Ý' | 'Ÿ' | 'Ŷ' => 'Y',
        'ß' => 's',
        'æ' => 'a',
        'Æ' => 'A',
        'œ' => 'o',
        'Œ' => 'O',
        other => other,
    }
}

fn is_combining_mark(c: char) -> bool {
    matches!(u32::from(c),
        0x0300..=0x036F | 0x0483..=0x0489 | 0x1AB0..=0x1AFF | 0x1DC0..=0x1DFF
        | 0x20D0..=0x20FF | 0xFE20..=0xFE2F | 0x0591..=0x05BD | 0x064B..=0x065F
    )
}

fn fold_homoglyph(c: char) -> char {
    match c {
        '\u{0410}' => 'A', '\u{0412}' => 'B', '\u{0415}' => 'E', '\u{041A}' => 'K',
        '\u{041C}' => 'M', '\u{041D}' => 'H', '\u{041E}' => 'O', '\u{0420}' => 'P',
        '\u{0421}' => 'C', '\u{0422}' => 'T', '\u{0423}' => 'Y', '\u{0425}' => 'X',
        '\u{0405}' => 'S', '\u{0406}' => 'I', '\u{0408}' => 'J', '\u{04AE}' => 'Y',
        '\u{04BA}' => 'H',
        '\u{0430}' => 'a', '\u{0435}' => 'e', '\u{043E}' => 'o', '\u{0440}' => 'p',
        '\u{0441}' => 'c', '\u{0443}' => 'y', '\u{0445}' => 'x', '\u{0455}' => 's',
        '\u{0456}' => 'i', '\u{0458}' => 'j', '\u{04BB}' => 'h', '\u{04CF}' => 'l',
        '\u{0501}' => 'd', '\u{0475}' => 'v',
        '\u{0391}' => 'A', '\u{0392}' => 'B', '\u{0395}' => 'E', '\u{0396}' => 'Z',
        '\u{0397}' => 'H', '\u{0399}' => 'I', '\u{039A}' => 'K', '\u{039C}' => 'M',
        '\u{039D}' => 'N', '\u{039F}' => 'O', '\u{03A1}' => 'P', '\u{03A4}' => 'T',
        '\u{03A5}' => 'Y', '\u{03A7}' => 'X',
        '\u{03BF}' => 'o', '\u{03C1}' => 'p', '\u{03BD}' => 'v',
        other => other,
    }
}

fn fold_ascii_confusable(c: char) -> char {
    match c {
        '0' => 'o',
        '5' | '$' => 's',
        '3' => 'e',
        '@' | '4' => 'a',
        '7' => 't',
        other => other,
    }
}

fn fold_bar_char(c: char) -> char {
    match c {
        'l' | 'I' | '1' | '|' | '!' => '1',
        other => other,
    }
}

fn fold_presentation_form(c: char) -> Option<char> {
    let u = u32::from(c);
    if (0xFF01..=0xFF5E).contains(&u) {
        return char::from_u32(u - 0xFEE0);
    }
    None
}

fn skeleton_with(name: &str, visual: bool) -> String {
    let mut out = String::with_capacity(name.len());
    for c in name.chars() {
        if is_display_hidden(c) {
            if c.is_whitespace() {
                out.push(' ');
            }
            continue;
        }
        if c == '\u{200C}' || c == '\u{200D}' {
            continue;
        }
        if let Some(a) = fold_presentation_form(c) {
            out.push(a);
            continue;
        }
        if is_combining_mark(c) {
            continue;
        }
        out.push(strip_latin_accent(c));
    }
    let out: String = out.chars().map(fold_homoglyph).collect();
    let out = if visual {
        out.chars()
            .map(fold_bar_char)
            .flat_map(char::to_lowercase)
            .collect::<String>()
    } else {
        out.to_lowercase().chars().map(fold_bar_char).collect::<String>()
    };
    let out: String = out
        .chars()
        .map(|c| {
            let folded = fold_homoglyph(c);
            if folded == c {
                c
            } else {
                fold_bar_char(folded)
            }
        })
        .collect();
    let mut out: String = out.chars().map(fold_ascii_confusable).collect();
    for (from, to) in [("rn", "m"), ("cl", "d"), ("vv", "w")] {
        if out.contains(from) {
            out = out.replace(from, to);
        }
    }
    let mut collapsed = String::with_capacity(out.len());
    let mut last_was_space = false;
    for c in out.chars() {
        let c = if c.is_whitespace() { ' ' } else { c };
        let is_space = c == ' ';
        if !(is_space && last_was_space) {
            collapsed.push(c);
        }
        last_was_space = is_space;
    }
    collapsed.trim().to_string()
}

pub(crate) fn visual_fold(name: &str) -> String {
    skeleton_with(name, true)
}

pub(crate) fn case_fold(name: &str) -> String {
    skeleton_with(name, false)
}

/// Both comparison folds with all spaces removed (matching `ui/`).
pub(crate) fn comparison_folds(name: &str) -> [String; 2] {
    [
        visual_fold(name).chars().filter(|c| *c != ' ').collect(),
        case_fold(name).chars().filter(|c| *c != ' ').collect(),
    ]
}

pub(crate) fn fold_name(name: &str) -> [Option<String>; 2] {
    comparison_folds(name).map(|f| (!f.is_empty()).then_some(f))
}

pub(crate) fn folds_collide(a: &[Option<String>; 2], b: &[Option<String>; 2]) -> bool {
    a[0].is_some() && b[0].is_some() && (a[0] == b[0] || (a[1].is_some() && a[1] == b[1]))
}

pub(crate) fn moderator_fold(name: &str) -> Option<String> {
    let folded: String = name
        .chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            '\u{0430}' => 'a',
            '\u{0435}' => 'e',
            '\u{043E}' => 'o',
            '\u{0440}' => 'p',
            '\u{0441}' => 'c',
            '\u{0445}' => 'x',
            '\u{0443}' => 'y',
            '\u{0456}' => 'i',
            '\u{0458}' => 'j',
            c => c,
        })
        .filter(|c| c.is_alphanumeric())
        .collect();
    (!folded.is_empty()).then_some(folded)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct NameFolds {
    pub looks: [Option<String>; 2],
    pub moderator: Option<String>,
}

impl NameFolds {
    pub fn of(name: &str) -> Self {
        NameFolds {
            looks: fold_name(name),
            moderator: moderator_fold(name),
        }
    }

    fn moderator_match(&self, other: &NameFolds) -> bool {
        self.moderator.is_some() && self.moderator == other.moderator
    }

    fn same_name(&self, other: &NameFolds) -> bool {
        self.moderator_match(other) || folds_collide(&self.looks, &other.looks)
    }

    fn takes(&self, current: Option<&NameFolds>, other: &NameFolds) -> bool {
        if self.moderator_match(other) {
            !current.is_some_and(|c| c.moderator_match(other))
        } else {
            self.same_name(other) && !current.is_some_and(|c| c.same_name(other))
        }
    }
}

pub(crate) fn name_refused<'a, K: Copy + Eq>(
    candidate: &NameFolds,
    me: Option<K>,
    members: impl Iterator<Item = (K, &'a NameFolds)> + Clone,
) -> bool {
    let current = members
        .clone()
        .find(|(id, _)| Some(*id) == me)
        .map(|(_, folds)| folds);
    members
        .filter(|(id, _)| Some(*id) != me)
        .any(|(_, other)| candidate.takes(current, other))
}

pub(crate) fn current_member_ids(state: &ChatRoomStateV1) -> Vec<MemberId> {
    let owner_id = state.configuration.configuration.owner_member_id;
    let mut seen: HashSet<MemberId> = HashSet::new();
    let mut ids = Vec::new();
    seen.insert(owner_id);
    ids.push(owner_id);
    for member in &state.members.members {
        let id = member.member.id();
        if seen.insert(id) {
            ids.push(id);
        }
    }
    for entry in &state.provisional.entries {
        let id = MemberId::from(&entry.provisional.member_vk);
        if seen.insert(id) {
            ids.push(id);
        }
    }
    ids
}

fn member_folds(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
) -> Vec<(MemberId, NameFolds)> {
    current_member_ids(state)
        .into_iter()
        .filter_map(|id| chosen_name(state, secrets, &id).map(|(_, folds)| (id, folds)))
        .collect()
}

/// Whether `candidate`, chosen by `me` (`None` before joining / a new
/// identity), is refused because another current member uses it.
pub(crate) fn name_refused_in_state(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    candidate: &str,
    me: Option<MemberId>,
) -> bool {
    let folds = member_folds(state, secrets);
    name_refused(
        &NameFolds::of(candidate),
        me,
        folds.iter().map(|(id, f)| (*id, f)),
    )
}

pub(crate) fn name_taken_by_another_in_state(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    candidate: &str,
    me: Option<MemberId>,
) -> bool {
    let mine = fold_name(candidate);
    mine[0].is_some()
        && member_folds(state, secrets).into_iter().any(|(id, folds)| {
            Some(id) != me && folds_collide(&mine, &folds.looks)
        })
}

// ---------------------------------------------------------------------------
// Member-ID tags
// ---------------------------------------------------------------------------

pub(crate) fn member_id_text(id: i64) -> String {
    const ALPHABET: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bytes = id.to_le_bytes();
    let mut out = String::with_capacity(13);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for b in bytes {
        acc = (acc << 8) | u32::from(b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(char::from(ALPHABET[((acc >> bits) & 31) as usize]));
        }
    }
    if bits > 0 {
        out.push(char::from(ALPHABET[((acc << (5 - bits)) & 31) as usize]));
    }
    out
}

fn is_invisible_in_tag(c: char) -> bool {
    matches!(u32::from(c),
        0x00AD | 0x034F | 0x061C | 0x180E
        | 0x200B..=0x200F
        | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x206F | 0xFEFF
        | 0x0300..=0x036F | 0x0483..=0x0489 | 0x1AB0..=0x1AFF | 0x1DC0..=0x1DFF
        | 0x20D0..=0x20FF | 0xFE00..=0xFE0F | 0xFE20..=0xFE2F | 0xE0100..=0xE01EF
    )
}

pub(crate) fn looks_tagged(name: &str) -> bool {
    let name: String = name.chars().filter(|&c| !is_invisible_in_tag(c)).collect();
    let name = name.trim_end();
    let tag_char = |c: char| {
        c.is_ascii_uppercase() || c.is_ascii_digit() || (!c.is_ascii() && c.is_uppercase())
    };
    let body = name.trim_end_matches(tag_char);
    let tag_len = name[body.len()..].chars().count();
    let name_char = |c: char| c.is_uppercase() || c.is_lowercase() || c.is_ascii_digit();
    let separator = &body[body.trim_end_matches(|c: char| !name_char(c)).len()..];
    (MIN_TAG_LEN..=MAX_TAG_LEN).contains(&tag_len)
        && separator
            .chars()
            .any(|c| !c.is_alphabetic() && !c.is_ascii_digit() && !c.is_whitespace())
}

fn unique_prefix_len(texts: &[Vec<char>]) -> usize {
    let longest = texts.iter().map(Vec::len).max().unwrap_or(0);
    let mut len = MIN_TAG_LEN.min(longest);
    while len < longest {
        let mut prefixes = HashSet::new();
        if texts
            .iter()
            .all(|t| prefixes.insert(&t[..len.min(t.len())]))
        {
            break;
        }
        len += 1;
    }
    len
}

fn group_of(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}

fn union_groups(parent: &mut [usize], a: usize, b: usize) {
    let (a, b) = (group_of(parent, a), group_of(parent, b));
    if a != b {
        parent[a.max(b)] = a.min(b);
    }
}

pub(crate) fn name_tags(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
) -> HashMap<MemberId, String> {
    let mut ids: Vec<MemberId> = Vec::new();
    let mut parent: Vec<usize> = Vec::new();
    let mut forced: Vec<bool> = Vec::new();
    let mut seen: HashSet<MemberId> = HashSet::new();
    let mut first: [HashMap<String, usize>; 2] = [HashMap::new(), HashMap::new()];
    for id in current_member_ids(state) {
        if !seen.insert(id) {
            continue;
        }
        let Some((name, folds)) = chosen_name(state, secrets, &id) else {
            continue;
        };
        if folds.looks[0].is_none() {
            continue;
        }
        let at = ids.len();
        ids.push(id);
        parent.push(at);
        forced.push(looks_tagged(&name));
        for (by_fold, fold) in first.iter_mut().zip(folds.looks) {
            let Some(fold) = fold else { continue };
            match by_fold.entry(fold) {
                Entry::Occupied(e) => union_groups(&mut parent, *e.get(), at),
                Entry::Vacant(e) => {
                    e.insert(at);
                }
            }
        }
    }
    let mut groups: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..ids.len() {
        let root = group_of(&mut parent, i);
        groups.entry(root).or_default().push(i);
    }
    let mut tags = HashMap::new();
    for members in groups
        .values()
        .filter(|g| g.len() > 1 || g.iter().any(|&i| forced[i]))
    {
        let texts: Vec<Vec<char>> = members
            .iter()
            .map(|&i| member_id_text(ids[i].0 .0).chars().collect())
            .collect();
        let len = unique_prefix_len(&texts);
        for (&i, text) in members.iter().zip(&texts) {
            tags.insert(ids[i], text.iter().take(len).collect());
        }
    }
    tags
}

pub(crate) fn is_placeholder_display_name(name: &str) -> bool {
    name == UNKNOWN_MEMBER || name == UNNAMED || name.starts_with("[Encrypted:")
}

#[cfg(all(test, target_arch = "wasm32"))]
mod tests {
    use super::*;

    #[test]
    fn folds_collide_on_case_lookalike_and_space_variants() {
        for other in ["ravon", "RAVON", "Rav0n", "Rаvon", "Rávon", "Ra von"] {
            assert!(
                folds_collide(&fold_name("Ravon"), &fold_name(other)),
                "{other:?}"
            );
        }
        assert!(!folds_collide(&fold_name("Ilan"), &fold_name("Lian")));
    }

    #[test]
    fn refusal_allows_keeping_or_own_name() {
        assert!(name_refused(
            &NameFolds::of("Bob"),
            None,
            [(1u32, &NameFolds::of("bob"))].into_iter()
        ));
        assert!(!name_refused(
            &NameFolds::of("Bob"),
            Some(1),
            [(1u32, &NameFolds::of("Bob"))].into_iter()
        ));
        assert!(name_refused(
            &NameFolds::of("B0b"),
            None,
            [(1u32, &NameFolds::of("Bob"))].into_iter()
        ));
        assert!(name_refused(
            &NameFolds::of("B.o.b"),
            None,
            [(1u32, &NameFolds::of("Bob"))].into_iter()
        ));
        assert!(!name_refused(
            &NameFolds::of("Bob 2"),
            None,
            [(1u32, &NameFolds::of("Bob"))].into_iter()
        ));
    }

    #[test]
    fn tags_colliding_members_with_unique_prefixes() {
        assert_eq!(member_id_text(0), "AAAAAAAAAAAAA");
        assert_eq!(member_id_text(1), "AEAAAAAAAAAAA");
        assert!(looks_tagged("Ravon · Q7AB"));
        assert!(looks_tagged("Bob-2024"));
        assert!(!looks_tagged("Ravon Q7AB"));
        assert!(!looks_tagged("Col·lectiu"));
    }
}
