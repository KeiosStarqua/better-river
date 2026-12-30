//! Read-only public room viewer and short room links (`?room=<key|handle>`).

use super::*;
use wasm_bindgen::prelude::*;
use serde_json::{json, Value};

const RIVER_WEB_APP: &str = "HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF";
const RESOLVER_CODE_HASH_B58: &str = "9bwbWefShTXmVrizwn4XQ3NdT1Zjm7rm1uWLUAwqewuW";
const OFFICIAL_ROOM_OWNER_KEY: &str = "4uNUKFZzQCnzo4K2ecZ16cMsYEEfoaRS35z6exEsbvm4";
const DERIVE_DOMAIN: &[u8] = b"freenet-shortkey/v1";
const FETCH_TIMEOUT_MS: i32 = 20_000;

#[derive(Clone)]
pub(crate) struct ViewedRoomState {
    pub(crate) status: &'static str,
    pub(crate) owner_id: Option<String>,
    pub(crate) handle: Option<String>,
    pub(crate) error: Option<String>,
    pub(crate) room: Option<RoomRecord>,
    pub(crate) requested: String,
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn room_param(raw: &str) -> String {
    let trimmed = raw.trim();
    let value = if let Some(idx) = trimmed.find("?room=") {
        &trimmed[idx + 6..]
    } else if let Some(idx) = trimmed.find("&room=") {
        &trimmed[idx + 6..]
    } else if let Some(rest) = trimmed.strip_prefix("room=") {
        rest
    } else {
        trimmed
    };
    let end = value
        .find(|c| matches!(c, '&' | '#' | '/' | '?'))
        .unwrap_or(value.len());
    percent_decode(&value[..end])
}

async fn decode_room_link(value: &str) -> Result<VerifyingKey, String> {
    if value.is_empty() {
        return Err("This room link has no room key in it.".into());
    }
    let decoded = bs58::decode(value)
        .into_vec()
        .map_err(|_| "This room link is not valid: the room key contains characters a key never has.".to_string())?;
    match decoded.len() {
        32 => {
            let arr: [u8; 32] = decoded.try_into().map_err(|_| "bad room key".to_string())?;
            VerifyingKey::from_bytes(&arr)
                .map_err(|_| "This room link is not valid: it is not a room key.".to_string())
        }
        16 => {
            if bs58::encode(&decoded).into_string() != value {
                return Err(
                    "This short link is not valid: it is not spelled the way a short link is."
                        .to_string(),
                );
            }
            resolve_short_handle(value).await
        }
        n => Err(format!(
            "This room link is not valid: a room key decodes to 32 bytes, this one to {n}."
        )),
    }
}

pub(crate) async fn resolve_room_input_impl(raw: String) -> Result<String, String> {
    let param = room_param(&raw);
    if param.is_empty() {
        return Err("This room link has no room key in it.".into());
    }
    let owner = decode_room_link(&param).await?;
    Ok(room_id_of(&owner))
}

async fn fetch_state_by_id(id: ContractInstanceId, subscribe: bool) -> Result<Option<Vec<u8>>, String> {
    let id_bytes = id.as_bytes().to_vec();
    let (tx, rx) = oneshot::channel();
    PENDING_GET.with(|m| m.borrow_mut().insert(id_bytes.clone(), tx));
    let request = ContractRequest::Get {
        key: id,
        return_contract_code: false,
        subscribe,
        blocking_subscribe: false,
    };
    if let Err(e) = send_request(ClientRequest::ContractOp(request)).await {
        PENDING_GET.with(|m| m.borrow_mut().remove(&id_bytes));
        return Err(e);
    }
    match wait_timeout(rx, FETCH_TIMEOUT_MS).await {
        Some(Ok(Ok(bytes))) => Ok(Some(bytes)),
        Some(Ok(Err(e))) if e == "not found" => Ok(None),
        Some(Ok(Err(e))) => Err(e),
        Some(Err(_)) => Err("get cancelled".into()),
        None => {
            PENDING_GET.with(|m| m.borrow_mut().remove(&id_bytes));
            Err("timed out waiting for the node".into())
        }
    }
}

fn derive_handle(owner: &VerifyingKey) -> [u8; 16] {
    let mut h = blake3::Hasher::new();
    h.update(DERIVE_DOMAIN);
    h.update(owner.as_bytes());
    let mut out = [0u8; 16];
    out.copy_from_slice(&h.finalize().as_bytes()[..16]);
    out
}

fn resolver_instance(handle_bytes: &[u8; 16]) -> ContractInstanceId {
    let code_hash = bs58::decode(RESOLVER_CODE_HASH_B58)
        .into_vec()
        .expect("resolver code hash is valid base58");
    let mut h = blake3::Hasher::new();
    h.update(&code_hash);
    h.update(handle_bytes);
    ContractInstanceId::new(*h.finalize().as_bytes())
}

fn parse_resolver_state(handle_bytes: &[u8; 16], bytes: &[u8]) -> Result<VerifyingKey, String> {
    if bytes.len() < 34 || bytes[0] != 1 {
        return Err("This short link cannot be opened: what it points to is not a room key.".into());
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes[1..33]);
    let rest = &bytes[33..];
    match rest[0] {
        0 if rest.len() == 1 => {}
        1 => {
            let header = 1 + 8 + 2 + 4;
            if rest.len() < header {
                return Err("This short link cannot be opened: what it points to is not a room key.".into());
            }
            let len = u32::from_be_bytes(rest[11..15].try_into().unwrap()) as usize;
            if len > 16 * 1024 || rest.len() != header + len + 64 {
                return Err("This short link cannot be opened: what it points to is not a room key.".into());
            }
        }
        _ => return Err("This short link cannot be opened: what it points to is not a room key.".into()),
    }
    if derive_handle_bytes(&key) != *handle_bytes {
        return Err("This short link cannot be trusted: what it points to does not match the link, so it was not opened.".into());
    }
    let vk = VerifyingKey::from_bytes(&key)
        .map_err(|_| "This short link cannot be opened: what it points to is not a room key.".to_string())?;
    if let Ok(official) = bs58::decode(OFFICIAL_ROOM_OWNER_KEY).into_vec() {
        if official.len() == 32 {
            let official_arr: [u8; 32] = official.try_into().unwrap();
            if derive_handle_bytes(&official_arr) == *handle_bytes && key != official_arr {
                return Err("This short link cannot be trusted: it does not lead to the Official room, so it was not opened.".into());
            }
        }
    }
    Ok(vk)
}

fn derive_handle_bytes(key: &[u8; 32]) -> [u8; 16] {
    let mut h = blake3::Hasher::new();
    h.update(DERIVE_DOMAIN);
    h.update(key);
    let mut out = [0u8; 16];
    out.copy_from_slice(&h.finalize().as_bytes()[..16]);
    out
}

async fn resolve_short_handle(handle_text: &str) -> Result<VerifyingKey, String> {
    let raw = bs58::decode(handle_text)
        .into_vec()
        .map_err(|_| "This short link is not valid: it is not spelled the way a short link is.".to_string())?;
    let handle_bytes: [u8; 16] = raw
        .try_into()
        .map_err(|_| "This short link is not valid: it is not spelled the way a short link is.".to_string())?;
    let id = resolver_instance(&handle_bytes);
    let state = fetch_state_by_id(id, false)
        .await
        .map_err(|e| format!("This short link could not be looked up: {e}"))?;
    let Some(bytes) = state else {
        return Err("This short link isn't registered yet.".into());
    };
    parse_resolver_state(&handle_bytes, &bytes)
}

fn set_viewed(state: ViewedRoomState) {
    STATE.with(|s| s.borrow_mut().viewed = Some(state));
    notify_change();
}

fn joined_room_id(owner: &VerifyingKey) -> Option<String> {
    STATE.with(|s| {
        s.borrow()
            .rooms
            .contains_key(&owner.to_bytes())
            .then(|| room_id_of(owner))
    })
}

async fn fetch_public_view(owner: VerifyingKey) -> Result<RoomRecord, (String, String)> {
    let contract_key = contract_key_for(&owner);
    let bytes = match fetch_state_by_id(*contract_key.id(), false).await {
        Ok(Some(b)) => b,
        Ok(None) => return Err(("not_found".into(), "This room was not found on the network.".into())),
        Err(e) => return Err(("not_found".into(), format!("Could not load this room: {e}"))),
    };
    let room_state: ChatRoomStateV1 = from_cbor(&bytes)
        .map_err(|e| ("not_found".into(), format!("This room's state could not be read: {e}")))?;
    if room_state.configuration.configuration.privacy_mode == PrivacyMode::Private {
        return Err(("invite_only".into(), "This room is private. Ask a member for an invitation.".into()));
    }
    Ok(RoomRecord {
        owner_vk: owner,
        room_state,
        self_sk: None,
        self_vk: None,
        contract_key,
        last_read_message_id: None,
        self_authorized_member: None,
        invite_chain: Vec::new(),
        self_member_info: None,
        self_nickname: None,
        previous_contract_key: None,
        rekey_merge: Default::default(),
        own_purges: Default::default(),
        invitation_secrets: BTreeMap::new(),
        topic: String::new(),
        pinned: false,
    })
}

pub(crate) async fn open_public_room_impl(raw: String) -> Result<String, String> {
    let param = room_param(&raw);
    let handle = if param.is_empty() {
        None
    } else {
        bs58::decode(&param)
            .into_vec()
            .ok()
            .filter(|b| b.len() == 16)
            .map(|_| param.clone())
    };
    let owner = if let Some(handle_text) = &handle {
        set_viewed(ViewedRoomState {
            status: "resolving",
            owner_id: None,
            handle: Some(handle_text.clone()),
            error: None,
            room: None,
            requested: raw.clone(),
        });
        match resolve_short_handle(handle_text).await {
            Ok(vk) => vk,
            Err(message) => {
                let status = if message.contains("isn't registered") {
                    "handle_not_found"
                } else if message.contains("could not be looked up") {
                    "handle_transport_error"
                } else {
                    "invalid"
                };
                set_viewed(ViewedRoomState {
                    status,
                    owner_id: None,
                    handle: Some(handle_text.clone()),
                    error: Some(message),
                    room: None,
                    requested: raw.clone(),
                });
                return Ok(json!({ "joined": false }).to_string());
            }
        }
    } else {
        match decode_room_link(&param).await {
            Ok(vk) => vk,
            Err(message) => {
                set_viewed(ViewedRoomState {
                    status: "invalid",
                    owner_id: None,
                    handle: None,
                    error: Some(message),
                    room: None,
                    requested: raw.clone(),
                });
                return Ok(json!({ "joined": false }).to_string());
            }
        }
    };
    if let Some(room_id) = joined_room_id(&owner) {
        STATE.with(|s| s.borrow_mut().viewed = None);
        notify_change();
        return Ok(json!({ "joined": true, "roomId": room_id }).to_string());
    }
    set_viewed(ViewedRoomState {
        status: "loading",
        owner_id: Some(room_id_of(&owner)),
        handle: handle.clone(),
        error: None,
        room: None,
        requested: raw.clone(),
    });
    match fetch_public_view(owner).await {
        Ok(record) => {
            if let Some(room_id) = joined_room_id(&owner) {
                STATE.with(|s| s.borrow_mut().viewed = None);
                notify_change();
                return Ok(json!({ "joined": true, "roomId": room_id }).to_string());
            }
            set_viewed(ViewedRoomState {
                status: "public",
                owner_id: Some(room_id_of(&owner)),
                handle,
                error: None,
                room: Some(record),
                requested: raw,
            });
            Ok(json!({ "joined": false }).to_string())
        }
        Err((status, error)) => {
            let status: &'static str = match status.as_str() {
                "invite_only" => "invite_only",
                _ => "not_found",
            };
            set_viewed(ViewedRoomState {
                status,
                owner_id: Some(room_id_of(&owner)),
                handle,
                error: Some(error),
                room: None,
                requested: raw,
            });
            Ok(json!({ "joined": false }).to_string())
        }
    }
}

pub(crate) fn viewed_snapshot_json() -> Value {
    let viewed = STATE.with(|s| s.borrow().viewed.clone());
    let Some(v) = viewed else { return Value::Null };
    let room = v.room.as_ref().map(|r| {
        let kept = STATE.with(|s| s.borrow().kept.get(&r.owner_vk.to_bytes()).cloned().unwrap_or_default());
        let mut j = build_room_json(r, &kept, &[]);
        if let Some(obj) = j.as_object_mut() {
            obj.insert("joined".into(), json!(false));
            obj.insert("readOnly".into(), json!(true));
            obj.insert("identities".into(), json!([]));
            obj.insert("selfMemberId".into(), Value::Null);
            obj.insert("selfName".into(), Value::Null);
            obj.insert("isOwner".into(), json!(false));
        }
        j
    });
    json!({
        "status": v.status,
        "ownerId": v.owner_id,
        "handle": v.handle,
        "error": v.error,
        "room": room,
    })
}

pub(crate) async fn short_link_for_room_impl(room_id: &str) -> Result<String, String> {
    let owner = parse_room_id(room_id)?;
    let handle_bytes = derive_handle(&owner);
    let id = resolver_instance(&handle_bytes);
    let state = fetch_state_by_id(id, false)
        .await
        .map_err(|e| format!("Could not check the short link: {e}"))?;
    let Some(bytes) = state else {
        return Err("This room has no short link registered yet.".into());
    };
    let resolved = parse_resolver_state(&handle_bytes, &bytes)?;
    if resolved != owner {
        return Err("This short link does not point to this room.".into());
    }
    let handle_text = bs58::encode(handle_bytes).into_string();
    Ok(format!(
        "https://freenet.org/open#{RIVER_WEB_APP}/?room={handle_text}"
    ))
}

#[wasm_bindgen]
pub async fn open_public_room(raw: String) -> Result<String, JsValue> {
    open_public_room_impl(raw)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn close_public_room() {
    STATE.with(|s| s.borrow_mut().viewed = None);
    notify_change();
}

#[wasm_bindgen]
pub async fn retry_public_room() -> Result<String, JsValue> {
    let requested = STATE.with(|s| {
        s.borrow()
            .viewed
            .as_ref()
            .map(|v| v.requested.clone())
            .unwrap_or_default()
    });
    if requested.is_empty() {
        return Err(JsValue::from_str("No room link to retry."));
    }
    open_public_room_impl(requested)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn short_link_for_room(room_id: String) -> Result<String, JsValue> {
    short_link_for_room_impl(&room_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

/// Public room share link for any room owner key (full key form).
#[wasm_bindgen]
pub fn public_room_link(room_id: String) -> Result<String, JsValue> {
    let owner = parse_room_id(&room_id).map_err(|e| JsValue::from_str(&e))?;
    Ok(format!(
        "https://freenet.org/open#{RIVER_WEB_APP}/?room={}",
        room_id_of(&owner)
    ))
}
