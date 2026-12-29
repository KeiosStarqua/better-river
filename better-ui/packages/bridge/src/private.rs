//! Client-side River helpers: private-room sealing, member ids, friendlier errors.
//! Mirrors `cli/src/private_room.rs` / `ui/src/util/ecies.rs`.

use ed25519_dalek::{SigningKey, VerifyingKey};
use river_core::ecies::{encrypt_with_symmetric_key, seal_bytes};
use river_core::room_state::content::{
    ActionContentV1, ReplyContentV1, TextContentV1, CONTENT_TYPE_REPLY, REPLY_CONTENT_VERSION,
};
use river_core::room_state::member::MemberId;
use river_core::room_state::member_info::PLACEHOLDER_NICKNAME;
use river_core::room_state::message::{MessageId, RoomMessageBody};
use river_core::room_state::privacy::{PrivacyMode, SealedBytes};
use river_core::room_state::{ChatRoomParametersV1, ChatRoomStateV1};
use std::collections::HashMap;

pub fn author_member_id(sk: &SigningKey) -> MemberId {
    MemberId::from(&sk.verifying_key())
}

pub fn room_key(owner_vk: &VerifyingKey) -> [u8; 32] {
    owner_vk.to_bytes()
}

/// All secrets this client can read for a private room (owner-signed blobs first,
/// invitation-carried secrets as fallback).
pub fn collect_secrets_for_room(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
) -> HashMap<u32, [u8; 32]> {
    // Also keep old room secrets readable after a private -> public switch so
    // previously encrypted messages still decrypt for members who hold them.
    let mut secrets: HashMap<u32, [u8; 32]> = HashMap::new();
    for (version, secret) in
        river_core::pq_secrets::secrets_for_member(self_sk, owner_vk, &state.secrets)
    {
        secrets.insert(version, secret);
    }
    for (&version, secret) in invitation_secrets {
        secrets.entry(version).or_insert(*secret);
    }
    secrets
}

fn current_secret_from_state(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
) -> Option<([u8; 32], u32)> {
    let version = state.secrets.current_version;
    let mut secrets = river_core::pq_secrets::secrets_for_member(self_sk, owner_vk, &state.secrets);
    secrets.remove(&version).map(|secret| (secret, version))
}

pub fn seal_invitee_nickname(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
    preferred_nickname: &str,
) -> Option<SealedBytes> {
    if state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        return Some(SealedBytes::public(preferred_nickname.as_bytes().to_vec()));
    }
    let current = current_secret_from_state(state, owner_vk, self_sk).or_else(|| {
        let version = state.secrets.current_version;
        invitation_secrets
            .get(&version)
            .map(|secret| (*secret, version))
    });
    if let Some((secret, version)) = current {
        return Some(seal_bytes(preferred_nickname.as_bytes(), &secret, version));
    }
    let (version, secret) =
        river_core::pq_secrets::held_secrets(self_sk, owner_vk, &state.secrets, invitation_secrets)
            .into_iter()
            .max_by_key(|(version, _)| *version)?;
    Some(seal_bytes(
        PLACEHOLDER_NICKNAME.as_bytes(),
        &secret,
        version,
    ))
}

pub fn seal_field_for_room(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    plaintext: &[u8],
) -> Result<SealedBytes, String> {
    if state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        return Ok(SealedBytes::public(plaintext.to_vec()));
    }
    let version = state.secrets.current_version;
    let secret = secrets.get(&version).ok_or_else(|| {
        format!(
            "Private room secret v{version} is not available yet, so this value cannot be sealed."
        )
    })?;
    Ok(seal_bytes(plaintext, secret, version))
}

fn resolve_current_secret(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
) -> Result<([u8; 32], u32), String> {
    let version = state.secrets.current_version;
    let secrets = collect_secrets_for_room(state, owner_vk, self_sk, invitation_secrets);
    let secret = secrets.get(&version).copied().ok_or_else(|| {
        format!(
            "private room: no secret available for the current version (v{version}). \
             The room owner must share the current room secret with this member."
        )
    })?;
    Ok((secret, version))
}

fn guard_message_size(
    state: &ChatRoomStateV1,
    content: RoomMessageBody,
) -> Result<RoomMessageBody, String> {
    let max = state.configuration.configuration.max_message_size;
    let len = content.content_len();
    if len > max {
        return Err(format!(
            "message too large: {len} encoded bytes exceeds the room's max_message_size of {max} bytes."
        ));
    }
    Ok(content)
}

pub fn build_message_body(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
    text: String,
) -> Result<RoomMessageBody, String> {
    let content = if state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        RoomMessageBody::public(text)
    } else {
        let (secret, version) =
            resolve_current_secret(state, owner_vk, self_sk, invitation_secrets)?;
        let content_bytes = TextContentV1::new(text).encode();
        let (ciphertext, nonce) = encrypt_with_symmetric_key(&secret, &content_bytes);
        RoomMessageBody::private_text(ciphertext, nonce, version)
    };
    guard_message_size(state, content)
}

pub fn build_action_body(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
    action: ActionContentV1,
) -> Result<RoomMessageBody, String> {
    let content = if state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        use river_core::room_state::content::{ACTION_CONTENT_VERSION, CONTENT_TYPE_ACTION};
        RoomMessageBody::public_raw(CONTENT_TYPE_ACTION, ACTION_CONTENT_VERSION, action.encode())
    } else {
        let (secret, version) =
            resolve_current_secret(state, owner_vk, self_sk, invitation_secrets)?;
        let content_bytes = action.encode();
        let (ciphertext, nonce) = encrypt_with_symmetric_key(&secret, &content_bytes);
        RoomMessageBody::private_action(ciphertext, nonce, version)
    };
    guard_message_size(state, content)
}

pub fn build_reply_body(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
    text: String,
    target_message_id: MessageId,
    target_author_name: String,
    target_content_preview: String,
) -> Result<RoomMessageBody, String> {
    let content = if state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        RoomMessageBody::reply(
            text,
            target_message_id,
            target_author_name,
            target_content_preview,
        )
    } else {
        let (secret, version) =
            resolve_current_secret(state, owner_vk, self_sk, invitation_secrets)?;
        let reply = ReplyContentV1::new(
            text,
            target_message_id,
            target_author_name,
            target_content_preview,
        );
        let content_bytes = reply.encode();
        let (ciphertext, nonce) = encrypt_with_symmetric_key(&secret, &content_bytes);
        RoomMessageBody::private(
            CONTENT_TYPE_REPLY,
            REPLY_CONTENT_VERSION,
            ciphertext,
            nonce,
            version,
        )
    };
    guard_message_size(state, content)
}

/// Resolve bare `@nickname` mentions against current members (public names only).
pub fn resolve_outgoing_mentions(room_state: &ChatRoomStateV1, text: &str) -> String {
    let mut by_name: HashMap<String, Option<(MemberId, String)>> = HashMap::new();
    let present = room_state.members.members_by_member_id();
    let owner_id = room_state.configuration.configuration.owner_member_id;
    for info in &room_state.member_info.member_info {
        let id = info.member_info.member_id;
        if id != owner_id && !present.contains_key(&id) {
            continue;
        }
        if let Some(bytes) = info.member_info.preferred_nickname.as_public_bytes() {
            let name = String::from_utf8_lossy(bytes).to_string();
            by_name
                .entry(name.to_lowercase())
                .and_modify(|e| {
                    if let Some((eid, _)) = e {
                        if *eid != id {
                            *e = None;
                        }
                    }
                })
                .or_insert(Some((id, name)));
        }
    }
    river_core::mention::resolve_typed_mentions(text, |name| {
        by_name.get(&name.to_lowercase()).cloned().flatten()
    })
}

pub fn refuse_banned_sender(
    room_state: &ChatRoomStateV1,
    room_owner_key: &VerifyingKey,
    sender_vk: &VerifyingKey,
) -> Result<(), String> {
    let params = ChatRoomParametersV1 {
        owner: *room_owner_key,
    };
    let banned = room_state.members.banned_member_ids(
        &room_state.ban_evidence,
        &room_state.bans,
        &room_state.member_info,
        &params,
    );
    if banned.contains(&MemberId::from(sender_vk)) {
        return Err("You are banned from this room, so the room would drop this message.".into());
    }
    Ok(())
}

pub fn refuse_if_dropped(
    room_state: &ChatRoomStateV1,
    message_id: &MessageId,
) -> Result<(), String> {
    if room_state
        .recent_messages
        .messages
        .iter()
        .any(|m| m.id() == *message_id)
    {
        Ok(())
    } else {
        Err("The room would drop this message (applying it locally removed it), so it was not sent.".into())
    }
}

pub fn room_has_member_key(
    room_state: &ChatRoomStateV1,
    room_owner_key: &VerifyingKey,
    candidate: &VerifyingKey,
) -> bool {
    candidate == room_owner_key
        || room_state
            .members
            .members
            .iter()
            .any(|m| m.member.member_vk == *candidate)
}

pub fn authorize_send(
    room_state: &ChatRoomStateV1,
    room_owner_key: &VerifyingKey,
    sender_vk: &VerifyingKey,
    rejoin_members_delta: bool,
) -> Result<(), String> {
    refuse_banned_sender(room_state, room_owner_key, sender_vk)?;
    if room_has_member_key(room_state, room_owner_key, sender_vk) || rejoin_members_delta {
        return Ok(());
    }
    if room_state
        .provisional
        .entries
        .iter()
        .any(|e| e.provisional.member_vk == *sender_vk)
    {
        return Ok(());
    }
    Err("Signing key is not a current member of this room and no stored membership credentials were found for automatic rejoin.".into())
}

/// Current wall-clock time in whole milliseconds.
pub fn now_signed() -> river_core::SignedTime {
    let ms = js_sys::Date::now();
    let ms = if ms.is_finite() && ms > 0.0 {
        ms as u64
    } else {
        0
    };
    river_core::SignedTime::new(ms / 1000, ((ms % 1000) * 1_000_000) as u32)
        .unwrap_or(river_core::SignedTime::UNIX_EPOCH)
}

const SEND_FUTURE_CAP_SECS: u64 = 120;

pub fn newest_message_time(
    state: &ChatRoomStateV1,
    now: river_core::SignedTime,
) -> Option<river_core::SignedTime> {
    let cap = river_core::SignedTime::new(now.secs() + SEND_FUTURE_CAP_SECS, now.nanos());
    state
        .recent_messages
        .messages
        .iter()
        .map(|m| m.message.time)
        .filter(|t| match cap {
            Some(cap) => *t <= cap,
            None => true,
        })
        .max()
}

pub fn send_time(
    now: river_core::SignedTime,
    newest: Option<river_core::SignedTime>,
) -> river_core::SignedTime {
    let Some(newest) = newest else {
        return now;
    };
    let cap_secs = now.secs().saturating_add(SEND_FUTURE_CAP_SECS);
    let cap = river_core::SignedTime::new(cap_secs, now.nanos()).unwrap_or(now);
    if newest > cap {
        return now;
    }
    let after = river_core::SignedTime::new(newest.secs(), newest.nanos())
        .and_then(|t| t.checked_add(std::time::Duration::from_millis(1)))
        .unwrap_or(cap);
    if after <= now {
        now
    } else {
        after.min(cap)
    }
}

pub fn new_message(
    room_state: &ChatRoomStateV1,
    room_owner_key: &VerifyingKey,
    signing_key: &SigningKey,
    content: RoomMessageBody,
) -> river_core::room_state::message::MessageV1 {
    let now = now_signed();
    river_core::room_state::message::MessageV1 {
        room_owner: MemberId::from(*room_owner_key),
        author: author_member_id(signing_key),
        content,
        time: send_time(now, newest_message_time(room_state, now)),
    }
}

pub fn seal_invitee_nickname_with_room_secrets(
    state: &ChatRoomStateV1,
    owner_vk: &VerifyingKey,
    self_sk: &SigningKey,
    invitation_secrets: &HashMap<u32, [u8; 32]>,
    nickname: &str,
) -> Option<SealedBytes> {
    seal_invitee_nickname(state, owner_vk, self_sk, invitation_secrets, nickname)
}
