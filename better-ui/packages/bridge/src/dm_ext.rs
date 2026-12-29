//! Direct-message view state: unread tracking, archived threads, structured
//! invite DMs and the richer DM snapshot fields.

use super::*;
use serde_json::{json, Value};
use river_core::chat_delegate::HiddenDmThreadEntry;
use river_core::room_state::dm_body::{DirectMessageBody, InvitePayload};

fn dm_pair(room_id: &str, member_id: &str) -> (String, String) {
    (room_id.to_string(), member_id.to_string())
}

pub(crate) async fn load_dm_read() {
    let Ok((Some(bytes), _)) = delegate_get_versioned(DM_READ_KEY).await else {
        return;
    };
    if let Ok(rows) = from_cbor::<Vec<(String, String, u64)>>(&bytes) {
        STATE.with(|s| {
            let mut st = s.borrow_mut();
            st.dm_last_seen = rows
                .into_iter()
                .map(|(room, member, ts)| ((room, member), ts))
                .collect();
        });
    }
}

/// Seed unseen pairs with their newest inbound message so already-read DMs do
/// not light up as unread on a fresh load (same rule as the legacy client).
pub(crate) fn seed_dm_last_seen() {
    let rooms: Vec<RoomRecord> = STATE.with(|s| s.borrow().rooms.values().cloned().collect());
    let mut updates: Vec<((String, String), u64)> = Vec::new();
    for room in &rooms {
        let Some(self_vk) = room.self_vk() else { continue };
        let self_id = MemberId::from(&self_vk);
        let room_id = room_id_of(&room.owner_vk);
        let mut max_by_peer: BTreeMap<MemberId, u64> = BTreeMap::new();
        for msg in &room.room_state.direct_messages.messages {
            if msg.message.recipient == self_id && msg.message.sender != self_id {
                let entry = max_by_peer.entry(msg.message.sender).or_insert(0);
                *entry = (*entry).max(msg.message.timestamp);
            }
        }
        for (peer, ts) in max_by_peer {
            let key = dm_pair(&room_id, &member_id_string(&peer));
            let absent = STATE.with(|s| !s.borrow().dm_last_seen.contains_key(&key));
            if absent {
                updates.push((key, ts));
            }
        }
    }
    if updates.is_empty() {
        return;
    }
    let changed = STATE.with(|s| {
        let mut st = s.borrow_mut();
        let mut any = false;
        for (key, ts) in updates {
            st.dm_last_seen.entry(key).or_insert(ts);
            any = true;
        }
        any
    });
    if changed {
        spawn_local(async { persist_dm_read().await });
    }
}

async fn persist_dm_read() {
    let rows: Vec<(String, String, u64)> = STATE.with(|s| {
        s.borrow()
            .dm_last_seen
            .iter()
            .map(|((room, member), ts)| (room.clone(), member.clone(), *ts))
            .collect()
    });
    let blob = to_cbor(&rows);
    let _ = delegate_update(DM_READ_KEY, 8, |_| Ok(Some(blob.clone()))).await;
}

pub(crate) async fn mark_dm_read_impl(room_id: &str, member_id: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let peer = parse_member_id(member_id)?;
    let latest = STATE.with(|s| {
        let s = s.borrow();
        let Some(room) = s.rooms.get(&owner.to_bytes()) else { return 0 };
        let Some(self_vk) = room.self_vk() else { return 0 };
        let self_id = MemberId::from(&self_vk);
        room.room_state
            .direct_messages
            .messages
            .iter()
            .filter(|m| m.message.recipient == self_id && m.message.sender == peer)
            .map(|m| m.message.timestamp)
            .max()
            .unwrap_or(0)
    });
    if latest == 0 {
        return Ok(());
    }
    let key = dm_pair(room_id, member_id);
    let changed = STATE.with(|s| {
        let mut st = s.borrow_mut();
        let entry = st.dm_last_seen.entry(key).or_insert(0);
        if latest > *entry {
            *entry = latest;
            true
        } else {
            false
        }
    });
    if changed {
        persist_dm_read().await;
        notify_change();
    }
    Ok(())
}

fn unhide_pair_local(room_owner_vk: &[u8; 32], peer: &MemberId) {
    STATE.with(|s| {
        s.borrow_mut()
            .outbound_dms
            .hidden_threads
            .retain(|h| !( &h.room_owner_vk == room_owner_vk && &h.peer == peer));
    });
}

async fn persist_hidden(room_owner_vk: [u8; 32], peer: MemberId, hidden_at_ts: Option<u64>) {
    unhide_pair_local(&room_owner_vk, &peer);
    if let Some(ts) = hidden_at_ts {
        STATE.with(|s| {
            let mut st = s.borrow_mut();
            st.outbound_dms.hidden_threads.push(HiddenDmThreadEntry {
                room_owner_vk,
                peer,
                hidden_at_ts: ts,
            });
        });
    }
    let _ = delegate_update(OUTBOUND_DMS_STORAGE_KEY, 8, |current| {
        let mut store = match current {
            Some(bytes) => from_cbor::<OutboundDmStore>(bytes).unwrap_or_default(),
            None => OutboundDmStore::default(),
        };
        store
            .hidden_threads
            .retain(|h| !(h.room_owner_vk == room_owner_vk && h.peer == peer));
        if let Some(ts) = hidden_at_ts {
            store.hidden_threads.push(HiddenDmThreadEntry {
                room_owner_vk,
                peer,
                hidden_at_ts: ts,
            });
        }
        Ok(Some(to_cbor(&store)))
    })
    .await;
    notify_change();
}

/// Hide a thread until either side sends a newer message. The cutoff is the
/// newest inbound message (or the newest message, or now) for this pair.
pub(crate) async fn archive_dm_thread_impl(room_id: &str, member_id: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let peer = parse_member_id(member_id)?;
    let now = unix_now_secs();
    let cutoff = STATE.with(|s| {
        let s = s.borrow();
        let Some(room) = s.rooms.get(&owner.to_bytes()) else { return now };
        let Some(self_vk) = room.self_vk() else { return now };
        let self_id = MemberId::from(&self_vk);
        let mut inbound = 0u64;
        let mut any = 0u64;
        for m in &room.room_state.direct_messages.messages {
            let involves = (m.message.sender == self_id && m.message.recipient == peer)
                || (m.message.recipient == self_id && m.message.sender == peer);
            if !involves {
                continue;
            }
            any = any.max(m.message.timestamp);
            if m.message.recipient == self_id {
                inbound = inbound.max(m.message.timestamp);
            }
        }
        if inbound > 0 { inbound } else if any > 0 { any } else { now }
    });
    persist_hidden(owner.to_bytes(), peer, Some(cutoff)).await;
    Ok(())
}

pub(crate) async fn unarchive_dm_thread_impl(room_id: &str, member_id: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let peer = parse_member_id(member_id)?;
    persist_hidden(owner.to_bytes(), peer, None).await;
    Ok(())
}

fn room_name_for(room: &RoomRecord) -> String {
    let secrets = room.secrets();
    river_core::ecies::unseal_bytes_with_secrets(
        &room.room_state.configuration.configuration.display.name,
        &secrets,
    )
    .ok()
    .map(|b| String::from_utf8_lossy(&b).to_string())
    .unwrap_or_else(|| "Room".to_string())
}

fn dm_invite_json(payload: &InvitePayload) -> Value {
    let room_id = room_id_of(&payload.room_owner_vk);
    let room_name = STATE.with(|s| {
        s.borrow()
            .rooms
            .get(&payload.room_owner_vk.to_bytes())
            .map(room_name_for)
    });
    let code = from_cbor::<river_core::invitation::Invitation>(&payload.invitation_payload)
        .ok()
        .and_then(|inv| inv.to_encoded_string().ok());
    json!({
        "roomId": room_id,
        "roomName": room_name,
        "code": code,
        "personalMessage": payload.personal_message,
    })
}

pub(crate) fn dm_threads_json(rooms: &[RoomRecord], outbound: &OutboundDmStore) -> Vec<Value> {
    let (last_seen_map, hidden) = STATE.with(|s| {
        let b = s.borrow();
        (b.dm_last_seen.clone(), b.outbound_dms.hidden_threads.clone())
    });
    let mut threads = Vec::new();
    for room in rooms {
        let Some(self_vk) = room.self_vk() else { continue };
        let self_id = MemberId::from(&self_vk);
        let room_id = room_id_of(&room.owner_vk);
        let room_name = room_name_for(room);
        let purged: HashSet<PurgeToken> = room
            .room_state
            .direct_messages
            .purges
            .iter()
            .flat_map(|envelope| envelope.state.purged.iter().copied())
            .collect();
        struct Agg {
            messages: Vec<(u64, Value)>,
            max_ts: u64,
            unread: usize,
        }
        let mut by_peer: BTreeMap<MemberId, Agg> = BTreeMap::new();
        for msg in &room.room_state.direct_messages.messages {
            let token = msg.purge_token();
            if purged.contains(&token) {
                continue;
            }
            let sender = msg.message.sender;
            let recipient = msg.message.recipient;
            let peer = if sender == self_id && recipient != self_id {
                recipient
            } else if recipient == self_id && sender != self_id {
                sender
            } else {
                continue;
            };
            let timestamp_secs = msg.message.timestamp;
            let timestamp = timestamp_secs.saturating_mul(1000);
            let mut kind = "text";
            let mut invite: Option<Value> = None;
            let body;
            if sender == self_id {
                let plaintext = outbound
                    .entries
                    .iter()
                    .find(|e| {
                        e.room_owner_vk == room.owner_vk.to_bytes()
                            && e.sender == sender
                            && e.recipient == recipient
                            && e.purge_token == token
                    })
                    .map(|e| e.plaintext.clone())
                    .unwrap_or_else(|| "sent — ciphertext only".to_string());
                if let Some(rest) = plaintext.strip_prefix("[Invitation]") {
                    kind = "invite_sent";
                    let note = rest.trim();
                    body = if note.is_empty() { "Invitation".to_string() } else { note.to_string() };
                    invite = Some(json!({ "sent": true, "personalMessage": (!note.is_empty()).then_some(note) }));
                } else {
                    body = plaintext;
                }
            } else if let Some(sk) = room.self_sk.as_ref() {
                match open_direct_message_in(&room.room_state, &room.owner_vk, sk, msg)
                    .ok()
                    .and_then(|bytes| decode_body(&bytes).ok())
                {
                    Some(DirectMessageBody::Text { text }) => body = text,
                    Some(DirectMessageBody::Invite(payload)) => {
                        kind = "invite";
                        let note = payload.personal_message.clone().unwrap_or_default();
                        body = if note.trim().is_empty() { "Invitation".to_string() } else { note.trim().to_string() };
                        invite = Some(dm_invite_json(&payload));
                    }
                    None => body = "unable to decrypt".to_string(),
                }
            } else {
                body = "unable to decrypt".to_string();
            }
            let last_seen = last_seen_map
                .get(&dm_pair(&room_id, &member_id_string(&peer)))
                .copied()
                .unwrap_or(0);
            let unread = recipient == self_id && sender != self_id && timestamp_secs > last_seen;
            let entry = by_peer.entry(peer).or_insert_with(|| Agg {
                messages: Vec::new(),
                max_ts: 0,
                unread: 0,
            });
            entry.max_ts = entry.max_ts.max(timestamp_secs);
            if unread {
                entry.unread += 1;
            }
            entry.messages.push((
                timestamp,
                json!({
                    "id": token_hex(&token),
                    "senderId": member_id_string(&sender),
                    "body": body,
                    "timestamp": timestamp,
                    "kind": kind,
                    "invite": invite,
                }),
            ));
        }
        for (peer, mut agg) in by_peer {
            agg.messages.sort_by_key(|(ts, _)| *ts);
            let last_activity = agg.messages.last().map(|(ts, _)| *ts).unwrap_or(0);
            let messages: Vec<Value> = agg.messages.into_iter().map(|(_, m)| m).collect();
            let archived = hidden
                .iter()
                .find(|h| h.room_owner_vk == room.owner_vk.to_bytes() && h.peer == peer)
                .is_some_and(|h| agg.max_ts <= h.hidden_at_ts);
            threads.push(json!({
                "roomId": room_id,
                "roomName": room_name,
                "memberId": member_id_string(&peer),
                "messages": messages,
                "lastActivityAt": last_activity,
                "unreadCount": agg.unread,
                "archived": archived,
            }));
        }
    }
    threads
}

pub(crate) async fn send_dm_body_inner(
    room_id: String,
    member_id: String,
    body: DirectMessageBody,
    summary: String,
) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let recipient = parse_member_id(&member_id)?;
    let (entry, delta) = with_room_mut(&room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        let self_vk = sk.verifying_key();
        let self_id = MemberId::from(&self_vk);
        if self_id == recipient {
            return Err("Cannot DM yourself.".to_string());
        }
        let params = room.room_params();
        let is_member = self_id == params.owner_id()
            || room
                .room_state
                .members
                .members
                .iter()
                .any(|m| m.member.id() == self_id);
        if !is_member {
            return Err("You are not currently a member of this room.".to_string());
        }
        let peer_vk = if recipient == params.owner_id() {
            params.owner
        } else {
            room.room_state
                .members
                .members
                .iter()
                .find(|m| m.member.id() == recipient)
                .map(|m| m.member.member_vk)
                .ok_or("Recipient is not currently a member of the room.")?
        };
        let peer_kem_key = room
            .room_state
            .member_info
            .kem_public_key_of(recipient)
            .map(<[u8]>::to_vec)
            .ok_or(
                "This member has not published a post-quantum key yet, so a direct message \
                 cannot be sent to them.",
            )?;
        let body_bytes = encode_body(&body)?;
        let now = unix_now_secs();
        let auth = compose_direct_message(
            &sk,
            &peer_vk,
            Some(peer_kem_key.as_slice()),
            &owner,
            now,
            now,
            &body_bytes,
        )?;
        let token = auth.purge_token();
        let timestamp = auth.message.timestamp;
        let signature = auth.sender_signature;
        let delta = ChatRoomStateV1Delta {
            direct_messages: Some(DirectMessagesDelta {
                new_messages: vec![auth],
                advanced_purges: Vec::new(),
            }),
            ..Default::default()
        };
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &params, &Some(delta.clone()))
            .map_err(|e| format!("apply delta failed: {e}"))?;
        let landed = room
            .room_state
            .direct_messages
            .messages
            .iter()
            .any(|m| m.sender_signature == signature);
        if !landed {
            return Err(
                "The room would drop this direct message (the recipient may no longer be a member)."
                    .into(),
            );
        }
        room.rebuild_private_actions();
        let entry = OutboundDmEntry {
            room_owner_vk: owner.to_bytes(),
            sender: self_id,
            recipient,
            purge_token: token,
            timestamp,
            plaintext: summary,
        };
        Ok((entry, delta))
    })?;
    unhide_pair_local(&owner.to_bytes(), &recipient);
    if let Err(e) = persist_outbound_dm(entry).await {
        web_sys::console::warn_1(&JsValue::from_str(&format!(
            "better-river bridge: failed to persist outbound DM: {e}"
        )));
    }
    notify_change();
    spawn_local(async move {
        let _ = send_delta(&owner, delta).await;
        let _ = save_room_to_delegate(&owner).await;
    });
    Ok(())
}

pub(crate) async fn send_dm_invite_impl(
    room_id: String,
    member_id: String,
    target_room_id: String,
    personal_message: Option<String>,
) -> Result<(), String> {
    let target_owner = parse_room_id(&target_room_id)?;
    if target_owner.to_bytes() == parse_room_id(&room_id)?.to_bytes() {
        return Err("Pick a different room to invite them to.".into());
    }
    let invitation = build_invitation_for_room(&target_room_id)?;
    let personal_message = personal_message
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let payload = InvitePayload {
        room_owner_vk: invitation.room,
        invitation_payload: to_cbor(&invitation),
        personal_message: personal_message.clone(),
    };
    let body = DirectMessageBody::Invite(Box::new(payload));
    let summary = match &personal_message {
        Some(msg) => format!("[Invitation] {msg}"),
        None => "[Invitation]".to_string(),
    };
    send_dm_body_inner(room_id, member_id, body, summary).await
}
