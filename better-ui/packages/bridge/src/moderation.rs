//! Member moderation: ban, deputies, newcomer sponsorship and the owner's
//! post-ban private-room secret rotation.

use super::*;
use river_core::room_state::admission::sponsor::{sponsor_delta, sponsor_preflight};
use river_core::room_state::ban::{AuthorizedUserBan, UserBan};
use river_core::room_state::member::{MembersDelta, MembersV1};
use river_core::room_state::member_info::MAX_DEPUTIES;

fn is_self_or_ancestor(room: &RoomRecord, self_id: MemberId, target: MemberId) -> bool {
    if self_id == target {
        return true;
    }
    let owner_id = MemberId::from(&room.owner_vk);
    let mut current = Some(self_id);
    let mut visited = HashSet::new();
    while let Some(id) = current {
        if id == target {
            return true;
        }
        if !visited.insert(id) {
            break;
        }
        if id == owner_id {
            break;
        }
        current = room
            .room_state
            .members
            .members
            .iter()
            .find(|m| m.member.id() == id)
            .map(|m| m.member.invited_by);
    }
    false
}

fn rotate_owner_secret_after_ban(
    room: &mut RoomRecord,
    sk: &SigningKey,
    excluded: &BTreeSet<MemberId>,
) -> Result<ChatRoomStateV1Delta, String> {
    if room.room_state.configuration.configuration.privacy_mode != PrivacyMode::Private {
        return Err("public room".into());
    }
    let owner = room.owner_vk;
    let current_version = room.room_state.secrets.current_version;
    let new_version = current_version
        .checked_add(1)
        .ok_or_else(|| "secret version overflow".to_string())?;
    if let Some(upgraded) = room.room_state.member_info.kem_key_upgrade(sk) {
        let parent = room.room_state.clone();
        let delta = ChatRoomStateV1Delta {
            member_info: Some(vec![upgraded.clone()]),
            ..Default::default()
        };
        room.room_state
            .apply_delta(&parent, &room.room_params(), &Some(delta))
            .map_err(|e| format!("could not publish the owner's encryption key: {e}"))?;
        room.self_member_info = Some(upgraded);
    }
    if !river_core::pq_secrets::owner_holds_key(sk, &room.room_state) {
        return Err("the owner's encryption key is not published yet".into());
    }
    let secret = river_core::key_derivation::derive_room_secret(&sk.to_bytes(), &owner, new_version);
    let distribution = river_core::pq_secrets::owner_distribution(
        sk,
        &room.room_state,
        Some((new_version, &secret)),
        excluded,
    );
    if distribution.owner_key_pending {
        return Err("the owner's encryption key is not published yet".into());
    }
    let record = SecretVersionRecordV1 {
        version: new_version,
        cipher_spec: river_core::room_state::privacy::RoomCipherSpec::Aes256Gcm,
        created_at: private::now_signed(),
    };
    let delta = ChatRoomStateV1Delta {
        secrets: Some(SecretsDelta {
            current_version: Some(new_version),
            new_versions: vec![AuthorizedSecretVersionRecord::new(record, sk)],
            new_encrypted_secrets: Vec::new(),
            new_encrypted_secrets_v2: distribution.blobs,
            new_member_key_wraps: distribution.wraps,
        }),
        ..Default::default()
    };
    let parent = room.room_state.clone();
    room.room_state
        .apply_delta(&parent, &room.room_params(), &Some(delta.clone()))
        .map_err(|e| format!("could not rotate the room secret: {e}"))?;
    room.invitation_secrets.insert(new_version, secret);
    Ok(delta)
}

pub(crate) async fn ban_member_impl(room_id: &str, member_id: &str) -> Result<(), String> {
    parse_room_id(room_id)?;
    let target = parse_member_id(member_id)?;
    let mut deltas: Vec<ChatRoomStateV1Delta> = Vec::new();
    with_room_mut(room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
        let self_vk = sk.verifying_key();
        let self_id = MemberId::from(&self_vk);
        let owner_id = MemberId::from(&room.owner_vk);
        if target == owner_id {
            return Err("The room owner can't be banned.".into());
        }
        let members_by_id = room.room_state.members.members_by_member_id();
        if !MembersV1::is_ban_authorized(
            self_id,
            target,
            &members_by_id,
            &room.room_state.member_info,
            owner_id,
        ) {
            return Err("You don't have permission to ban this member.".into());
        }
        if is_self_or_ancestor(room, self_id, target) {
            return Err("You can't ban yourself or someone you joined the room through.".into());
        }
        let ban = UserBan {
            owner_member_id: owner_id,
            banned_at: private::now_signed(),
            banned_user: target,
        };
        let authorized = AuthorizedUserBan::new(ban, self_id, &sk);
        let ban_delta = ChatRoomStateV1Delta {
            bans: Some(vec![authorized]),
            ..Default::default()
        };
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &room.room_params(), &Some(ban_delta.clone()))
            .map_err(|e| format!("could not ban this member: {e}"))?;
        deltas.push(ban_delta);
        if self_vk == room.owner_vk
            && room.room_state.configuration.configuration.privacy_mode == PrivacyMode::Private
        {
            let params = room.room_params();
            let excluded: BTreeSet<MemberId> = room
                .room_state
                .members
                .banned_member_ids(
                    &room.room_state.ban_evidence,
                    &room.room_state.bans,
                    &room.room_state.member_info,
                    &params,
                )
                .into_iter()
                .collect();
            if let Ok(delta) = rotate_owner_secret_after_ban(room, &sk, &excluded) {
                deltas.push(delta);
            }
        }
        room.rebuild_private_actions();
        Ok(())
    })?;
    let owner = parse_room_id(room_id)?;
    let _ = save_room_to_delegate(&owner).await;
    spawn_local(async move {
        for delta in deltas {
            let _ = send_delta(&owner, delta).await;
        }
        let _ = save_room_to_delegate(&owner).await;
    });
    notify_change();
    Ok(())
}

pub(crate) async fn set_deputy_impl(
    room_id: &str,
    member_id: &str,
    add: bool,
) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let target = parse_member_id(member_id)?;
    let delta = with_room_mut(room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
        let self_id = MemberId::from(&sk.verifying_key());
        let owner_id = MemberId::from(&room.owner_vk);
        if target == owner_id {
            return Err("The room owner is not a deputy target.".into());
        }
        if target == self_id {
            return Err("You can't change your own deputy status.".into());
        }
        if !room
            .room_state
            .members
            .members
            .iter()
            .any(|m| m.member.id() == target)
        {
            return Err("That member is no longer in the room.".into());
        }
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
            .ok_or_else(|| "Your name record isn't published in this room yet.".to_string())?;
        let mut deputies = canonical.member_info.deputies.clone();
        if add {
            let has_subtree = self_id == owner_id
                || room
                    .room_state
                    .members
                    .members
                    .iter()
                    .any(|m| m.member.invited_by == self_id);
            if !has_subtree {
                return Err("Only the owner or a member who invited others can deputize.".into());
            }
            if deputies.contains(&target) {
                return Err("That member is already your deputy.".into());
            }
            if deputies.len() >= MAX_DEPUTIES {
                return Err(format!("You already have the maximum of {MAX_DEPUTIES} deputies."));
            }
            deputies.push(target);
        } else {
            let Some(pos) = deputies.iter().position(|d| *d == target) else {
                return Err("That member is not your deputy.".into());
            };
            deputies.remove(pos);
        }
        let cached_version = room
            .self_member_info
            .as_ref()
            .map(|cached| cached.member_info.version)
            .unwrap_or(0);
        let version = canonical
            .member_info
            .version
            .max(cached_version)
            .checked_add(1)
            .ok_or_else(|| "Could not update deputies right now.".to_string())?;
        let info = MemberInfo {
            member_id: self_id,
            version,
            preferred_nickname: canonical.member_info.preferred_nickname.clone(),
            deputies,
            kem_public_key: river_core::pq_kem::published_kem_public_key(&sk),
        };
        let authorized = AuthorizedMemberInfo::new_with_member_key(info, &sk);
        let delta = ChatRoomStateV1Delta {
            member_info: Some(vec![authorized.clone()]),
            members: identity::rejoin_members_delta(room),
            ..Default::default()
        };
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &room.room_params(), &Some(delta.clone()))
            .map_err(|e| format!("could not update deputies: {e}"))?;
        if room
            .room_state
            .member_info
            .canonical(self_id)
            .map(|current| current.signature)
            != Some(authorized.signature)
        {
            return Err("This identity can't change deputies in this room right now.".into());
        }
        room.self_member_info = Some(authorized);
        room.rebuild_private_actions();
        Ok(delta)
    })?;
    let _ = save_room_to_delegate(&owner).await;
    spawn_local(async move {
        let _ = send_delta(&owner, delta).await;
        let _ = save_room_to_delegate(&owner).await;
    });
    notify_change();
    Ok(())
}

pub(crate) async fn sponsor_newcomer_impl(room_id: &str, member_id: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let target = parse_member_id(member_id)?;
    let delta = with_room_mut(room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or_else(|| "This browser doesn't hold the signing key for this room.".to_string())?;
        // Retry: the room already holds the member record from an earlier
        // sponsorship that did not reach the network; send that record again.
        if let Some(record) = room
            .room_state
            .members
            .members_by_member_id()
            .get(&target)
            .map(|m| (*m).clone())
        {
            return Ok(ChatRoomStateV1Delta {
                members: Some(MembersDelta::new(vec![record])),
                ..Default::default()
            });
        }
        let sponsor_vk = sk.verifying_key();
        let target_vk = sponsor_preflight(&room.room_state, &room.owner_vk, &sponsor_vk, target, None)
            .map_err(|why| why.to_string())?;
        let delta = sponsor_delta(&room.owner_vk, &sk, target_vk);
        let mut next = room.room_state.clone();
        next.apply_delta(&room.room_state, &room.room_params(), &Some(delta.clone()))
            .map_err(|e| format!("The room did not take the sponsorship: {e}"))?;
        if !next
            .members
            .members
            .iter()
            .any(|m| m.member.id() == target && m.member.member_vk == target_vk)
        {
            return Err("The room did not keep the new member.".into());
        }
        room.room_state = next;
        room.rebuild_private_actions();
        Ok(delta)
    })?;
    let _ = save_room_to_delegate(&owner).await;
    notify_change();
    send_delta(&owner, delta).await
}
