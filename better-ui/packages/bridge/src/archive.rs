//! "Look for rooms from older versions": probes archived chat-delegate
//! generations and offers older identities for rooms the current delegate
//! already holds.

use super::*;
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use serde_json::{json, Value};

const OLDEST_STARTUP_GENERATION_HEX: &str =
    "d39166581bb0a449ab02f4f0206de646df67c14c4f24aded4ec637d9aff016f7";
const KNOWN_DEAD: [&str; 4] = [
    "1da41b5e49067bce3804a52ea7b1b7bbdffd326a4c734e00a946ed23ec41dab6",
    "0ed1d5ba6d50bfe5d3f4b4698fc07eba6f2d5a91d06b45a84a7501b13c32f697",
    "3a4de0aca4a094e1df9a6e0ab623724e836d4e77b53d083654741b88a44bbe19",
    "0f7e89d3dc05585816092e195382bedaa7aaf02cc3d759b9763470dd4b9b19eb",
];
const ARCHIVE_RECORD_KEY: &[u8] = b"__better_river_archived_generations__";

#[derive(Clone, Default)]
pub(crate) struct ArchiveUiState {
    pub(crate) status: &'static str,
    pub(crate) error: Option<String>,
    pub(crate) offers: Vec<Value>,
}

fn hex32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(out)
}

#[derive(Clone)]
struct RegistryEntry {
    key: [u8; 32],
    hash: [u8; 32],
}

fn registry() -> Vec<RegistryEntry> {
    let text = include_str!("../../../../legacy_delegates.toml");
    let mut out = Vec::new();
    let mut current_key: Option<String> = None;
    let mut current_hash: Option<String> = None;
    let flush = |out: &mut Vec<RegistryEntry>, key: &mut Option<String>, hash: &mut Option<String>| {
        if let (Some(k), Some(h)) = (key.take(), hash.take()) {
            if let (Some(kb), Some(hb)) = (hex32(&k), hex32(&h)) {
                out.push(RegistryEntry { key: kb, hash: hb });
            }
        } else {
            *key = None;
            *hash = None;
        }
    };
    for line in text.lines() {
        let line = line.trim();
        if line == "[[entry]]" {
            flush(&mut out, &mut current_key, &mut current_hash);
            continue;
        }
        if let Some(rest) = line.strip_prefix("delegate_key") {
            if let Some(start) = rest.find('"') {
                if let Some(end) = rest[start + 1..].find('"') {
                    current_key = Some(rest[start + 1..start + 1 + end].to_string());
                }
            }
        } else if let Some(rest) = line.strip_prefix("code_hash") {
            if let Some(start) = rest.find('"') {
                if let Some(end) = rest[start + 1..].find('"') {
                    current_hash = Some(rest[start + 1..start + 1 + end].to_string());
                }
            }
        }
    }
    flush(&mut out, &mut current_key, &mut current_hash);
    out
}

fn archived_entries() -> Vec<RegistryEntry> {
    let all = registry();
    let boundary = all
        .iter()
        .position(|e| hex32(OLDEST_STARTUP_GENERATION_HEX) == Some(e.key))
        .unwrap_or(0);
    all.into_iter()
        .take(boundary)
        .filter(|e| {
            let hx: String = e.key.iter().map(|b| format!("{b:02x}")).collect();
            !KNOWN_DEAD.contains(&hx.as_str())
        })
        .collect()
}

async fn legacy_request(
    entry: &RegistryEntry,
    request: ChatDelegateRequestMsg,
    timeout_ms: i32,
) -> Result<ChatDelegateResponseMsg, String> {
    let delegate_key = DelegateKey::new(entry.key, CodeHash::new(entry.hash));
    let payload = to_cbor(&request);
    let app_msg = ApplicationMessage::new(payload);
    let delegate_request = DelegateRequest::ApplicationMessages {
        key: delegate_key,
        params: Parameters::from(Vec::<u8>::new()),
        inbound: vec![InboundDelegateMsg::ApplicationMessage(app_msg)],
    };
    let (tx, rx) = oneshot::channel();
    PENDING_LEGACY_DELEGATE.with(|m| m.borrow_mut().insert(entry.key.to_vec(), tx));
    if let Err(e) = send_request(ClientRequest::DelegateOp(delegate_request)).await {
        PENDING_LEGACY_DELEGATE.with(|m| m.borrow_mut().remove(&entry.key[..]));
        return Err(e);
    }
    match wait_timeout(rx, timeout_ms).await {
        Some(Ok(resp)) => Ok(resp),
        Some(Err(_)) => Err("legacy request cancelled".into()),
        None => {
            PENDING_LEGACY_DELEGATE.with(|m| m.borrow_mut().remove(&entry.key[..]));
            Err("legacy delegate did not answer".into())
        }
    }
}

fn decode_old_record(bytes: &[u8]) -> Option<RoomRecord> {
    if let Ok(RoomSlotWire::Present(record)) = from_cbor::<RoomSlotWire>(bytes) {
        return Some(*record);
    }
    if let Ok(stored_rooms::StoredRoomSlot::Present(stored)) =
        stored_rooms::decode_room_slot(bytes)
    {
        let mut record = RoomRecord {
            owner_vk: stored.owner_vk,
            room_state: stored.room_state,
            self_sk: stored.self_sk,
            self_vk: stored.self_vk,
            contract_key: stored.contract_key,
            last_read_message_id: stored.last_read_message_id,
            self_authorized_member: stored.self_authorized_member,
            invite_chain: stored.invite_chain,
            self_member_info: stored.self_member_info,
            self_nickname: stored.self_nickname,
            previous_contract_key: None,
            rekey_merge: Default::default(),
            own_purges: Default::default(),
            invitation_secrets: stored.invitation_secrets,
            topic: String::new(),
            pinned: false,
        };
        initialize_last_read(&mut record);
        return Some(record);
    }
    None
}

#[derive(Deserialize)]
struct LegacyRoomsBlob {
    map: HashMap<VerifyingKey, RoomRecord>,
    #[serde(default)]
    removed_rooms: HashSet<VerifyingKey>,
}

async fn probe_one(entry: RegistryEntry) -> Option<Vec<RoomRecord>> {
    let Ok(ChatDelegateResponseMsg::ListResponse { keys }) =
        legacy_request(&entry, ChatDelegateRequestMsg::ListRequest, 2500).await
    else {
        return None;
    };
    let mut rooms = Vec::new();
    let mut asked_blob = false;
    for key in keys {
        let kb = key.as_bytes();
        if kb == b"rooms_data" {
            asked_blob = true;
        }
        if stored_rooms::parse_room_storage_key(kb).is_none() {
            continue;
        }
        let Ok(ChatDelegateResponseMsg::GetResponse { value: Some(bytes), .. }) = legacy_request(
            &entry,
            ChatDelegateRequestMsg::GetRequest { key: key.clone() },
            2500,
        )
        .await
        else {
            continue;
        };
        if let Some(record) = decode_old_record(&bytes) {
            rooms.push(record);
        }
    }
    if !asked_blob {
        if let Ok(ChatDelegateResponseMsg::GetResponse { value: Some(bytes), .. }) = legacy_request(
            &entry,
            ChatDelegateRequestMsg::GetRequest {
                key: ChatDelegateKey::new(b"rooms_data".to_vec()),
            },
            2500,
        )
        .await
        {
            if let Ok(blob) = ciborium::de::from_reader::<LegacyRoomsBlob, _>(&bytes[..]) {
                for (owner, record) in blob.map {
                    if !blob.removed_rooms.contains(&owner) {
                        rooms.push(record);
                    }
                }
            }
        }
    }
    Some(rooms)
}

fn display_name_of(room: &RoomRecord) -> String {
    if let Some(name) = room.self_nickname.as_ref().filter(|s| !s.trim().is_empty()) {
        return name.clone();
    }
    if let Some(vk) = room.self_vk() {
        if let Some(name) = nickname_display(&room.room_state, &room.secrets(), &MemberId::from(&vk)) {
            if !name.trim().is_empty() {
                return name;
            }
        }
        return nickname::generate_default_nickname(&vk);
    }
    "Member".to_string()
}

fn current_name_of(room: &RoomRecord) -> Option<String> {
    let vk = room.self_vk()?;
    if let Some(name) = room.self_nickname.as_ref().filter(|s| !s.trim().is_empty()) {
        return Some(name.clone());
    }
    nickname_display(&room.room_state, &room.secrets(), &MemberId::from(&vk))
}

fn archive_record_marker() -> [u8; 32] {
    *blake3::hash(b"better-river-archive").as_bytes()
}

async fn mark_checked() {
    let blob = to_cbor(&json!({"checkedAtMs": now_millis() as u64}));
    let _ = delegate_update(ARCHIVE_RECORD_KEY, 4, |_| Ok(Some(blob.clone()))).await;
    let _ = archive_record_marker();
}

pub(crate) async fn auto_look() {
    let has_rooms = STATE.with(|s| !s.borrow().rooms.is_empty());
    if has_rooms {
        return;
    }
    let _ = look_inner(false).await;
}

pub(crate) async fn look_inner(_forced: bool) -> Result<(), String> {
    let already = STATE.with(|s| s.borrow().archive.status == "looking");
    if already {
        return Ok(());
    }
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.archive.status = "looking";
        st.archive.error = None;
    });
    notify_change();
    let entries = archived_entries();
    let probes = entries.into_iter().map(probe_one);
    let results = futures::future::join_all(probes).await;
    let mut all_rooms: Vec<RoomRecord> = Vec::new();
    let mut any_answer = false;
    for result in results {
        if let Some(mut rooms) = result {
            any_answer = true;
            all_rooms.append(&mut rooms);
        }
    }
    let mut seen_room_identity: HashSet<(String, Option<String>)> = HashSet::new();
    all_rooms.retain(|room| {
        let identity = room.self_vk().map(|vk| member_id_string(&MemberId::from(&vk)));
        seen_room_identity.insert((room_id_of(&room.owner_vk), identity))
    });
    let mut new_rooms: Vec<VerifyingKey> = Vec::new();
    let mut offers = STATE.with(|s| s.borrow().archive.offers.clone());
    let mut added_any = false;
    for old in all_rooms {
        let owner_bytes = old.owner_vk.to_bytes();
        let existing = STATE.with(|s| s.borrow().rooms.get(&owner_bytes).cloned());
        let old_vk = old.self_vk();
        match existing {
            Some(current) => {
                if current.self_vk() == old_vk || old_vk.is_none() {
                    continue;
                }
                let old_vk = old_vk.unwrap();
                let identity_id = member_id_string(&MemberId::from(&old_vk));
                let room_id = room_id_of(&old.owner_vk);
                let already_offer = offers.iter().any(|o| {
                    o.get("roomId").and_then(Value::as_str) == Some(room_id.as_str())
                        && o.get("identityId").and_then(Value::as_str) == Some(identity_id.as_str())
                });
                if already_offer {
                    continue;
                }
                let old_copy = identity::identity_copy(&old);
                STATE.with(|s| {
                    let mut st = s.borrow_mut();
                    let list = st.kept.entry(owner_bytes).or_default();
                    list.retain(|r| r.self_vk() != Some(old_vk));
                    list.push(old_copy);
                });
                let old_name = display_name_of(&old);
                let current_name = current_name_of(&current);
                let room_name = {
                    let secrets = current.secrets();
                    river_core::ecies::unseal_bytes_with_secrets(
                        &current.room_state.configuration.configuration.display.name,
                        &secrets,
                    )
                    .ok()
                    .map(|b| String::from_utf8_lossy(&b).to_string())
                    .unwrap_or_else(|| "Room".to_string())
                };
                offers.push(json!({
                    "roomId": room_id,
                    "roomName": room_name,
                    "identityId": identity_id,
                    "oldName": old_name,
                    "currentName": current_name,
                }));
            }
            None => {
                let mut record = old;
                initialize_last_read(&mut record);
                let owner = record.owner_vk;
                STATE.with(|s| {
                    s.borrow_mut().rooms.insert(owner_bytes, record);
                });
                new_rooms.push(owner);
                added_any = true;
            }
        }
    }
    for owner in new_rooms {
        let _ = save_room_to_delegate(&owner).await;
        let _ = send_get_subscribe(&contract_key_for(&owner), true).await;
    }
    mark_checked().await;
    let found = added_any || !offers.is_empty();
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.archive.status = if found {
            "found"
        } else if any_answer {
            "nothing"
        } else {
            "nothing"
        };
        st.archive.error = None;
        st.archive.offers = offers;
    });
    notify_change();
    Ok(())
}

pub(crate) fn archive_snapshot_json() -> Value {
    let state = STATE.with(|s| s.borrow().archive.clone());
    json!({
        "status": state.status,
        "error": state.error,
        "offers": state.offers,
    })
}

#[wasm_bindgen]
pub async fn look_older_rooms() -> Result<(), JsValue> {
    look_inner(true).await.map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn dismiss_older_identity(room_id: String, identity_id: String) {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.archive.offers.retain(|o| {
            !(o.get("roomId").and_then(Value::as_str) == Some(room_id.as_str())
                && o.get("identityId").and_then(Value::as_str) == Some(identity_id.as_str()))
        });
        if let Ok(owner) = parse_room_id(&room_id) {
            if let Some(list) = st.kept.get_mut(&owner.to_bytes()) {
                list.retain(|r| {
                    r.self_vk().map(|vk| member_id_string(&MemberId::from(&vk))) != Some(identity_id.clone())
                });
            }
        }
    });
    notify_change();
}
