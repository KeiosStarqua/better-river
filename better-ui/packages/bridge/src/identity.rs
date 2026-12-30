//! Room-scoped identities: switch, create, rename, export/import and the
//! delegate-backed kept identity slots compatible with the legacy Dioxus UI.

use super::*;
use river_core::room_state::identity::IdentityExport;
use river_core::room_state::member_info::nickname_refusal;

pub(crate) const KEPT_IDENTITY_PREFIX: &[u8] = b"river_kept_identity:";
pub(crate) const KEPT_DMS_PREFIX: &[u8] = b"river_kept_dms:";

const NAME_TAKEN_REFUSAL: &str = "Someone in this room already uses this name, or one that \
     looks the same. Choose a different name.";
const EMOJI_REJECTION: &str = "Nicknames can't contain emoji";

fn kept_key(prefix: &[u8], owner: &VerifyingKey, identity: &VerifyingKey) -> Vec<u8> {
    let mut key = prefix.to_vec();
    key.extend_from_slice(bs58::encode(owner.to_bytes()).into_string().as_bytes());
    key.push(b':');
    key.extend_from_slice(bs58::encode(identity.to_bytes()).into_string().as_bytes());
    key
}

pub(crate) fn kept_identity_key(owner: &VerifyingKey, identity: &VerifyingKey) -> Vec<u8> {
    kept_key(KEPT_IDENTITY_PREFIX, owner, identity)
}

pub(crate) fn kept_dms_key(owner: &VerifyingKey, identity: &VerifyingKey) -> Vec<u8> {
    kept_key(KEPT_DMS_PREFIX, owner, identity)
}

fn identity_in_room(room: &RoomRecord, vk: &VerifyingKey) -> bool {
    *vk == room.owner_vk
        || room
            .room_state
            .members
            .members
            .iter()
            .any(|m| m.member.member_vk == *vk)
        || room
            .room_state
            .provisional
            .entries
            .iter()
            .any(|e| e.provisional.member_vk == *vk)
}

fn membership_record(
    room: &RoomRecord,
    self_sk: &SigningKey,
) -> Option<(AuthorizedMember, Vec<AuthorizedMember>)> {
    let verifying_key = self_sk.verifying_key();
    if let Some(am) = &room.self_authorized_member {
        return Some((am.clone(), room.invite_chain.clone()));
    }
    if verifying_key == room.owner_vk {
        let owner_id = MemberId::from(&room.owner_vk);
        let member = Member {
            owner_member_id: owner_id,
            invited_by: owner_id,
            member_vk: room.owner_vk,
        };
        return Some((AuthorizedMember::new(member, self_sk), vec![]));
    }
    let listed = room
        .room_state
        .members
        .members
        .iter()
        .find(|m| m.member.member_vk == verifying_key)?
        .clone();
    let params = ChatRoomParametersV1 { owner: room.owner_vk };
    let chain = room.room_state.members.get_invite_chain(&listed, &params).ok()?;
    Some((listed, chain))
}

/// The identity-only compact copy stored in kept slots, matching the Dioxus
/// `identity_copy` shape (empty `room_state`, membership proof filled in).
pub(crate) fn identity_copy(room: &RoomRecord) -> RoomRecord {
    let mut copy = room.clone();
    copy.room_state = ChatRoomStateV1::default();
    if copy.self_vk.is_none() {
        copy.self_vk = copy.self_sk.as_ref().map(|sk| sk.verifying_key());
    }
    if copy.self_authorized_member.is_none() {
        if let Some(sk) = copy.self_sk.clone() {
            if let Some((member, chain)) = membership_record(room, &sk) {
                copy.self_authorized_member = Some(member);
                copy.invite_chain = chain;
            }
        }
    }
    if copy.self_member_info.is_none() {
        if let Some(vk) = copy.self_vk {
            copy.self_member_info = room
                .room_state
                .member_info
                .canonical(MemberId::from(&vk))
                .cloned();
        }
    }
    copy
}

pub(crate) fn load_kept_identities(keys: Vec<Vec<u8>>) {
    // Async work lives in load_kept_from_delegate below; this helper is kept
    // for callers that only want the stored map refreshed synchronously.
    let _ = keys;
}

pub(crate) async fn load_kept_from_delegate(keys: Vec<Vec<u8>>) {
    let mut loaded: Vec<(VerifyingKey, RoomRecord)> = Vec::new();
    for key in keys {
        let Ok((Some(bytes), _)) = delegate_get_versioned(&key).await else {
            continue;
        };
        match from_cbor::<RoomSlotWire>(&bytes) {
            Ok(RoomSlotWire::Present(room)) => {
                loaded.push((room.owner_vk, *room));
            }
            _ => {}
        }
    }
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        for (owner, room) in loaded {
            let list = s.kept.entry(owner.to_bytes()).or_default();
            let vk = room.self_vk();
            list.retain(|r| r.self_vk() != vk);
            list.push(room);
        }
    });
}

fn compact_upsert_kept(owner: &VerifyingKey, copy: RoomRecord) {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let list = s.kept.entry(owner.to_bytes()).or_default();
        let vk = copy.self_vk();
        list.retain(|r| r.self_vk() != vk);
        list.push(copy);
    });
}

fn store_kept_identity(
    owner: &VerifyingKey,
    identity: &VerifyingKey,
    copy: &RoomRecord,
) -> RoomSlotWire {
    let _ = (owner, identity);
    RoomSlotWire::Present(Box::new(copy.clone()))
}

async fn write_kept(owner: &VerifyingKey, identity: &VerifyingKey, copy: &RoomRecord) -> Result<(), String> {
    let blob = to_cbor(&store_kept_identity(owner, identity, copy));
    let key = kept_identity_key(owner, identity);
    delegate_update(&key, 8, |_| Ok(Some(blob.clone()))).await
}

fn room_outbound_store(store: &OutboundDmStore, owner: &VerifyingKey) -> OutboundDmStore {
    let owner_bytes = owner.to_bytes();
    OutboundDmStore {
        entries: store
            .entries
            .iter()
            .filter(|e| e.room_owner_vk == owner_bytes)
            .cloned()
            .collect(),
        hidden_threads: store
            .hidden_threads
            .iter()
            .filter(|h| h.room_owner_vk == owner_bytes)
            .cloned()
            .collect(),
    }
}

async fn write_kept_dms(
    owner: &VerifyingKey,
    identity: &VerifyingKey,
    store: OutboundDmStore,
) -> Result<(), String> {
    let blob = to_cbor(&store);
    delegate_update(&kept_dms_key(owner, identity), 8, |_| Ok(Some(blob.clone()))).await
}

async fn read_kept_dms(
    owner: &VerifyingKey,
    identity: &VerifyingKey,
) -> Result<OutboundDmStore, String> {
    match delegate_get_versioned(&kept_dms_key(owner, identity)).await? {
        (Some(bytes), _) => from_cbor::<OutboundDmStore>(&bytes),
        _ => Ok(OutboundDmStore::default()),
    }
}

fn merge_outbound_store(dst: &mut OutboundDmStore, incoming: &OutboundDmStore) -> bool {
    let mut changed = false;
    for entry in &incoming.entries {
        let known = dst.entries.iter().any(|e| {
            e.room_owner_vk == entry.room_owner_vk
                && e.sender == entry.sender
                && e.recipient == entry.recipient
                && e.purge_token == entry.purge_token
        });
        if !known {
            upsert_outbound_entry(dst, entry.clone());
            changed = true;
        }
    }
    for hidden in &incoming.hidden_threads {
        let known = dst.hidden_threads.iter().any(|h| {
            h.room_owner_vk == hidden.room_owner_vk && h.peer == hidden.peer
        });
        if !known {
            dst.hidden_threads.push(hidden.clone());
            changed = true;
        }
    }
    changed
}

async fn restore_dms_for(owner: &VerifyingKey, identity: &VerifyingKey) -> Result<(), String> {
    let Ok(kept) = read_kept_dms(owner, identity).await else {
        return Ok(());
    };
    if kept.entries.is_empty() && kept.hidden_threads.is_empty() {
        return Ok(());
    }
    let changed = STATE.with(|s| {
        let mut s = s.borrow_mut();
        merge_outbound_store(&mut s.outbound_dms, &kept)
    });
    if changed {
        persist_outbound_merge(kept).await;
    }
    Ok(())
}

async fn persist_outbound_merge(incoming: OutboundDmStore) {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        merge_outbound_store(&mut s.outbound_dms, &incoming);
    });
    let _ = delegate_update(OUTBOUND_DMS_STORAGE_KEY, 8, |current| {
        let mut store = match current {
            Some(bytes) => from_cbor::<OutboundDmStore>(bytes).unwrap_or_default(),
            None => OutboundDmStore::default(),
        };
        merge_outbound_store(&mut store, &incoming);
        Ok(Some(to_cbor(&store)))
    })
    .await;
}

/// Merge kept sent DMs for the room's current identity after a fresh load.
pub(crate) async fn restore_stranded_dms() {
    let current: Vec<(VerifyingKey, VerifyingKey)> = STATE.with(|s| {
        s.borrow()
            .rooms
            .values()
            .filter_map(|r| {
                Some((r.owner_vk, r.self_vk()?))
            })
            .collect()
    });
    for (owner, identity) in current {
        let _ = restore_dms_for(&owner, &identity).await;
    }
}

fn adopt_identity(existing: &mut RoomRecord, old: &RoomRecord) -> bool {
    let Some(self_sk) = old.self_sk.clone() else {
        return false;
    };
    let new_vk = self_sk.verifying_key();
    existing.self_vk = Some(new_vk);
    existing.self_sk = Some(self_sk);
    existing.self_authorized_member = old.self_authorized_member.clone();
    existing.invite_chain = old.invite_chain.clone();
    existing.self_member_info = old.self_member_info.clone();
    existing.self_nickname = old.self_nickname.clone();
    existing.own_purges = old.own_purges.clone();
    existing.invitation_secrets = old.invitation_secrets.clone();
    existing.rebuild_private_actions();
    true
}

fn own_display_name(room: &RoomRecord, identity: &VerifyingKey) -> Option<String> {
    if room.self_vk() == Some(*identity) {
        if let Some(name) = room.self_nickname.as_ref().filter(|s| !s.trim().is_empty()) {
            return Some(name.clone());
        }
    }
    let id = MemberId::from(identity);
    nickname_display(&room.room_state, &room.secrets(), &id).filter(|s| !s.trim().is_empty())
}

fn identity_display_name(room: &RoomRecord, record: &RoomRecord) -> String {
    if let Some(name) = record
        .self_nickname
        .as_ref()
        .filter(|s| !s.trim().is_empty())
        .cloned()
    {
        return name;
    }
    if let Some(vk) = record.self_vk() {
        if vk == room.self_vk().unwrap_or(room.owner_vk) {
            if let Some(name) = own_display_name(room, &vk) {
                return name;
            }
        }
        return nickname::generate_default_nickname(&vk);
    }
    "Member".to_string()
}

/// Snapshot rows for the Switch identity dialog: current first, then kept
/// identities for this room sorted by name.
pub(crate) fn room_identities_json(room: &RoomRecord, kept: &[RoomRecord]) -> Vec<Value> {
    let mut seen: HashSet<[u8; 32]> = HashSet::new();
    let mut rows: Vec<(bool, Value)> = Vec::new();
    if let Some(vk) = room.self_vk() {
        seen.insert(vk.to_bytes());
        rows.push((
            false,
            json!({
                "id": member_id_string(&MemberId::from(&vk)),
                "displayName": own_display_name(room, &vk)
                    .unwrap_or_else(|| nickname::generate_default_nickname(&vk)),
                "shortHandle": member_id_string(&MemberId::from(&vk)),
                "avatarHue": hue_from_id(&MemberId::from(&vk)),
                "isCurrent": true,
                "isMember": identity_in_room(room, &vk),
                "isOwner": vk == room.owner_vk,
            }),
        ));
    }
    let mut others: Vec<(String, String, bool, Value)> = Vec::new();
    for record in kept {
        if record.self_sk.is_none() {
            continue;
        }
        let Some(vk) = record.self_vk() else {
            continue;
        };
        if !seen.insert(vk.to_bytes()) {
            continue;
        }
        let id = MemberId::from(&vk);
        let name = identity_display_name(room, record);
        let row = json!({
            "id": member_id_string(&id),
            "displayName": name,
            "shortHandle": member_id_string(&id),
            "avatarHue": hue_from_id(&id),
            "isCurrent": false,
            "isMember": identity_in_room(room, &vk),
            "isOwner": vk == room.owner_vk,
        });
        others.push((name.to_lowercase(), member_id_string(&id), false, row));
    }
    others.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    for (_, _, _, row) in others {
        rows.push((false, row));
    }
    rows.into_iter().map(|(_, v)| v).collect()
}

fn candidate_identity_record(
    room: &RoomRecord,
    kept: &[RoomRecord],
    identity_id: &str,
) -> Option<(VerifyingKey, RoomRecord)> {
    if let Some(vk) = room.self_vk() {
        if member_id_string(&MemberId::from(&vk)) == identity_id {
            return Some((vk, identity_copy(room)));
        }
    }
    for record in kept {
        if let Some(vk) = record.self_vk() {
            if member_id_string(&MemberId::from(&vk)) == identity_id {
                return Some((vk, record.clone()));
            }
        }
    }
    None
}

fn contains_hidden_or_emoji(name: &str) -> bool {
    name.chars().any(|c| {
        let u = u32::from(c);
        matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}')
            || matches!(u,
                0x00AD | 0x034F | 0x061C | 0x180E | 0xFE00..=0xFE0F | 0xE0100..=0xE01EF
                | 0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0x2190..=0x21FF | 0x2300..=0x23FF
                | 0x2B00..=0x2BFF)
            || c.is_control()
    })
}

fn fold_confusable_char(c: char) -> char {
    match c {
        'а' | 'α' => 'a',
        'в' | 'β' => 'b',
        'е' | 'ε' => 'e',
        'к' | 'κ' => 'k',
        'м' => 'm',
        'н' => 'h',
        'о' | 'ο' => 'o',
        'р' | 'ρ' => 'p',
        'с' => 'c',
        'т' | 'τ' => 't',
        'у' | 'υ' => 'y',
        'х' | 'χ' => 'x',
        'і' | 'ι' => 'i',
        'ј' => 'j',
        'ѕ' => 's',
        'ԁ' => 'd',
        'һ' => 'h',
        'ԛ' => 'q',
        'ԝ' => 'w',
        '0' => 'o',
        '1' => 'l',
        '5' => 's',
        other => other,
    }
}

fn normalized_name(name: &str) -> String {
    let folded: String = name
        .chars()
        .flat_map(|c| c.to_lowercase())
        .map(fold_confusable_char)
        .filter(|c| c.is_alphanumeric())
        .collect();
    folded.replace("rn", "m")
}

fn name_taken(room: &RoomRecord, name: &str, except: Option<MemberId>) -> bool {
    let target = normalized_name(name);
    if target.is_empty() {
        return false;
    }
    let secrets = room.secrets();
    let owner_id = MemberId::from(&room.owner_vk);
    if except != Some(owner_id) {
        if let Some(existing) = nickname_display(&room.room_state, &secrets, &owner_id) {
            if normalized_name(&existing) == target {
                return true;
            }
        }
    }
    for member in &room.room_state.members.members {
        let id = member.member.id();
        if except == Some(id) {
            continue;
        }
        if let Some(existing) = nickname_display(&room.room_state, &secrets, &id) {
            if normalized_name(&existing) == target {
                return true;
            }
        }
    }
    false
}

fn validate_name(room: &RoomRecord, name: &str, except: Option<MemberId>) -> Result<String, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Enter a name.".into());
    }
    if contains_hidden_or_emoji(&trimmed) {
        return Err(EMOJI_REJECTION.into());
    }
    if let Some(reason) =
        nickname_refusal(trimmed.len(), &room.room_state.configuration.configuration)
    {
        return Err(reason);
    }
    if name_taken(room, &trimmed, except) {
        return Err(NAME_TAKEN_REFUSAL.into());
    }
    Ok(trimmed)
}

fn build_heal_info(room: &RoomRecord) -> Option<AuthorizedMemberInfo> {
    let sk = room.self_sk.clone()?;
    let self_vk = sk.verifying_key();
    if let Some(upgraded) = room.room_state.member_info.kem_key_upgrade(&sk) {
        return Some(upgraded);
    }
    let self_id = MemberId::from(&self_vk);
    let state = &room.room_state;
    let existing_version = state
        .member_info
        .canonical(self_id)
        .map(|i| i.member_info.version)
        .unwrap_or(0);
    let nickname_seed = room
        .self_nickname
        .clone()
        .unwrap_or_else(|| nickname::generate_default_nickname(&self_vk));
    if self_vk == room.owner_vk {
        if state.member_info.canonical(self_id).is_some() {
            return None;
        }
        let secrets = room.secrets();
        let sealed = private::seal_field_for_room(state, &secrets, nickname_seed.as_bytes()).ok()?;
        let info = MemberInfo {
            member_id: self_id,
            version: existing_version,
            preferred_nickname: sealed,
            deputies: vec![],
            kem_public_key: river_core::pq_kem::published_kem_public_key(&sk),
        };
        return Some(AuthorizedMemberInfo::new_with_member_key(info, &sk));
    }
    let in_members = state
        .members
        .members
        .iter()
        .any(|m| m.member.member_vk == self_vk);
    if !in_members {
        return None;
    }
    if state
        .member_info
        .member_info
        .iter()
        .any(|i| i.member_info.member_id == self_id)
    {
        return None;
    }
    let sealed = private::seal_invitee_nickname(
        state,
        &room.owner_vk,
        &sk,
        &room.secrets(),
        &nickname_seed,
    )?;
    let info = MemberInfo {
        member_id: self_id,
        version: existing_version,
        preferred_nickname: sealed,
        deputies: vec![],
        kem_public_key: river_core::pq_kem::published_kem_public_key(&sk),
    };
    Some(AuthorizedMemberInfo::new_with_member_key(info, &sk))
}

pub(crate) fn rejoin_members_delta(room: &RoomRecord) -> Option<MembersDelta> {
    let sk = room.self_sk.as_ref()?;
    let self_vk = sk.verifying_key();
    let is_in_members = self_vk == room.owner_vk
        || room
            .room_state
            .members
            .members
            .iter()
            .any(|m| m.member.member_vk == self_vk);
    if is_in_members {
        return None;
    }
    let authorized_member = room.self_authorized_member.as_ref()?;
    let existing: HashSet<MemberId> = room
        .room_state
        .members
        .members
        .iter()
        .map(|m| m.member.id())
        .collect();
    let mut to_add = vec![authorized_member.clone()];
    for m in &room.invite_chain {
        if !existing.contains(&m.member.id()) {
            to_add.push(m.clone());
        }
    }
    Some(MembersDelta::new(to_add))
}

fn build_heal_delta(room: &mut RoomRecord) -> Option<ChatRoomStateV1Delta> {
    let info = build_heal_info(room)?;
    let members = rejoin_members_delta(room);
    let delta = ChatRoomStateV1Delta {
        member_info: Some(vec![info.clone()]),
        members,
        ..Default::default()
    };
    let params = room.room_params();
    let parent = room.room_state.clone();
    if room
        .room_state
        .apply_delta(&parent, &params, &Some(delta.clone()))
        .is_err()
    {
        return None;
    }
    room.self_member_info = Some(info);
    room.rebuild_private_actions();
    Some(delta)
}

async fn save_room_force(owner: &VerifyingKey) -> Result<(), String> {
    let record = STATE.with(|s| s.borrow().rooms.get(&owner.to_bytes()).cloned());
    let Some(record) = record else {
        return Ok(());
    };
    let blob = to_cbor(&RoomSlotWire::Present(Box::new(record)));
    let key = stored_rooms::room_storage_key(owner);
    delegate_update(&key, 8, |_| Ok(Some(blob.clone()))).await
}

async fn save_and_publish_room(owner: &VerifyingKey, delta: Option<ChatRoomStateV1Delta>) {
    let _ = save_room_force(owner).await;
    let _ = save_current_room_to_meta(owner).await;
    if let Some(delta) = delta {
        let owner = *owner;
        spawn_local(async move {
            let _ = send_delta(&owner, delta).await;
            let _ = save_room_to_delegate(&owner).await;
        });
    }
}

pub(crate) async fn switch_identity_impl(
    room_id: &str,
    identity_id: &str,
) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let (current_vk, target) = STATE.with(|s| {
        let s = s.borrow();
        let room = s
            .rooms
            .get(&owner.to_bytes())
            .ok_or_else(|| "That room is no longer in your list.".to_string())?;
        let current_vk = room
            .self_vk()
            .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
        let kept = s.kept.get(&owner.to_bytes()).map(Vec::as_slice).unwrap_or(&[]);
        let (target_vk, target) = candidate_identity_record(room, kept, identity_id)
            .ok_or_else(|| "That identity is no longer available. Reopen Switch identity to refresh.".to_string())?;
        Ok::<(VerifyingKey, (VerifyingKey, RoomRecord)), String>((current_vk, (target_vk, target)))
    })?;
    let (target_vk, mut target_record) = target;
    if target_vk == current_vk {
        return Ok(());
    }
    let current_copy = STATE.with(|s| {
        let s = s.borrow();
        let room = s.rooms.get(&owner.to_bytes())?;
        Some(identity_copy(room))
    });
    let Some(current_copy) = current_copy else {
        return Err("That room is no longer in your list.".into());
    };
    // Store the identity being replaced with its sent DMs first.
    write_kept(&owner, &current_vk, &current_copy).await?;
    compact_upsert_kept(&owner, current_copy);
    let sent = STATE.with(|s| {
        room_outbound_store(&s.borrow().outbound_dms, &owner)
    });
    // Only the DMs sent while this identity was in use are stored with it.
    let current_id = MemberId::from(&current_vk);
    let mut sent_for_identity = sent;
    sent_for_identity.entries.retain(|e| e.sender == current_id);
    write_kept_dms(&owner, &current_vk, sent_for_identity).await?;

    // Keep the target's compact copy available for switching back later.
    if target_record.self_authorized_member.is_none() {
        target_record = identity_copy(&target_record);
    }
    compact_upsert_kept(&owner, target_record.clone());
    {
        STATE.with(|s| {
            let mut s = s.borrow_mut();
            let Some(room) = s.rooms.get_mut(&owner.to_bytes()) else {
                return;
            };
            adopt_identity(room, &target_record);
        });
    }
    let mut heal_delta = None;
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        if let Some(room) = s.rooms.get_mut(&owner.to_bytes()) {
            heal_delta = build_heal_delta(room);
        }
    });
    let _ = restore_dms_for(&owner, &target_vk).await;
    save_and_publish_room(&owner, heal_delta).await;
    notify_change();
    Ok(())
}

struct InviteGrant {
    delta: ChatRoomStateV1Delta,
    next_state: ChatRoomStateV1,
    authorized_member: AuthorizedMember,
    member_info: AuthorizedMemberInfo,
    invite_chain: Vec<AuthorizedMember>,
    invitation_secrets: BTreeMap<u32, [u8; 32]>,
}

fn build_invite_grant(
    room: &RoomRecord,
    inviter_sk: &SigningKey,
    target_sk: &SigningKey,
    name: &str,
    member_info_version: u32,
) -> Result<InviteGrant, String> {
    let owner = room.owner_vk;
    let inviter_vk = inviter_sk.verifying_key();
    let target_vk = target_sk.verifying_key();
    let params = room.room_params();
    let member = Member {
        owner_member_id: owner.into(),
        invited_by: inviter_vk.into(),
        member_vk: target_vk,
    };
    let authorized_member = AuthorizedMember::new(member, inviter_sk);
    let sealed_nickname = private::seal_invitee_nickname(
        &room.room_state,
        &owner,
        target_sk,
        &room.secrets(),
        name,
    )
    .ok_or_else(|| {
        "This room's secret isn't available here yet, so this identity can't be added. Try again in a moment.".to_string()
    })?;
    let target_id = MemberId::from(&target_vk);
    let member_info = AuthorizedMemberInfo::new_with_member_key(
        MemberInfo {
            member_id: target_id,
            version: member_info_version,
            preferred_nickname: sealed_nickname,
            deputies: vec![],
            kem_public_key: river_core::pq_kem::published_kem_public_key(target_sk),
        },
        target_sk,
    );
    let join_event = AuthorizedMessageV1::new(
        MessageV1 {
            room_owner: MemberId::from(&owner),
            author: target_id,
            content: RoomMessageBody::join_event(),
            time: private::now_signed(),
        },
        target_sk,
    );
    let delta = ChatRoomStateV1Delta {
        members: Some(MembersDelta::new(vec![authorized_member.clone()])),
        member_info: Some(vec![member_info.clone()]),
        recent_messages: Some(vec![join_event]),
        ..Default::default()
    };
    let mut next_state = room.room_state.clone();
    next_state
        .apply_delta(&room.room_state, &params, &Some(delta.clone()))
        .map_err(|e| format!("could not add this identity: {e}"))?;
    if !next_state
        .members
        .members
        .iter()
        .any(|m| m.member.member_vk == target_vk)
    {
        return Err("Your current identity isn't accepted as a member here, so it can't add this identity.".into());
    }
    let invite_chain = next_state
        .members
        .get_invite_chain(&authorized_member, &params)
        .unwrap_or_default();
    let invitation_secrets: BTreeMap<u32, [u8; 32]> =
        if room.room_state.configuration.configuration.privacy_mode == PrivacyMode::Private {
            room.secrets().into_iter().collect()
        } else {
            BTreeMap::new()
        };
    Ok(InviteGrant {
        delta,
        next_state,
        authorized_member,
        member_info,
        invite_chain,
        invitation_secrets,
    })
}

pub(crate) async fn create_identity_impl(
    room_id: &str,
    requested_name: Option<String>,
) -> Result<String, String> {
    let owner = parse_room_id(room_id)?;
    let snapshot = STATE.with(|s| {
        s.borrow().rooms.get(&owner.to_bytes()).cloned()
    });
    let current = snapshot.ok_or_else(|| "That room is no longer in your list.".to_string())?;
    let inviter_sk = current
        .self_sk
        .clone()
        .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
    let inviter_vk = inviter_sk.verifying_key();
    let self_id = MemberId::from(&inviter_vk);
    let params = current.room_params();
    let banned = current
        .room_state
        .members
        .banned_member_ids(
            &current.room_state.ban_evidence,
            &current.room_state.bans,
            &current.room_state.member_info,
            &params,
        );
    if banned.contains(&self_id) {
        return Err("Your current identity is banned from this room, so it can't create a new identity.".into());
    }
    let inviter_is_member = inviter_vk == owner
        || current
            .room_state
            .members
            .members
            .iter()
            .any(|m| m.member.member_vk == inviter_vk);
    if !inviter_is_member {
        return Err("Your current identity isn't a member of this room, so it can't create a new identity. Switch to a member identity or rejoin the room first.".into());
    }
    let config = &current.room_state.configuration.configuration;
    if current.room_state.members.members.len() >= config.max_members {
        return Err("This room is full, so a new identity can't be added right now.".into());
    }

    let mut new_sk = SigningKey::generate(&mut rand::thread_rng());
    let name = match requested_name {
        Some(raw) => validate_name(&current, &raw, None)?,
        None => {
            let mut chosen = nickname::generate_default_nickname(&new_sk.verifying_key());
            for _ in 0..32 {
                if !name_taken(&current, &chosen, None) {
                    break;
                }
                new_sk = SigningKey::generate(&mut rand::thread_rng());
                chosen = nickname::generate_default_nickname(&new_sk.verifying_key());
            }
            if name_taken(&current, &chosen, None) {
                return Err("Couldn't pick a free name for the new identity. Try again.".into());
            }
            if let Some(reason) = nickname_refusal(chosen.len(), config) {
                return Err(format!("Can't create a new identity in this room: {reason}"));
            }
            chosen
        }
    };
    let new_vk = new_sk.verifying_key();
    if new_vk == inviter_vk {
        return Err("Couldn't create a new identity. Try again.".into());
    }

    let InviteGrant {
        delta,
        next_state,
        authorized_member,
        member_info,
        invite_chain,
        invitation_secrets,
    } = build_invite_grant(&current, &inviter_sk, &new_sk, &name, 0)?;
    let new_id = MemberId::from(&new_vk);

    // Keep the current identity (and its sent DMs) before switching.
    let current_copy = identity_copy(&current);
    write_kept(&owner, &inviter_vk, &current_copy).await?;
    let current_id = MemberId::from(&inviter_vk);
    let mut sent = STATE.with(|s| room_outbound_store(&s.borrow().outbound_dms, &owner));
    sent.entries.retain(|e| e.sender == current_id);
    write_kept_dms(&owner, &inviter_vk, sent).await?;
    compact_upsert_kept(&owner, current_copy);

    STATE.with(|s| {
        let mut s = s.borrow_mut();
        if let Some(room) = s.rooms.get_mut(&owner.to_bytes()) {
            room.room_state = next_state;
            room.self_sk = Some(new_sk);
            room.self_vk = Some(new_vk);
            room.self_authorized_member = Some(authorized_member);
            room.invite_chain = invite_chain;
            room.self_member_info = Some(member_info);
            room.self_nickname = Some(name.clone());
            room.own_purges = Default::default();
            room.invitation_secrets = invitation_secrets;
            room.rebuild_private_actions();
        }
    });
    save_and_publish_room(&owner, Some(delta)).await;
    notify_change();
    Ok(json!({
        "id": member_id_string(&new_id),
        "name": name,
    })
    .to_string())
}

pub(crate) async fn invite_identity_impl(
    room_id: &str,
    identity_id: &str,
) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let (current, target_vk, mut target_record) = STATE.with(|s| {
        let s = s.borrow();
        let room = s
            .rooms
            .get(&owner.to_bytes())
            .cloned()
            .ok_or_else(|| "That room is no longer in your list.".to_string())?;
        let kept = s.kept.get(&owner.to_bytes()).map(Vec::as_slice).unwrap_or(&[]);
        let (target_vk, target_record) =
            candidate_identity_record(&room, kept, identity_id).ok_or_else(|| {
                "That identity is no longer available. Reopen Switch identity to refresh."
                    .to_string()
            })?;
        Ok::<(RoomRecord, VerifyingKey, RoomRecord), String>((
            room,
            target_vk,
            target_record,
        ))
    })?;
    let inviter_sk = current
        .self_sk
        .clone()
        .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
    let inviter_vk = inviter_sk.verifying_key();
    let target_sk = target_record
        .self_sk
        .clone()
        .ok_or_else(|| "This browser doesn't hold the signing key for that identity.".to_string())?;
    if target_vk == inviter_vk {
        return Err("That identity is already the current identity.".into());
    }
    if identity_in_room(&current, &target_vk) {
        return Err("That identity is already in this room.".into());
    }
    let params = current.room_params();
    let self_id = MemberId::from(&inviter_vk);
    let target_id = MemberId::from(&target_vk);
    let banned = current.room_state.members.banned_member_ids(
        &current.room_state.ban_evidence,
        &current.room_state.bans,
        &current.room_state.member_info,
        &params,
    );
    if banned.contains(&self_id) {
        return Err(
            "Your current identity is banned from this room, so it can't invite another identity."
                .into(),
        );
    }
    if banned.contains(&target_id) {
        return Err("That identity is banned from this room.".into());
    }
    let inviter_is_member = inviter_vk == owner
        || current
            .room_state
            .members
            .members
            .iter()
            .any(|m| m.member.member_vk == inviter_vk);
    if !inviter_is_member {
        return Err("Your current identity isn't a member of this room, so it can't invite another identity. Switch to a member identity first.".into());
    }
    let config = &current.room_state.configuration.configuration;
    if current.room_state.members.members.len() >= config.max_members {
        return Err("This room is full, so another identity can't be added right now.".into());
    }
    let candidate = target_record
        .self_nickname
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| nickname::generate_default_nickname(&target_vk));
    let name = match validate_name(&current, &candidate, Some(target_id)) {
        Ok(name) => name,
        Err(err) => {
            let fallback = nickname::generate_default_nickname(&target_vk);
            validate_name(&current, &fallback, Some(target_id)).map_err(|_| err)?
        }
    };
    let canonical_version = current
        .room_state
        .member_info
        .canonical(target_id)
        .map(|info| info.member_info.version);
    let cached_version = target_record
        .self_member_info
        .as_ref()
        .filter(|info| info.member_info.member_id == target_id)
        .map(|info| info.member_info.version);
    let next_version = canonical_version
        .into_iter()
        .chain(cached_version)
        .max()
        .map_or(Ok(0), |version| {
            version
                .checked_add(1)
                .ok_or_else(|| "This identity's name record can't be updated right now.".to_string())
        })?;
    let grant = build_invite_grant(&current, &inviter_sk, &target_sk, &name, next_version)?;

    target_record.self_vk = Some(target_vk);
    target_record.self_sk = Some(target_sk);
    target_record.self_authorized_member = Some(grant.authorized_member.clone());
    target_record.invite_chain = grant.invite_chain.clone();
    target_record.self_member_info = Some(grant.member_info.clone());
    target_record.self_nickname = Some(name);
    target_record.invitation_secrets = grant.invitation_secrets.clone();
    write_kept(&owner, &target_vk, &target_record).await?;
    compact_upsert_kept(&owner, target_record);
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        if let Some(room) = s.rooms.get_mut(&owner.to_bytes()) {
            room.room_state = grant.next_state;
            room.rebuild_private_actions();
        }
    });
    save_and_publish_room(&owner, Some(grant.delta)).await;
    notify_change();
    Ok(())
}

pub(crate) async fn rename_identity_impl(
    room_id: &str,
    new_name: &str,
) -> Result<bool, String> {
    let owner = parse_room_id(room_id)?;
    let mut delta_holder: Option<ChatRoomStateV1Delta> = None;
    let changed = with_room_mut(room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
        let self_id = MemberId::from(&sk.verifying_key());
        let name = validate_name(room, new_name, Some(self_id))?;
        let canonical = room
            .room_state
            .member_info
            .canonical(self_id)
            .cloned()
            .or_else(|| {
                room.self_member_info
                    .as_ref()
                    .filter(|cached| cached.member_info.member_id == self_id)
                    .cloned()
            })
            .ok_or_else(|| "Couldn't find this identity's name record in the room.".to_string())?;
        if let Some(current) = nickname_display(&room.room_state, &room.secrets(), &self_id) {
            if current == name {
                return Ok(false);
            }
        }
        let cached_version = room
            .self_member_info
            .as_ref()
            .filter(|cached| cached.member_info.member_id == self_id)
            .map(|cached| cached.member_info.version)
            .unwrap_or(0);
        let version = canonical
            .member_info
            .version
            .max(cached_version)
            .checked_add(1)
            .ok_or_else(|| "This identity can't be renamed right now.".to_string())?;
        let sealed = private::seal_field_for_room(
            &room.room_state,
            &room.secrets(),
            name.as_bytes(),
        )?;
        let info = MemberInfo {
            member_id: self_id,
            version,
            preferred_nickname: sealed,
            deputies: canonical.member_info.deputies.clone(),
            kem_public_key: river_core::pq_kem::published_kem_public_key(&sk),
        };
        let authorized = AuthorizedMemberInfo::new_with_member_key(info, &sk);
        let delta = ChatRoomStateV1Delta {
            member_info: Some(vec![authorized.clone()]),
            members: rejoin_members_delta(room),
            ..Default::default()
        };
        let params = room.room_params();
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &params, &Some(delta.clone()))
            .map_err(|e| format!("Couldn't rename this identity: {e}"))?;
        if room
            .room_state
            .member_info
            .canonical(self_id)
            .map(|current| current.signature)
            != Some(authorized.signature)
        {
            return Err("This identity can't be renamed in this room right now.".into());
        }
        room.self_member_info = Some(authorized);
        room.self_nickname = Some(name);
        room.rebuild_private_actions();
        delta_holder = Some(delta);
        Ok(true)
    })?;
    let _ = owner;
    if changed {
        save_and_publish_room(&parse_room_id(room_id)?, delta_holder).await;
        notify_change();
    }
    Ok(changed)
}

pub(crate) fn export_identity_impl(room_id: &str) -> Result<String, String> {
    let owner = parse_room_id(room_id)?;
    let room = STATE.with(|s| s.borrow().rooms.get(&owner.to_bytes()).cloned())
        .ok_or_else(|| "That room is no longer in your list.".to_string())?;
    let self_sk = room
        .self_sk
        .clone()
        .ok_or_else(|| "Cannot export: the signing key for this room is not stored here.".to_string())?;
    let self_vk = self_sk.verifying_key();
    let self_id = MemberId::from(&self_vk);
    let params = room.room_params();
    let banned = room.room_state.members.banned_member_ids(
        &room.room_state.ban_evidence,
        &room.room_state.bans,
        &room.room_state.member_info,
        &params,
    );
    if banned.contains(&self_id) {
        return Err("Cannot export: this room does not list you as a member right now.".into());
    }
    let (authorized_member, invite_chain) = membership_record(&room, &self_sk).ok_or_else(|| {
        if room
            .room_state
            .provisional
            .entries
            .iter()
            .any(|e| e.provisional.member_vk == self_vk)
        {
            "You joined this room without an invitation, so you are a newcomer here. You can back up your identity once a member sponsors you.".to_string()
        } else {
            "Cannot export: this room does not list you as a member right now.".to_string()
        }
    })?;
    let room_name = river_core::ecies::unseal_bytes_with_secrets(
        &room.room_state.configuration.configuration.display.name,
        &room.secrets(),
    )
    .ok()
    .map(|b| String::from_utf8_lossy(&b).to_string());
    let member_info = room
        .self_member_info
        .clone()
        .or_else(|| room.room_state.member_info.canonical(self_id).cloned());
    let export = IdentityExport {
        room_owner: room.owner_vk,
        signing_key: self_sk,
        authorized_member,
        invite_chain,
        member_info,
        room_name,
        self_nickname: room.self_nickname.clone(),
        invitation_secrets: room
            .invitation_secrets
            .iter()
            .map(|(k, v)| (*k, *v))
            .collect(),
    };
    Ok(export.to_armored_string())
}

const TOKEN_BEGIN_WORDS: &str = "BEGINRIVERIDENTITY";
const TOKEN_END_WORDS: &str = "ENDRIVERIDENTITY";
const MIN_BARE_TOKEN_LEN: usize = 100;
const BASE58_ALPHABET: &str =
    "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

fn token_is_blank(c: char) -> bool {
    c.is_whitespace()
        || matches!(c, '\u{ad}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}'
            | '\u{2060}'..='\u{2069}' | '\u{feff}')
}

fn token_is_dash(c: char) -> bool {
    matches!(c, '-' | '\u{2010}'..='\u{2015}' | '\u{2212}')
}

fn squeezed(text: &str) -> String {
    text.chars()
        .filter(|&c| !token_is_blank(c) && !token_is_dash(c))
        .collect()
}

fn identity_token_body(pasted: &str) -> String {
    let text = squeezed(pasted);
    if text.matches(TOKEN_BEGIN_WORDS).count() > 1 {
        return text;
    }
    let after = text
        .split_once(TOKEN_BEGIN_WORDS)
        .map_or(text.as_str(), |(_, after)| after);
    after
        .split_once(TOKEN_END_WORDS)
        .map_or(after, |(body, _)| body)
        .to_string()
}

fn has_begin_line(pasted: &str) -> bool {
    pasted
        .lines()
        .any(|line| squeezed(line).starts_with(TOKEN_BEGIN_WORDS))
}

fn is_bare_token(text: &str) -> bool {
    text.len() >= MIN_BARE_TOKEN_LEN
        && text.chars().all(|c| BASE58_ALPHABET.contains(c))
}

fn identity_token_payload(pasted: &str) -> Result<String, String> {
    if pasted.chars().all(token_is_blank) {
        return Err("Paste an identity token.".into());
    }
    let whole = pasted.trim_matches(token_is_blank);
    if IdentityExport::from_armored_string(whole).is_ok() {
        return Ok(whole.to_string());
    }
    let body = identity_token_body(whole);
    if is_bare_token(&body) {
        return Ok(body);
    }
    let begins = has_begin_line(whole);
    if body.is_empty() && (begins || squeezed(whole) == TOKEN_END_WORDS) {
        return Err(
            "There is nothing between the BEGIN and END lines. Copy the whole token and try again."
                .into(),
        );
    }
    if !begins {
        return Err("This is not a Better River identity token. A token starts with the line -----BEGIN RIVER IDENTITY-----.".into());
    }
    let kept = whole
        .lines()
        .any(|line| !line.trim().is_empty() && !line.trim().starts_with("-----"));
    Ok(if kept { whole.to_string() } else { body })
}

fn parse_token(pasted: &str) -> Result<IdentityExport, String> {
    let payload = identity_token_payload(pasted)?;
    IdentityExport::from_armored_string(&payload).map_err(|e| format!("Invalid token: {e}"))
}

pub(crate) fn preview_identity_token_impl(token: &str) -> Result<String, String> {
    let export = parse_token(token)?;
    let vk = export.signing_key.verifying_key();
    let id = MemberId::from(&vk);
    let display = export
        .self_nickname
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| nickname::generate_default_nickname(&vk));
    Ok(json!({
        "roomId": room_id_of(&export.room_owner),
        "roomName": export.room_name,
        "identityId": member_id_string(&id),
        "displayName": display,
    })
    .to_string())
}

pub(crate) async fn import_identity_impl(token: &str) -> Result<String, String> {
    let export = parse_token(token)?;
    let owner = export.room_owner;
    let new_vk = export.signing_key.verifying_key();
    // Set aside the current identity in that room first, if it differs.
    let existing = STATE.with(|s| s.borrow().rooms.get(&owner.to_bytes()).cloned());
    if let Some(current) = existing.as_ref() {
        if let Some(current_vk) = current.self_vk() {
            if current_vk != new_vk {
                let current_copy = identity_copy(current);
                write_kept(&owner, &current_vk, &current_copy).await?;
                let current_id = MemberId::from(&current_vk);
                let mut sent = STATE.with(|s| room_outbound_store(&s.borrow().outbound_dms, &owner));
                sent.entries.retain(|e| e.sender == current_id);
                write_kept_dms(&owner, &current_vk, sent).await?;
                compact_upsert_kept(&owner, current_copy);
            }
        }
    }

    let mut heal_delta: Option<ChatRoomStateV1Delta> = None;
    let is_new_room = existing.is_none();
    if let Some(mut room) = existing {
        let imported_vk = new_vk;
        let key_changed = room.self_vk() != Some(imported_vk);
        room.self_sk = Some(export.signing_key.clone());
        room.self_vk = Some(imported_vk);
        if key_changed {
            room.self_authorized_member = Some(export.authorized_member.clone());
            room.invite_chain = export.invite_chain.clone();
            room.self_member_info = export.member_info.clone();
            room.self_nickname = export.self_nickname.clone();
            room.invitation_secrets = export
                .invitation_secrets
                .iter()
                .map(|(k, v)| (*k, *v))
                .collect();
        } else {
            if room.self_authorized_member.is_none() {
                room.self_authorized_member = Some(export.authorized_member.clone());
                room.invite_chain = export.invite_chain.clone();
            }
            room.self_member_info = match (room.self_member_info.take(), export.member_info.clone()) {
                (Some(l), Some(i)) if i.member_info.version > l.member_info.version => Some(i),
                (Some(l), _) => Some(l),
                (None, i) => i,
            };
            if export.self_nickname.is_some() {
                room.self_nickname = export.self_nickname.clone();
            }
            for (version, secret) in &export.invitation_secrets {
                room.invitation_secrets.entry(*version).or_insert(*secret);
            }
        }
        room.rebuild_private_actions();
        heal_delta = build_heal_delta(&mut room);
        STATE.with(|s| {
            s.borrow_mut()
                .rooms
                .insert(owner.to_bytes(), room);
        });
    } else {
        let mut initial_state = ChatRoomStateV1::default();
        if let Some(name) = export.room_name.as_ref() {
            initial_state.configuration.configuration.display =
                RoomDisplayMetadata::public(name.clone(), None);
        }
        let record = RoomRecord {
            owner_vk: owner,
            room_state: initial_state,
            self_sk: Some(export.signing_key.clone()),
            self_vk: Some(new_vk),
            contract_key: contract_key_for(&owner),
            last_read_message_id: None,
            self_authorized_member: Some(export.authorized_member.clone()),
            invite_chain: export.invite_chain.clone(),
            self_member_info: export.member_info.clone(),
            self_nickname: export.self_nickname.clone(),
            previous_contract_key: None,
            rekey_merge: Default::default(),
            own_purges: Default::default(),
            invitation_secrets: export
                .invitation_secrets
                .iter()
                .map(|(k, v)| (*k, *v))
                .collect(),
            topic: String::new(),
            pinned: false,
        };
        STATE.with(|s| {
            let mut s = s.borrow_mut();
            s.rooms.insert(owner.to_bytes(), record);
            s.current = Some(owner.to_bytes());
        });
    }
    restore_dms_for(&owner, &new_vk).await.ok();
    save_and_publish_room(&owner, heal_delta).await;
    if is_new_room {
        let _ = send_get_subscribe(&contract_key_for(&owner), true).await;
        let room_id = room_id_of(&owner);
        let owner_bytes = owner.to_bytes();
        STATE.with(|s| {
            let mut s = s.borrow_mut();
            s.current = Some(owner_bytes);
        });
        save_current_room_to_meta(&owner).await;
        notify_change();
        return Ok(room_id);
    }
    notify_change();
    Ok(room_id_of(&owner))
}

#[cfg(all(test, target_arch = "wasm32"))]
mod tests {
    use super::*;

    #[test]
    fn token_body_ignores_armor_dashes_and_whitespace() {
        let pasted = "-----BEGIN RIVER IDENTITY-----\nAbC dEf\n-----END RIVER IDENTITY-----";
        assert_eq!(identity_token_body(pasted), "AbCdEf");
    }

    #[test]
    fn name_normalization_ignores_case_and_spaces() {
        assert_eq!(normalized_name(" Alice  Smith "), "alicesmith");
    }

    #[test]
    fn generated_nickname_is_deterministic() {
        let sk = SigningKey::from_bytes(&[7u8; 32]);
        let vk = sk.verifying_key();
        let a = nickname::generate_default_nickname(&vk);
        let b = nickname::generate_default_nickname(&vk);
        assert_eq!(a, b);
        assert!(a.len() <= 20);
    }
}
