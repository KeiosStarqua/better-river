//!
//! Talks to the River backend (room contract + chat delegate) already deployed on
//! Freenet using the committed WASM bytes from `ui/public/contracts/` (the same
//! keys as upstream River / the legacy Dioxus client). Exposes a small async API
//! to the TypeScript store; room blobs are persisted in the same chat-delegate
//! keys/format the Dioxus client uses so both clients on one origin share rooms.

mod archive;
mod dm_ext;
mod identity;
mod moderation;
mod names;
mod nickname;
mod private;
mod public_room;

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::rc::Rc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ed25519_dalek::{Signer, SigningKey, VerifyingKey};
use freenet_scaffold::ComposableState;
use freenet_stdlib::client_api::{
    ClientError, ClientRequest, ContractRequest, ContractResponse, DelegateRequest, HostResponse,
    WebApi,
};
use freenet_stdlib::prelude::{
    ApplicationMessage, CodeHash, ContractCode, ContractContainer, ContractInstanceId, ContractKey,
    ContractWasmAPIVersion, Delegate, DelegateCode, DelegateContainer, DelegateKey,
    DelegateWasmAPIVersion, InboundDelegateMsg, OutboundDelegateMsg, Parameters, UpdateData,
    WrappedContract, WrappedState,
};
use futures::channel::{mpsc, oneshot};
use futures::future::{select, Either};
use futures::StreamExt;
use river_core::chat_delegate::{
    CasStoreResult, ChatDelegateKey, ChatDelegateRequestMsg, ChatDelegateResponseMsg,
    OutboundDmEntry, OutboundDmStore, OUTBOUND_DMS_STORAGE_KEY,
};
use river_core::room_state::admission::{
    admission_delta, admission_status, admits_by_pow, assemble_provisional,
    provisional_signing_bytes, AdmissionRequirements, AdmissionStatus, PowSolver, PowStep,
};
use river_core::room_state::configuration::{AuthorizedConfigurationV1, Configuration};
use river_core::room_state::content::ActionContentV1;
use river_core::room_state::direct_messages::{
    compose_direct_message, open_direct_message_in, AuthorizedDirectMessage, DirectMessagesDelta,
    PurgeToken, MAX_DM_MESSAGES_PER_PAIR,
};
use river_core::room_state::dm_body::{decode_body, encode_body, DirectMessageBody};
use river_core::own_purges::OwnPurges;
use river_core::room_state::member::{AuthorizedMember, Member, MemberId, MembersDelta};
use river_core::room_state::member_info::{AuthorizedMemberInfo, MemberInfo};
use river_core::room_state::message::{AuthorizedMessageV1, MessageId, MessageV1, RoomMessageBody};
use river_core::room_state::privacy::{PrivacyMode, RoomDisplayMetadata, SealedBytes};
use river_core::room_state::provisional::{AdmissionEvidence, ProvisionalMember};
use river_core::room_state::secret::{
    AuthorizedSecretVersionRecord, SecretVersionRecordV1, SecretsDelta,
};
use river_core::room_state::{ChatRoomParametersV1, ChatRoomStateV1, ChatRoomStateV1Delta};
use river_core::stored_rooms;
use river_discover::atlas::{Availability, RoomHit};
use river_discover::{Answer, DiscoverIndex, Effects, Session};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{spawn_local, JsFuture};

const ROOM_CONTRACT_WASM: &[u8] =
    include_bytes!("../../../../ui/public/contracts/room_contract.wasm");
const CHAT_DELEGATE_WASM: &[u8] =
    include_bytes!("../../../../ui/public/contracts/chat_delegate.wasm");

const ROOMS_META_KEY: &[u8] = b"rooms_meta";
const MENTIONS_READ_KEY: &[u8] = b"river_mentions_read_v1";
const DM_READ_KEY: &[u8] = b"river_dm_last_seen_v1";
const ROOM_KEY_PREFIX: &str = "room:";
/// Same delegate keys as the Dioxus client so identities kept by either app
/// can be switched back in the other (`archived_recovery.rs`).
const KEPT_IDENTITY_PREFIX: &[u8] = b"river_kept_identity:";
const KEPT_DMS_PREFIX: &[u8] = b"river_kept_dms:";

fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de> + Default,
{
    Ok(Option::<T>::deserialize(deserializer)?.unwrap_or_default())
}

/// Mirrors the Dioxus `RoomData::rekey_merge` field so room and kept-identity
/// blobs remain interchangeable between the two clients.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct RekeyMerge {
    #[serde(default)]
    owed: Vec<ContractKey>,
    #[serde(default)]
    previous_queued: Option<ContractKey>,
    #[serde(default)]
    first_owed_at: Option<u64>,
    #[serde(default)]
    unfinished_loads: u32,
}

fn now_millis() -> f64 {
    js_sys::Date::now()
}

fn now_system_time() -> SystemTime {
    let ms = now_millis();
    let ms = if ms.is_finite() && ms > 0.0 {
        ms as u64
    } else {
        0
    };
    UNIX_EPOCH + Duration::from_millis(ms)
}

fn unix_now_secs() -> u64 {
    now_system_time()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn to_cbor<T: Serialize>(value: &T) -> Vec<u8> {
    let mut out = Vec::new();
    ciborium::ser::into_writer(value, &mut out).expect("CBOR serialization");
    out
}

fn from_cbor<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
    ciborium::de::from_reader(bytes).map_err(|e| format!("CBOR decode: {e}"))
}

fn sleep(ms: i32) -> impl std::future::Future<Output = ()> {
    let promise = js_sys::Promise::new(&mut |resolve, _reject| {
        if let Some(window) = web_sys::window() {
            let _ = window.set_timeout_with_callback_and_timeout_and_arguments_0(&resolve, ms);
        }
    });
    async move {
        let _ = JsFuture::from(promise).await;
    }
}

async fn wait_timeout<F: std::future::Future>(fut: F, ms: i32) -> Option<F::Output> {
    match select(Box::pin(fut), Box::pin(sleep(ms))).await {
        Either::Left((out, _)) => Some(out),
        Either::Right(_) => None,
    }
}

fn delegate_key() -> DelegateKey {
    let code = DelegateCode::from(CHAT_DELEGATE_WASM.to_vec());
    let params = Parameters::from(Vec::<u8>::new());
    let delegate = Delegate::from((&code, &params));
    delegate.key().clone()
}

fn delegate_container() -> DelegateContainer {
    let code = DelegateCode::from(CHAT_DELEGATE_WASM.to_vec());
    let params = Parameters::from(Vec::<u8>::new());
    let delegate = Delegate::from((&code, &params));
    DelegateContainer::Wasm(DelegateWasmAPIVersion::V1(delegate))
}

fn contract_code() -> ContractCode<'static> {
    ContractCode::from(ROOM_CONTRACT_WASM.to_vec())
}

fn contract_key_for(owner_vk: &VerifyingKey) -> ContractKey {
    let params = Parameters::from(to_cbor(&ChatRoomParametersV1 { owner: *owner_vk }));
    ContractKey::from_params_and_code(params, &contract_code())
}

fn b58(bytes: &[u8]) -> String {
    bs58::encode(bytes).into_string()
}

fn member_id_string(id: &MemberId) -> String {
    b58(&id.0 .0.to_le_bytes())
}

fn message_id_string(id: &MessageId) -> String {
    b58(&id.0 .0.to_le_bytes())
}

fn parse_message_id(s: &str) -> Result<MessageId, String> {
    let bytes = bs58::decode(s)
        .into_vec()
        .map_err(|e| format!("bad message id: {e}"))?;
    let arr: [u8; 8] = bytes
        .try_into()
        .map_err(|_| "bad message id length".to_string())?;
    Ok(MessageId(freenet_scaffold::util::FastHash(
        i64::from_le_bytes(arr),
    )))
}

fn parse_member_id(s: &str) -> Result<MemberId, String> {
    let bytes = bs58::decode(s)
        .into_vec()
        .map_err(|e| format!("bad member id: {e}"))?;
    let arr: [u8; 8] = bytes
        .try_into()
        .map_err(|_| "bad member id length".to_string())?;
    Ok(MemberId(freenet_scaffold::util::FastHash(
        i64::from_le_bytes(arr),
    )))
}

fn room_id_of(owner_vk: &VerifyingKey) -> String {
    b58(owner_vk.as_bytes())
}

fn parse_room_id(room_id: &str) -> Result<VerifyingKey, String> {
    let bytes = bs58::decode(room_id)
        .into_vec()
        .map_err(|e| format!("bad room id: {e}"))?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "bad room id length".to_string())?;
    VerifyingKey::from_bytes(&arr).map_err(|e| format!("bad room key: {e}"))
}

/// One room as the legacy Dioxus `RoomData` stores it (same field names so the
/// CBOR blob is interchangeable with the Dioxus client on this origin).
#[derive(Clone, Serialize, Deserialize)]
struct RoomRecord {
    owner_vk: VerifyingKey,
    room_state: ChatRoomStateV1,
    #[serde(default)]
    self_sk: Option<SigningKey>,
    #[serde(default)]
    self_vk: Option<VerifyingKey>,
    contract_key: ContractKey,
    #[serde(default)]
    last_read_message_id: Option<MessageId>,
    #[serde(default)]
    self_authorized_member: Option<AuthorizedMember>,
    #[serde(default)]
    invite_chain: Vec<AuthorizedMember>,
    #[serde(default)]
    self_member_info: Option<AuthorizedMemberInfo>,
    #[serde(default)]
    self_nickname: Option<String>,
    #[serde(default)]
    previous_contract_key: Option<ContractKey>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    rekey_merge: RekeyMerge,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    own_purges: OwnPurges,
    #[serde(default)]
    invitation_secrets: BTreeMap<u32, [u8; 32]>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    topic: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pinned: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Clone, Serialize, Deserialize)]
enum RoomSlotWire {
    Present(Box<RoomRecord>),
    Tombstone,
}

impl RoomRecord {
    fn self_vk(&self) -> Option<VerifyingKey> {
        self.self_sk
            .as_ref()
            .map(|sk| sk.verifying_key())
            .or(self.self_vk)
    }

    fn invitation_secrets_map(&self) -> HashMap<u32, [u8; 32]> {
        self.invitation_secrets
            .iter()
            .map(|(k, v)| (*k, *v))
            .collect()
    }

    fn secrets(&self) -> HashMap<u32, [u8; 32]> {
        match (&self.self_sk, self.self_vk()) {
            (Some(sk), _) => private::collect_secrets_for_room(
                &self.room_state,
                &self.owner_vk,
                sk,
                &self.invitation_secrets_map(),
            ),
            _ => HashMap::new(),
        }
    }

    fn room_params(&self) -> ChatRoomParametersV1 {
        ChatRoomParametersV1 {
            owner: self.owner_vk,
        }
    }

    /// Re-derive action state with the private action bodies decrypted; the
    /// contract-side rebuild only reads public action messages.
    fn rebuild_private_actions(&mut self) {
        if self.room_state.configuration.configuration.privacy_mode != PrivacyMode::Private {
            return;
        }
        let secrets = self.secrets();
        let mut decrypted = HashMap::new();
        for msg in &self.room_state.recent_messages.messages {
            if msg.message.content.is_action() {
                if let Some((_content_type, data)) =
                    decode_body_text(&msg.message.content, &secrets)
                {
                    decrypted.insert(msg.id(), data);
                }
            }
        }
        self.room_state
            .recent_messages
            .rebuild_actions_state_with_decrypted(&decrypted);
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Status {
    Connecting,
    Connected,
    Disconnected,
    Error,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Status::Connecting => "connecting",
            Status::Connected => "connected",
            Status::Disconnected => "disconnected",
            Status::Error => "error",
        }
    }
}

struct JoinState {
    owner_id: String,
    phase: &'static str,
    tried: u64,
    expected: f64,
}

#[derive(Clone)]
enum OutboxState {
    Sending,
    Failed(String),
}

/// A room send waiting to be committed. Held outside `room_state` until the
/// node accepts the delta, so a retry can seal the message again under the
/// room's current secret without leaving a stale message behind.
#[derive(Clone)]
struct OutboxEntry {
    id: u64,
    owner: VerifyingKey,
    author_sk: SigningKey,
    author_id: MemberId,
    author_name: String,
    text: String,
    reply_to: Option<MessageId>,
    reply_author_name: Option<String>,
    reply_preview: Option<String>,
    timestamp_ms: i64,
    state: OutboxState,
    /// Set once the signed delta is built, so an incoming echo of that delta can
    /// retire the pending row before `send_delta` finishes waiting for its ack.
    committed_id: Option<MessageId>,
}

struct State {
    status: Status,
    error: Option<String>,
    rooms: BTreeMap<[u8; 32], RoomRecord>,
    room_order: Vec<[u8; 32]>,
    kept: BTreeMap<[u8; 32], Vec<RoomRecord>>,
    current: Option<[u8; 32]>,
    loaded: bool,
    change_cb: Option<js_sys::Function>,
    outbound_dms: OutboundDmStore,
    read_mentions: HashSet<String>,
    discover: DiscoverIndex,
    join: Option<JoinState>,
    dm_last_seen: HashMap<(String, String), u64>,
    viewed: Option<public_room::ViewedRoomState>,
    archive: archive::ArchiveUiState,
    outbox: Vec<OutboxEntry>,
    outbox_seq: u64,
}

impl Default for State {
    fn default() -> Self {
        Self {
            status: Status::Disconnected,
            error: None,
            rooms: BTreeMap::new(),
            room_order: Vec::new(),
            kept: BTreeMap::new(),
            current: None,
            loaded: false,
            change_cb: None,
            outbound_dms: OutboundDmStore::default(),
            read_mentions: HashSet::new(),
            discover: DiscoverIndex::Loading,
            join: None,
            dm_last_seen: HashMap::new(),
            viewed: None,
            archive: archive::ArchiveUiState::default(),
            outbox: Vec::new(),
            outbox_seq: 0,
        }
    }
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
    static DISCOVER_SESSION: RefCell<Option<Session>> = RefCell::new(None);
    static WEB_API: Rc<RefCell<Option<WebApi>>> = Rc::new(RefCell::new(None));
    static INBOX_TX: RefCell<Option<mpsc::UnboundedSender<Result<HostResponse, ClientError>>>> = RefCell::new(None);
    static PENDING_DELEGATE: RefCell<HashMap<Vec<u8>, oneshot::Sender<ChatDelegateResponseMsg>>> = RefCell::new(HashMap::new());
    static PENDING_LEGACY_DELEGATE: RefCell<HashMap<Vec<u8>, oneshot::Sender<ChatDelegateResponseMsg>>> = RefCell::new(HashMap::new());
    static PENDING_GET: RefCell<HashMap<Vec<u8>, oneshot::Sender<Result<Vec<u8>, String>>>> = RefCell::new(HashMap::new());
    static PENDING_PUT: RefCell<HashMap<Vec<u8>, Vec<oneshot::Sender<()>>>> = RefCell::new(HashMap::new());
    static PENDING_UPDATE: RefCell<HashMap<Vec<u8>, Vec<oneshot::Sender<()>>>> = RefCell::new(HashMap::new());
    static REGISTER_ACK: RefCell<Option<oneshot::Sender<()>>> = RefCell::new(None);
    static SWITCHING: Cell<bool> = Cell::new(false);
    static OUTBOX_BUSY: Cell<bool> = Cell::new(false);
    static CONNECT_GEN: Cell<u64> = Cell::new(0);
    static MANUAL_GEN: Cell<u64> = Cell::new(0);
    static CONNECT_URL: RefCell<Option<String>> = RefCell::new(None);
    static RECONNECT_PENDING: Cell<bool> = Cell::new(false);
}

fn set_status(status: Status, error: Option<String>) {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.status = status;
        s.error = error;
    });
    notify_change();
}

fn notify_change() {
    let cb = STATE.with(|s| s.borrow().change_cb.clone());
    if let Some(cb) = cb {
        let _ = cb.call0(&JsValue::NULL);
    }
}

async fn send_request(req: ClientRequest<'static>) -> Result<(), String> {
    let api = WEB_API.with(|api| api.clone());
    let mut guard = api.borrow_mut();
    let Some(web_api) = guard.as_mut() else {
        return Err("not connected".to_string());
    };
    web_api.send(req).await.map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Delegate RPC
// ---------------------------------------------------------------------------

fn corr_prefix(prefix: &[u8], key: &ChatDelegateKey) -> Vec<u8> {
    let mut k = prefix.to_vec();
    k.extend_from_slice(key.as_bytes());
    k
}

fn request_correlation(request: &ChatDelegateRequestMsg) -> Vec<u8> {
    match request {
        ChatDelegateRequestMsg::GetRequest { key }
        | ChatDelegateRequestMsg::StoreRequest { key, .. }
        | ChatDelegateRequestMsg::DeleteRequest { key } => key.as_bytes().to_vec(),
        ChatDelegateRequestMsg::ListRequest => b"__list_request__".to_vec(),
        ChatDelegateRequestMsg::GetVersionedRequest { key } => {
            corr_prefix(b"__get_versioned__:", key)
        }
        ChatDelegateRequestMsg::CasStoreRequest { key, .. } => corr_prefix(b"__cas_store__:", key),
        ChatDelegateRequestMsg::StoreSigningKey { room_key, .. } => {
            let mut k = b"__signing_key:".to_vec();
            k.extend_from_slice(room_key);
            k
        }
        ChatDelegateRequestMsg::GetPublicKey { room_key } => {
            let mut k = b"__public_key:".to_vec();
            k.extend_from_slice(room_key);
            k
        }
        _ => Vec::new(),
    }
}

fn response_correlation(response: &ChatDelegateResponseMsg) -> Option<Vec<u8>> {
    match response {
        ChatDelegateResponseMsg::GetResponse { key, .. }
        | ChatDelegateResponseMsg::StoreResponse { key, .. }
        | ChatDelegateResponseMsg::DeleteResponse { key, .. } => Some(key.as_bytes().to_vec()),
        ChatDelegateResponseMsg::GetVersionedResponse { key, .. } => {
            Some(corr_prefix(b"__get_versioned__:", key))
        }
        ChatDelegateResponseMsg::CasStoreResponse { key, .. } => {
            Some(corr_prefix(b"__cas_store__:", key))
        }
        ChatDelegateResponseMsg::ListResponse { .. } => Some(b"__list_request__".to_vec()),
        _ => None,
    }
}

async fn delegate_rpc(
    request: ChatDelegateRequestMsg,
    timeout_ms: i32,
) -> Result<ChatDelegateResponseMsg, String> {
    let corr = request_correlation(&request);
    if corr.is_empty() {
        return Err("unsupported delegate request".to_string());
    }
    let payload = to_cbor(&request);
    let app_msg = ApplicationMessage::new(payload);
    let delegate_request = DelegateRequest::ApplicationMessages {
        key: delegate_key(),
        params: Parameters::from(Vec::<u8>::new()),
        inbound: vec![InboundDelegateMsg::ApplicationMessage(app_msg)],
    };
    let (tx, rx) = oneshot::channel();
    PENDING_DELEGATE.with(|m| m.borrow_mut().insert(corr.clone(), tx));
    if let Err(e) = send_request(ClientRequest::DelegateOp(delegate_request)).await {
        PENDING_DELEGATE.with(|m| m.borrow_mut().remove(&corr));
        return Err(format!("delegate send failed: {e}"));
    }
    match wait_timeout(rx, timeout_ms).await {
        Some(Ok(response)) => Ok(response),
        Some(Err(_)) => Err("delegate request cancelled".to_string()),
        None => {
            PENDING_DELEGATE.with(|m| m.borrow_mut().remove(&corr));
            Err("timeout waiting for delegate response".to_string())
        }
    }
}

async fn delegate_get_versioned(key: &[u8]) -> Result<(Option<Vec<u8>>, u64), String> {
    match delegate_rpc(
        ChatDelegateRequestMsg::GetVersionedRequest {
            key: ChatDelegateKey::new(key.to_vec()),
        },
        10_000,
    )
    .await?
    {
        ChatDelegateResponseMsg::GetVersionedResponse {
            value, generation, ..
        } => Ok((value, generation)),
        other => Err(format!("unexpected delegate response: {other:?}")),
    }
}

async fn delegate_cas_store(
    key: &[u8],
    value: Vec<u8>,
    expected_generation: u64,
) -> Result<CasStoreResult, String> {
    match delegate_rpc(
        ChatDelegateRequestMsg::CasStoreRequest {
            key: ChatDelegateKey::new(key.to_vec()),
            value,
            expected_generation,
        },
        15_000,
    )
    .await?
    {
        ChatDelegateResponseMsg::CasStoreResponse { result, .. } => Ok(result),
        other => Err(format!("unexpected delegate response: {other:?}")),
    }
}

/// Read-modify-write one delegate key with CAS retries.
async fn delegate_update<F>(key: &[u8], max_attempts: u32, mut update: F) -> Result<(), String>
where
    F: FnMut(Option<&[u8]>) -> Result<Option<Vec<u8>>, String>,
{
    for _ in 0..max_attempts {
        let (current, generation) = delegate_get_versioned(key).await?;
        let Some(next) = update(current.as_deref())? else {
            return Ok(());
        };
        match delegate_cas_store(key, next, generation).await? {
            CasStoreResult::Stored { .. } => return Ok(()),
            CasStoreResult::Conflict { .. } => continue,
            CasStoreResult::Failed(e) => return Err(format!("delegate store failed: {e}")),
        }
    }
    Err("delegate CAS retries exhausted".to_string())
}

async fn save_room_to_delegate(owner: &VerifyingKey) -> Result<(), String> {
    save_room_to_delegate_with(owner, false).await
}

async fn save_room_to_delegate_with(
    owner: &VerifyingKey,
    force_identity_change: bool,
) -> Result<(), String> {
    let record = STATE.with(|s| s.borrow().rooms.get(&owner.to_bytes()).cloned());
    let Some(record) = record else {
        return Ok(());
    };
    let blob = to_cbor(&RoomSlotWire::Present(Box::new(record)));
    let key = stored_rooms::room_storage_key(owner);
    delegate_update(&key, 8, |current| {
        match current {
            Some(bytes) if bytes == blob.as_slice() => Ok(None),
            Some(bytes) => match stored_rooms::decode_room_slot(bytes) {
                Ok(stored_rooms::StoredRoomSlot::Present(stored)) => {
                    // Preserve a newer identity written by another tab unless
                    // this operation is an explicit identity switch/import.
                    if !force_identity_change {
                        let mine = STATE.with(|s| {
                            s.borrow()
                                .rooms
                                .get(&owner.to_bytes())
                                .and_then(|r| r.self_vk())
                        });
                        if mine.is_some() && stored.self_verifying_key() != mine {
                            return Err("room already stored under another identity".to_string());
                        }
                    }
                    Ok(Some(blob.clone()))
                }
                Ok(stored_rooms::StoredRoomSlot::Tombstone) | Err(_) => Ok(Some(blob.clone())),
            },
            None => Ok(Some(blob.clone())),
        }
    })
    .await
}

async fn delegate_get(key: &[u8]) -> Result<Option<Vec<u8>>, String> {
    let (value, _) = delegate_get_versioned(key).await?;
    Ok(value)
}

async fn delegate_put(key: &[u8], value: Vec<u8>) -> Result<(), String> {
    delegate_update(key, 8, |_| Ok(Some(value.clone()))).await
}

async fn save_current_room_to_meta(owner: &VerifyingKey) {
    let key = ROOMS_META_KEY;
    let _ = delegate_update(key, 8, |current| {
        stored_rooms::meta_with_current_room(current, owner)
    })
    .await;
}

// ---------------------------------------------------------------------------
// Discover (Atlas public room index)
// ---------------------------------------------------------------------------

struct DiscoverFx;

impl Effects for DiscoverFx {
    fn get(&mut self, id: ContractInstanceId, subscribe: bool) {
        spawn_local(async move {
            let request = ClientRequest::ContractOp(ContractRequest::Get {
                key: id,
                return_contract_code: false,
                subscribe,
                blocking_subscribe: false,
            });
            if let Err(e) = send_request(request).await {
                web_sys::console::warn_1(&JsValue::from_str(&format!(
                    "better-river bridge: discover GET failed to send: {e}"
                )));
            }
        });
    }

    fn set_view(&mut self, view: DiscoverIndex) {
        STATE.with(|s| s.borrow_mut().discover = view);
        notify_change();
    }

    fn after(&mut self, delay_ms: u64, timer: river_discover::Timer) {
        spawn_local(async move {
            sleep(delay_ms.min(i32::MAX as u64) as i32).await;
            with_discover(|s, fx| s.on_timer(timer, fx));
        });
    }
}

fn with_discover<R>(f: impl FnOnce(&mut Session, &mut DiscoverFx) -> R) -> Option<R> {
    DISCOVER_SESSION.with(|cell| {
        let mut guard = cell.borrow_mut();
        if guard.is_none() {
            *guard = river_discover::atlas_session();
        }
        guard.as_mut().map(|session| f(session, &mut DiscoverFx))
    })
}

fn discover_claims(id: &ContractInstanceId) -> bool {
    DISCOVER_SESSION.with(|cell| {
        cell.borrow()
            .as_ref()
            .is_some_and(|session| session.claims(id))
    })
}

fn discover_deliver(id: &ContractInstanceId, answer: Answer<'_>) -> bool {
    DISCOVER_SESSION.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some(session) = guard.as_mut() else {
            return false;
        };
        if !session.claims(id) {
            return false;
        }
        session.on_answer(id, answer, &mut DiscoverFx);
        true
    })
}

fn discover_deliver_update(id: &ContractInstanceId, update: &UpdateData<'static>) -> bool {
    if !discover_claims(id) {
        return false;
    }
    match update {
        UpdateData::State(bytes) => discover_deliver(id, Answer::State(bytes.as_ref())),
        UpdateData::StateAndDelta { state, .. } => {
            discover_deliver(id, Answer::State(state.as_ref()))
        }
        _ => discover_deliver(id, Answer::Delta),
    }
}

#[wasm_bindgen]
pub fn discover_open() {
    let _ = with_discover(|session, fx| session.open(fx));
}

#[wasm_bindgen]
pub fn discover_close() {
    let _ = with_discover(|session, _| session.close());
}

#[wasm_bindgen]
pub fn discover_retry() {
    let _ = with_discover(|session, fx| {
        session.close();
        session.open(fx);
    });
}

fn availability_str(a: Availability) -> &'static str {
    match a {
        Availability::Live => "live",
        Availability::Unreachable => "unreachable",
        Availability::Stale => "stale",
        Availability::Unknown => "unknown",
    }
}

fn room_hit_json(hit: &RoomHit, joined: bool) -> Value {
    let owner_bytes = bs58::decode(&hit.owner_key).into_vec().unwrap_or_default();
    json!({
        "id": hit.owner_key,
        "ownerKey": hit.owner_key,
        "name": hit.title,
        "description": hit.snippet,
        "tags": hit.tags,
        "featured": hit.featured,
        "availability": availability_str(hit.availability),
        "addedAt": hit.added_at,
        "lastVerifiedAt": hit.last_verified_at,
        "avatarHue": hue_from_bytes(&owner_bytes),
        "joined": joined,
    })
}

fn discover_snapshot_json(joined_ids: &HashSet<String>) -> Value {
    let view = STATE.with(|s| s.borrow().discover.clone());
    match view {
        DiscoverIndex::Loading => json!({ "state": "loading", "rooms": [] }),
        DiscoverIndex::Unavailable(_) => json!({ "state": "error", "rooms": [] }),
        DiscoverIndex::Empty => json!({ "state": "empty", "rooms": [] }),
        DiscoverIndex::Hidden => json!({ "state": "hidden", "rooms": [] }),
        DiscoverIndex::Ready(hits) => json!({
            "state": "ready",
            "rooms": hits
                .iter()
                .map(|hit| room_hit_json(hit, joined_ids.contains(&hit.owner_key)))
                .collect::<Vec<_>>(),
        }),
    }
}

// ---------------------------------------------------------------------------
// Response handling
// ---------------------------------------------------------------------------

fn is_missing_delegate_error(error: &ClientError) -> bool {
    use freenet_stdlib::client_api::{DelegateError, ErrorKind, RequestError};
    matches!(
        error.kind(),
        ErrorKind::RequestError(RequestError::DelegateError(DelegateError::Missing(_)))
    ) || error.to_string().to_lowercase().contains("missing delegate")
}

async fn handle_response(result: Result<HostResponse, ClientError>) {
    let response = match result {
        Ok(r) => r,
        Err(e) => {
            // Legacy delegate probes (archive::auto_look) hit generations this
            // node doesn't have; that is not a connection failure.
            if is_missing_delegate_error(&e) {
                return;
            }
            set_status(Status::Error, Some(e.to_string()));
            return;
        }
    };
    match response {
        HostResponse::DelegateResponse { key, values } => {
            if key == delegate_key() && values.is_empty() {
                REGISTER_ACK.with(|a| {
                    if let Some(tx) = a.borrow_mut().take() {
                        let _ = tx.send(());
                    }
                });
                return;
            }
            if key != delegate_key() {
                let key_bytes = key.bytes().to_vec();
                for value in values {
                    if let OutboundDelegateMsg::ApplicationMessage(app_msg) = value {
                        if let Ok(resp) = from_cbor::<ChatDelegateResponseMsg>(&app_msg.payload) {
                            let waiter = PENDING_LEGACY_DELEGATE
                                .with(|m| m.borrow_mut().remove(&key_bytes));
                            if let Some(tx) = waiter {
                                let _ = tx.send(resp);
                            }
                        }
                    }
                }
                return;
            }
            for value in values {
                if let OutboundDelegateMsg::ApplicationMessage(app_msg) = value {
                    if let Ok(resp) = from_cbor::<ChatDelegateResponseMsg>(&app_msg.payload) {
                        if let Some(corr) = response_correlation(&resp) {
                            let waiter = PENDING_DELEGATE.with(|m| m.borrow_mut().remove(&corr));
                            if let Some(tx) = waiter {
                                let _ = tx.send(resp);
                            }
                        }
                    }
                }
            }
        }
        HostResponse::ContractResponse(contract_response) => match contract_response {
            ContractResponse::GetResponse { key, state, .. } => {
                let id = key.id().as_bytes().to_vec();
                let bytes = state.to_vec();
                let waiter = PENDING_GET.with(|m| m.borrow_mut().remove(&id));
                if let Some(tx) = waiter {
                    let _ = tx.send(Ok(bytes));
                } else if !discover_deliver(key.id(), Answer::State(&bytes)) {
                    merge_network_state_for_contract(&id, &bytes);
                }
            }
            ContractResponse::NotFound { instance_id } => {
                let id = instance_id.as_bytes().to_vec();
                let waiter = PENDING_GET.with(|m| m.borrow_mut().remove(&id));
                if let Some(tx) = waiter {
                    let _ = tx.send(Err("not found".to_string()));
                } else {
                    let _ = discover_deliver(&instance_id, Answer::NotFound);
                }
            }
            ContractResponse::UpdateNotification { key, update } => {
                let id = key.id().as_bytes().to_vec();
                if !discover_deliver_update(key.id(), &update) {
                    apply_update_notification(&id, update);
                }
            }
            ContractResponse::PutResponse { key } => {
                let id = key.id().as_bytes().to_vec();
                let waiters = PENDING_PUT.with(|m| m.borrow_mut().remove(&id));
                if let Some(waiters) = waiters {
                    for tx in waiters {
                        let _ = tx.send(());
                    }
                }
            }
            ContractResponse::UpdateResponse { key, .. } => {
                let id = key.id().as_bytes().to_vec();
                let waiters = PENDING_UPDATE.with(|m| m.borrow_mut().remove(&id));
                if let Some(waiters) = waiters {
                    for tx in waiters {
                        let _ = tx.send(());
                    }
                }
            }
            ContractResponse::SubscribeResponse { key, subscribed } => {
                let id = key.id().as_bytes().to_vec();
                if discover_claims(key.id()) {
                    // Discover pointer/index contracts are never re-seeded.
                } else if !subscribed {
                    // Contract unknown to node: re-seed owned rooms.
                    maybe_reseed(&id);
                }
            }
            _ => {}
        },
        HostResponse::Ok => {}
        _ => {}
    }
}

fn find_room_owner_for_contract(contract_id: &[u8]) -> Option<VerifyingKey> {
    STATE.with(|s| {
        s.borrow()
            .rooms
            .values()
            .find(|r| r.contract_key.id().as_bytes() == contract_id)
            .map(|r| r.owner_vk)
    })
}

fn merge_network_state_for_contract(contract_id: &[u8], bytes: &[u8]) {
    let Some(owner) = find_room_owner_for_contract(contract_id) else {
        return;
    };
    let state: ChatRoomStateV1 = match from_cbor(bytes) {
        Ok(s) => s,
        Err(e) => {
            web_sys::console::warn_1(&JsValue::from_str(&format!(
                "better-river bridge: bad room state from {owner:?}: {e}"
            )));
            return;
        }
    };
    let owner_bytes = owner.to_bytes();
    let changed = STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(room) = s.rooms.get_mut(&owner_bytes) else {
            return false;
        };
        let params = room.room_params();
        let before = match to_cbor(&room.room_state) {
            b => b,
        };
        if let Err(e) = room.room_state.merge_from(&params, &state) {
            web_sys::console::warn_1(&JsValue::from_str(&format!(
                "better-river bridge: merge failed for {owner:?}: {e}"
            )));
            return false;
        }
        let after = to_cbor(&room.room_state);
        if before != after {
            room.rebuild_private_actions();
            true
        } else {
            false
        }
    });
    if changed {
        spawn_local(async move {
            let _ = save_room_to_delegate(&owner).await;
        });
        notify_change();
    }
}

fn apply_update_notification(contract_id: &[u8], update: UpdateData<'static>) {
    let Some(owner) = find_room_owner_for_contract(contract_id) else {
        return;
    };
    let owner_bytes = owner.to_bytes();
    let mut changed = false;
    match update {
        UpdateData::State(state_bytes) => {
            if let Ok(new_state) = from_cbor::<ChatRoomStateV1>(&state_bytes) {
                changed = merge_state_into_room(owner_bytes, &new_state);
            }
        }
        UpdateData::Delta(delta_bytes) => {
            if let Ok(delta) = from_cbor::<ChatRoomStateV1Delta>(&delta_bytes) {
                changed = apply_delta_to_room(owner_bytes, delta);
            }
        }
        UpdateData::StateAndDelta { state, delta } => {
            if let Ok(new_state) = from_cbor::<ChatRoomStateV1>(&state) {
                changed = merge_state_into_room(owner_bytes, &new_state);
            }
            if let Ok(delta) = from_cbor::<ChatRoomStateV1Delta>(&delta) {
                changed |= apply_delta_to_room(owner_bytes, delta);
            }
        }
        _ => {}
    }
    if changed {
        spawn_local(async move {
            let _ = save_room_to_delegate(&owner).await;
        });
        notify_change();
    }
}

fn merge_state_into_room(owner_bytes: [u8; 32], new_state: &ChatRoomStateV1) -> bool {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(room) = s.rooms.get_mut(&owner_bytes) else {
            return false;
        };
        let params = room.room_params();
        let before = to_cbor(&room.room_state);
        if let Err(e) = room.room_state.merge_from(&params, new_state) {
            web_sys::console::warn_1(&JsValue::from_str(&format!("bridge merge failed: {e}")));
            return false;
        }
        let changed = to_cbor(&room.room_state) != before;
        if changed {
            room.rebuild_private_actions();
        }
        changed
    })
}

fn apply_delta_to_room(owner_bytes: [u8; 32], delta: ChatRoomStateV1Delta) -> bool {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(room) = s.rooms.get_mut(&owner_bytes) else {
            return false;
        };
        let params = room.room_params();
        let parent = room.room_state.clone();
        let before = to_cbor(&parent);
        if let Err(e) = room.room_state.apply_delta(&parent, &params, &Some(delta)) {
            web_sys::console::warn_1(&JsValue::from_str(&format!(
                "bridge delta apply failed: {e}"
            )));
            return false;
        }
        let changed = to_cbor(&room.room_state) != before;
        if changed {
            room.rebuild_private_actions();
        }
        changed
    })
}

// ---------------------------------------------------------------------------
// Connection + loading
// ---------------------------------------------------------------------------

fn spawn_response_loop() {
    let (tx, rx) = mpsc::unbounded();
    INBOX_TX.with(|inbox| *inbox.borrow_mut() = Some(tx.clone()));
    spawn_local(async move {
        let mut rx = rx;
        while let Some(result) = rx.next().await {
            handle_response(result).await;
        }
    });
}

#[wasm_bindgen]
pub fn on_state_change(callback: js_sys::Function) {
    STATE.with(|s| s.borrow_mut().change_cb = Some(callback));
}

#[wasm_bindgen]
pub fn snapshot() -> String {
    let out = build_snapshot().to_string();
    out
}

fn next_connect_gen() -> u64 {
    CONNECT_GEN.with(|g| {
        let next = g.get().wrapping_add(1);
        g.set(next);
        next
    })
}

fn connection_lost(gen: u64, message: String) {
    if CONNECT_GEN.with(|g| g.get()) != gen {
        return;
    }
    next_connect_gen();
    WEB_API.with(|api| {
        if let Some(api) = api.borrow_mut().take() {
            api.disconnect("connection lost");
        }
    });
    set_status(Status::Error, Some(message));
    schedule_reconnect();
}

fn schedule_reconnect() {
    if RECONNECT_PENDING.with(|p| p.replace(true)) {
        return;
    }
    let Some(url) = CONNECT_URL.with(|u| u.borrow().clone()) else {
        RECONNECT_PENDING.with(|p| p.set(false));
        return;
    };
    let manual = MANUAL_GEN.with(|g| g.get());
    spawn_local(async move {
        let mut delay = 500u64;
        loop {
            sleep(delay as i32).await;
            if MANUAL_GEN.with(|g| g.get()) != manual {
                return;
            }
            if open_socket(&url, next_connect_gen(), false).await.is_ok() {
                if MANUAL_GEN.with(|g| g.get()) == manual {
                    RECONNECT_PENDING.with(|p| p.set(false));
                }
                return;
            }
            delay = (delay * 2).min(5000);
        }
    });
}

async fn open_socket(url: &str, gen: u64, announce: bool) -> Result<(), String> {
    let ws = web_sys::WebSocket::new(url).map_err(|e| format!("{e:?}"))?;
    let (open_tx, open_rx) = oneshot::channel::<()>();
    let open_tx_cell = Rc::new(RefCell::new(Some(open_tx)));
    let result_handler = move |result: Result<HostResponse, ClientError>| {
        if CONNECT_GEN.with(|g| g.get()) != gen {
            return;
        }
        if let Some(tx) = INBOX_TX.with(|i| i.borrow().clone()) {
            if tx.unbounded_send(result).is_err() {
                web_sys::console::warn_1(&JsValue::from_str("bridge inbox closed"));
            }
        }
    };
    let error_handler = move |error: freenet_stdlib::client_api::Error| {
        if CONNECT_GEN.with(|g| g.get()) != gen {
            return;
        }
        let message = format!("{error}");
        if message.to_lowercase().contains("missing delegate") {
            return;
        }
        connection_lost(gen, message);
    };
    let open_tx_cell_clone = open_tx_cell.clone();
    let open_handler = move || {
        if let Some(tx) = open_tx_cell_clone.borrow_mut().take() {
            let _ = tx.send(());
        }
    };
    spawn_response_loop();
    let ws_guard = ws.clone();
    let web_api = WebApi::start(ws, result_handler, error_handler, open_handler);
    // stdlib's onerror reads ErrorEvent fields off a plain Event and throws;
    // the close that follows reports the same thing (same workaround as river-ui).
    ws_guard.set_onerror(None);
    WEB_API.with(|api| *api.borrow_mut() = Some(web_api));
    if announce {
        set_status(Status::Connecting, None);
    }

    match wait_timeout(open_rx, 5000).await {
        Some(Ok(())) => {
            if CONNECT_GEN.with(|g| g.get()) != gen {
                return Err("connection superseded".into());
            }
            set_status(Status::Connected, None);
            spawn_local(async { load_rooms().await });
            Ok(())
        }
        _ => {
            WEB_API.with(|api| {
                if let Some(api) = api.borrow_mut().take() {
                    api.disconnect("connect timeout");
                }
            });
            let err = "WebSocket connection failed or timed out".to_string();
            set_status(Status::Error, Some(err.clone()));
            Err(err)
        }
    }
}

#[wasm_bindgen]
pub async fn connect(ws_url: String, auth_token: Option<String>) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();
    if WEB_API.with(|api| api.borrow().is_some()) {
        return Ok(());
    }
    let url = match auth_token {
        Some(token) if !token.is_empty() => {
            if ws_url.contains('?') {
                format!("{ws_url}&authToken={token}")
            } else {
                format!("{ws_url}?authToken={token}")
            }
        }
        _ => ws_url,
    };
    MANUAL_GEN.with(|g| g.set(g.get().wrapping_add(1)));
    RECONNECT_PENDING.with(|p| p.set(false));
    CONNECT_URL.with(|u| *u.borrow_mut() = Some(url.clone()));
    open_socket(&url, next_connect_gen(), true)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn disconnect() {
    MANUAL_GEN.with(|g| g.set(g.get().wrapping_add(1)));
    RECONNECT_PENDING.with(|p| p.set(false));
    CONNECT_URL.with(|u| *u.borrow_mut() = None);
    next_connect_gen();
    WEB_API.with(|api| {
        if let Some(api) = api.borrow_mut().take() {
            api.disconnect("client closed");
        }
    });
    set_status(Status::Disconnected, None);
}

/// localStorage keys for the per-install delegate registration cipher/nonce
/// (base58-encoded), same names the Dioxus client uses.
const CHAT_DELEGATE_CIPHER_KEY: &str = "river_chat_delegate_cipher_v1";
const CHAT_DELEGATE_NONCE_KEY: &str = "river_chat_delegate_nonce_v1";

/// Per-install random cipher/nonce for delegate registration.
///
/// Registering with an all-zero (or stdlib's old world-known) cipher encrypts
/// the node's delegate secrets with a public key on nodes that honor the
/// client-supplied value. Keep the material stable across reconnects so those
/// nodes can still decrypt what they stored: persisted in localStorage when
/// available, page-stable in memory in the opaque-origin gateway iframe.
fn chat_delegate_cipher_material() -> ([u8; 32], [u8; 24]) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(material) = load_persisted_cipher_material() {
            return material;
        }
    }
    let (cipher, nonce) = in_memory_cipher_material();
    #[cfg(target_arch = "wasm32")]
    persist_cipher_material(&cipher, &nonce);
    (cipher, nonce)
}

thread_local! {
    static IN_MEMORY_CIPHER_MATERIAL: RefCell<Option<([u8; 32], [u8; 24])>> =
        const { RefCell::new(None) };
}

fn in_memory_cipher_material() -> ([u8; 32], [u8; 24]) {
    IN_MEMORY_CIPHER_MATERIAL
        .with(|cell| *cell.borrow_mut().get_or_insert_with(generate_cipher_material))
}

fn generate_cipher_material() -> ([u8; 32], [u8; 24]) {
    use rand::RngCore;
    let mut cipher = [0u8; 32];
    let mut nonce = [0u8; 24];
    let mut rng = rand::rngs::OsRng;
    rng.fill_bytes(&mut cipher);
    rng.fill_bytes(&mut nonce);
    (cipher, nonce)
}

#[cfg(target_arch = "wasm32")]
fn load_persisted_cipher_material() -> Option<([u8; 32], [u8; 24])> {
    let storage = web_sys::window()?.local_storage().ok()??;
    let cipher_b58 = storage.get_item(CHAT_DELEGATE_CIPHER_KEY).ok()??;
    let nonce_b58 = storage.get_item(CHAT_DELEGATE_NONCE_KEY).ok()??;
    let cipher: [u8; 32] = bs58::decode(&cipher_b58).into_vec().ok()?.try_into().ok()?;
    let nonce: [u8; 24] = bs58::decode(&nonce_b58).into_vec().ok()?.try_into().ok()?;
    Some((cipher, nonce))
}

#[cfg(target_arch = "wasm32")]
fn persist_cipher_material(cipher: &[u8; 32], nonce: &[u8; 24]) {
    let Some(storage) = web_sys::window().and_then(|w| w.local_storage().ok()).flatten() else {
        return;
    };
    let _ = storage.set_item(CHAT_DELEGATE_CIPHER_KEY, &bs58::encode(cipher).into_string());
    let _ = storage.set_item(CHAT_DELEGATE_NONCE_KEY, &bs58::encode(nonce).into_string());
}

async fn register_delegate() -> Result<(), String> {
    let (tx, rx) = oneshot::channel();
    REGISTER_ACK.with(|a| *a.borrow_mut() = Some(tx));
    let (cipher, nonce) = chat_delegate_cipher_material();
    let req = ClientRequest::DelegateOp(DelegateRequest::RegisterDelegate {
        delegate: delegate_container(),
        cipher,
        nonce,
    });
    send_request(req).await?;
    match wait_timeout(rx, 15_000).await {
        Some(Ok(())) => Ok(()),
        _ => Err("no register ack (continuing)".to_string()),
    }
}

async fn delegate_list() -> Result<Vec<ChatDelegateKey>, String> {
    match delegate_rpc(ChatDelegateRequestMsg::ListRequest, 10_000).await? {
        ChatDelegateResponseMsg::ListResponse { keys } => Ok(keys),
        other => Err(format!("unexpected delegate response: {other:?}")),
    }
}

async fn load_rooms() {
    // Registering is cheap when the node already has the delegate and makes a
    // fresh node work; a missed ack is tolerated (the list reply proves presence).
    let _ = register_delegate().await;
    let keys = match delegate_list().await {
        Ok(keys) => keys,
        Err(e) => {
            // Maybe the node didn't have the delegate yet: register and retry once.
            let _ = register_delegate().await;
            match delegate_list().await {
                Ok(keys) => keys,
                Err(e2) => {
                    web_sys::console::warn_1(&JsValue::from_str(&format!(
                        "bridge: room list failed: {e}; retry: {e2}"
                    )));
                    return;
                }
            }
        }
    };

    load_outbound_dms().await;
    if let Ok((Some(bytes), _)) = delegate_get_versioned(MENTIONS_READ_KEY).await {
        if let Ok(ids) = from_cbor::<Vec<String>>(&bytes) {
            STATE.with(|s| s.borrow_mut().read_mentions = ids.into_iter().collect());
        }
    }

    let mut owners: Vec<VerifyingKey> = Vec::new();
    let mut kept_keys: Vec<Vec<u8>> = Vec::new();
    for key in keys {
        if key.as_bytes().starts_with(identity::KEPT_IDENTITY_PREFIX) {
            kept_keys.push(key.as_bytes().to_vec());
        } else if let Some(owner) = stored_rooms::parse_room_storage_key(key.as_bytes()) {
            owners.push(owner);
        }
    }
    // Load rooms_meta for current room / order.
    if let Ok((Some(meta_bytes), _)) = delegate_get_versioned(ROOMS_META_KEY).await {
        if let Ok(meta) = stored_rooms::decode_rooms_meta(&meta_bytes) {
            let order: Vec<[u8; 32]> = meta.room_order.iter().map(|vk| vk.to_bytes()).collect();
            let current = meta.current_room_key.map(|vk| vk.to_bytes());
            STATE.with(|s| {
                let mut s = s.borrow_mut();
                s.current = current;
                s.room_order = order;
            });
        }
    }

    for owner in owners {
        let key = stored_rooms::room_storage_key(&owner);
        let Ok((Some(bytes), _)) = delegate_get_versioned(&key).await else {
            continue;
        };
        match from_cbor::<RoomSlotWire>(&bytes) {
            Ok(RoomSlotWire::Present(mut record)) => {
                initialize_last_read(&mut record);
                STATE.with(|s| {
                    s.borrow_mut()
                        .rooms
                        .insert(record.owner_vk.to_bytes(), *record);
                });
                notify_change();
            }
            Ok(RoomSlotWire::Tombstone) => {}
            Err(e) => {
                // Fall back to the shared subset decoder (older/trimmed blobs).
                if let Ok(stored_rooms::StoredRoomSlot::Present(stored)) =
                    stored_rooms::decode_room_slot(&bytes)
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
                    STATE.with(|s| {
                        s.borrow_mut()
                            .rooms
                            .insert(record.owner_vk.to_bytes(), record);
                    });
                    notify_change();
                }
            }
        }
    }
    identity::load_kept_from_delegate(kept_keys).await;
    identity::restore_stranded_dms().await;
    dm_ext::load_dm_read().await;
    dm_ext::seed_dm_last_seen();
    STATE.with(|s| s.borrow_mut().loaded = true);
    notify_change();

    // Subscribe/GET each room from the network.
    let owners: Vec<VerifyingKey> =
        STATE.with(|s| s.borrow().rooms.values().map(|r| r.owner_vk).collect());
    for owner in owners {
        let contract_key = contract_key_for(&owner);
        let _ = send_get_subscribe(&contract_key, true).await;
    }
    let no_rooms = STATE.with(|s| s.borrow().rooms.is_empty());
    if no_rooms {
        spawn_local(async {
            archive::auto_look().await;
        });
    }
}

async fn load_outbound_dms() {
    let Ok((Some(bytes), _)) = delegate_get_versioned(OUTBOUND_DMS_STORAGE_KEY).await else {
        return;
    };
    match from_cbor::<OutboundDmStore>(&bytes) {
        Ok(store) => STATE.with(|s| s.borrow_mut().outbound_dms = store),
        Err(e) => web_sys::console::warn_1(&JsValue::from_str(&format!(
            "bridge: outbound DM store decode failed: {e}"
        ))),
    }
}

async fn send_get_subscribe(contract_key: &ContractKey, subscribe: bool) -> Result<(), String> {
    let request = ContractRequest::Get {
        key: *contract_key.id(),
        return_contract_code: false,
        subscribe,
        blocking_subscribe: false,
    };
    send_request(ClientRequest::ContractOp(request)).await
}

fn maybe_reseed(contract_id: &[u8]) {
    let Some(owner) = find_room_owner_for_contract(contract_id) else {
        return;
    };
    spawn_local(async move {
        if let Err(e) = seed_room_put(&owner).await {
            web_sys::console::warn_1(&JsValue::from_str(&format!(
                "bridge: reseed failed for {owner:?}: {e}"
            )));
        }
    });
}

async fn seed_room_put(owner: &VerifyingKey) -> Result<(), String> {
    let record = STATE.with(|s| s.borrow().rooms.get(&owner.to_bytes()).cloned());
    let Some(record) = record else {
        return Err("room not loaded".into());
    };
    if record.self_sk.is_none() {
        return Err("no local signing key to seed room".into());
    }
    let params_cbor = to_cbor(&ChatRoomParametersV1 { owner: *owner });
    let normalized = record
        .room_state
        .normalized(&record.room_params())
        .map_err(|e| format!("normalize: {e}"))?;
    let state_bytes = to_cbor(&normalized);
    let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
        std::sync::Arc::new(contract_code()),
        Parameters::from(params_cbor),
    )));
    let key = contract_key_for(owner);
    let id = key.id().as_bytes().to_vec();
    let (tx, rx) = oneshot::channel();
    PENDING_PUT.with(|m| m.borrow_mut().entry(id.clone()).or_default().push(tx));
    let request = ContractRequest::Put {
        contract,
        state: WrappedState::new(state_bytes),
        related_contracts: Default::default(),
        subscribe: true,
        blocking_subscribe: false,
    };
    if let Err(e) = send_request(ClientRequest::ContractOp(request)).await {
        return Err(e);
    }
    match wait_timeout(rx, 30_000).await {
        Some(Ok(())) => Ok(()),
        _ => Err("PUT ack timeout".into()),
    }
}

// ---------------------------------------------------------------------------
// Outgoing contract updates
// ---------------------------------------------------------------------------

async fn send_delta(owner: &VerifyingKey, delta: ChatRoomStateV1Delta) -> Result<(), String> {
    let contract_key = contract_key_for(owner);
    let delta_bytes = to_cbor(&delta);
    let id = contract_key.id().as_bytes().to_vec();
    let (tx, rx) = oneshot::channel();
    PENDING_UPDATE.with(|m| m.borrow_mut().entry(id.clone()).or_default().push(tx));
    let request = ContractRequest::Update {
        key: contract_key,
        data: UpdateData::Delta(delta_bytes.into()),
    };
    send_request(ClientRequest::ContractOp(request)).await?;
    // Best-effort ack: not all nodes send an UpdateResponse for local updates.
    let _ = wait_timeout(rx, 5_000).await;
    Ok(())
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

fn open_admission_policy(
    max_recent_messages: usize,
) -> river_core::room_state::provisional::PublicRoomPolicy {
    use river_core::room_state::provisional::{
        PowPolicy, PublicRoomPolicy, MAX_PROVISIONAL_MESSAGES_CEILING,
    };
    PublicRoomPolicy {
        listed: false,
        max_provisional: 8,
        max_provisional_messages: ((max_recent_messages / 10) as u32)
            .clamp(1, MAX_PROVISIONAL_MESSAGES_CEILING),
        max_provisional_bans: 16,
        pow: Some(PowPolicy {
            difficulty_bits: 20,
            epoch: rand::random::<u32>(),
        }),
    }
}

fn default_room_configuration(
    owner_vk: &VerifyingKey,
    name: &str,
    private: bool,
    room_secret: Option<&[u8; 32]>,
) -> Result<Configuration, String> {
    let seal = |plaintext: &[u8]| -> Result<SealedBytes, String> {
        match room_secret {
            Some(secret) => {
                let (ciphertext, nonce) =
                    river_core::ecies::encrypt_with_symmetric_key(secret, plaintext);
                Ok(SealedBytes::Private {
                    ciphertext,
                    nonce,
                    secret_version: 0,
                    declared_len_bytes: plaintext.len() as u32,
                })
            }
            None => Ok(SealedBytes::public(plaintext.to_vec())),
        }
    };
    Ok(Configuration {
        owner_member_id: (*owner_vk).into(),
        privacy_mode: if private {
            PrivacyMode::Private
        } else {
            PrivacyMode::Public
        },
        display: RoomDisplayMetadata {
            name: seal(name.as_bytes())?,
            description: None,
        },
        ..Configuration::default()
    })
}

fn build_new_room_state(
    signing_key: &SigningKey,
    name: &str,
    description: &str,
    nickname: &str,
    private: bool,
    open_admission: bool,
    listed_in_discover: bool,
    max_members: Option<usize>,
) -> Result<(ChatRoomStateV1, Option<[u8; 32]>), String> {
    let owner_vk = signing_key.verifying_key();
    let mut room_state = ChatRoomStateV1::default();
    let room_secret: Option<[u8; 32]> = if private {
        let secret = river_core::ecies::generate_room_secret();
        let version_record = SecretVersionRecordV1 {
            version: 0,
            cipher_spec: river_core::room_state::privacy::RoomCipherSpec::Aes256Gcm,
            created_at: private::now_signed(),
        };
        room_state
            .secrets
            .versions
            .push(AuthorizedSecretVersionRecord::new(
                version_record,
                signing_key,
            ));
        room_state.secrets.current_version = 0;
        Some(secret)
    } else {
        None
    };

    let seal = |plaintext: &[u8]| -> SealedBytes {
        match room_secret {
            Some(secret) => {
                let (ciphertext, nonce) =
                    river_core::ecies::encrypt_with_symmetric_key(&secret, plaintext);
                SealedBytes::Private {
                    ciphertext,
                    nonce,
                    secret_version: 0,
                    declared_len_bytes: plaintext.len() as u32,
                }
            }
            None => SealedBytes::public(plaintext.to_vec()),
        }
    };

    let mut config = Configuration {
        owner_member_id: owner_vk.into(),
        privacy_mode: if private {
            PrivacyMode::Private
        } else {
            PrivacyMode::Public
        },
        display: RoomDisplayMetadata {
            name: seal(name.as_bytes()),
            description: if description.trim().is_empty() {
                None
            } else {
                Some(seal(description.trim().as_bytes()))
            },
        },
        ..Configuration::default()
    };
    if description.len() > config.max_room_description {
        return Err(format!(
            "room description is longer than {} bytes",
            config.max_room_description
        ));
    }
    if let Some(max_members) = max_members {
        if max_members < 2 {
            return Err("max members must be at least 2".into());
        }
        config.max_members = max_members;
    }
    if open_admission && !private {
        let mut policy = open_admission_policy(config.max_recent_messages);
        policy.listed = listed_in_discover;
        config.public_admission = Some(policy);
        config.max_user_bans = config.max_user_bans.max(100);
    }
    room_state.configuration = AuthorizedConfigurationV1::new(config, signing_key);

    let owner_info = MemberInfo {
        member_id: owner_vk.into(),
        version: 0,
        preferred_nickname: seal(nickname.as_bytes()),
        deputies: Vec::new(),
        kem_public_key: river_core::pq_kem::published_kem_public_key(signing_key),
    };
    room_state
        .member_info
        .member_info
        .push(AuthorizedMemberInfo::new(owner_info, signing_key));

    if let Some(secret) = &room_secret {
        let distribution = river_core::pq_secrets::owner_distribution(
            signing_key,
            &room_state,
            Some((0, secret)),
            &std::collections::BTreeSet::new(),
        );
        room_state
            .secrets
            .member_key_wraps
            .extend(distribution.wraps);
        room_state
            .secrets
            .encrypted_secrets_v2
            .extend(distribution.blobs);
    }
    Ok((room_state, room_secret))
}

#[wasm_bindgen]
pub async fn create_room(input_json: String) -> Result<String, JsValue> {
    create_room_inner(input_json)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn create_room_inner(input_json: String) -> Result<String, String> {
    let input: Value = serde_json::from_str(&input_json).map_err(|e| format!("bad input: {e}"))?;
    let name = input
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("room name is required")?
        .to_string();
    let description = input
        .get("description")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let requested_nickname = input
        .get("nickname")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let is_private = input
        .get("isPrivate")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let admission = input
        .get("admission")
        .and_then(Value::as_str)
        .unwrap_or("invite_only");
    let open_admission = !is_private && (admission == "open" || admission == "proof_of_work");
    let listed_in_discover = input
        .get("listed")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        && open_admission;
    let max_members = input
        .get("maxMembers")
        .and_then(Value::as_u64)
        .map(|v| v as usize);

    let mut rng = rand::thread_rng();
    let signing_key = SigningKey::generate(&mut rng);
    let owner_vk = signing_key.verifying_key();
    let nickname =
        requested_nickname.unwrap_or_else(|| nickname::generate_default_nickname(&owner_vk));
    let (room_state, room_secret) = build_new_room_state(
        &signing_key,
        &name,
        &description,
        &nickname,
        is_private,
        open_admission,
        listed_in_discover,
        max_members,
    )?;
    let params = ChatRoomParametersV1 { owner: owner_vk };
    let contract_key = contract_key_for(&owner_vk);
    let normalized = room_state
        .normalized(&params)
        .map_err(|e| format!("normalize: {e}"))?;

    let record = RoomRecord {
        owner_vk,
        room_state: normalized,
        self_sk: Some(signing_key.clone()),
        self_vk: Some(owner_vk),
        contract_key,
        last_read_message_id: None,
        self_authorized_member: None,
        invite_chain: Vec::new(),
        self_member_info: None,
        self_nickname: None,
        previous_contract_key: None,
        rekey_merge: Default::default(),
        own_purges: Default::default(),
        invitation_secrets: room_secret
            .map(|s| BTreeMap::from([(0u32, s)]))
            .unwrap_or_default(),
        topic: String::new(),
        pinned: false,
    };

    // Persist locally + delegate first so a failed PUT can be retried.
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.rooms.insert(owner_vk.to_bytes(), record);
        s.current = Some(owner_vk.to_bytes());
    });
    notify_change();
    save_room_to_delegate(&owner_vk).await?;
    save_current_room_to_meta(&owner_vk).await;

    // Seed the contract on the network in the background so the modal closes
    // and the room is usable while the PUT completes; the node queues the
    // follow-up UPDATE behind it on the same connection.
    let put_owner = owner_vk;
    spawn_local(async move {
        let _ = seed_room_put(&put_owner).await;
    });
    Ok(room_id_of(&owner_vk))
}

fn with_room_mut<R>(
    room_id: &str,
    f: impl FnOnce(&mut RoomRecord) -> Result<R, String>,
) -> Result<R, String> {
    let owner = parse_room_id(room_id)?;
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let room = s
            .rooms
            .get_mut(&owner.to_bytes())
            .ok_or("room not loaded")?;
        f(room)
    })
}

fn append_message(
    owner: &VerifyingKey,
    room: &mut RoomRecord,
    content: RoomMessageBody,
) -> Result<MessageId, String> {
    let sk = room
        .self_sk
        .clone()
        .ok_or("this room has no local signing key")?;
    private::refuse_banned_sender(&room.room_state, owner, &sk.verifying_key())?;
    let message = private::new_message(&room.room_state, owner, &sk, content);
    let auth = AuthorizedMessageV1::new(message, &sk);
    let id = auth.id();
    let delta = ChatRoomStateV1Delta {
        recent_messages: Some(vec![auth]),
        members: identity::rejoin_members_delta(room),
        ..Default::default()
    };
    let params = room.room_params();
    let parent = room.room_state.clone();
    room.room_state
        .apply_delta(&parent, &params, &Some(delta.clone()))
        .map_err(|e| format!("apply delta failed: {e}"))?;
    room.rebuild_private_actions();
    private::refuse_if_dropped(&room.room_state, &id)?;
    // Send the update on a detached task; local state is already applied.
    let owner = *owner;
    spawn_local(async move {
        if let Err(e) = send_delta(&owner, delta).await {
            web_sys::console::warn_1(&JsValue::from_str(&format!("bridge: update failed: {e}")));
        }
        let _ = save_room_to_delegate(&owner).await;
    });
    Ok(id)
}

#[wasm_bindgen]
pub async fn send_message(
    room_id: String,
    text: String,
    reply_to: Option<String>,
) -> Result<String, JsValue> {
    send_message_inner(room_id, text, reply_to)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn send_message_inner(
    room_id: String,
    text: String,
    reply_to: Option<String>,
) -> Result<String, String> {
    let owner = parse_room_id(&room_id)?;
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("message is empty".into());
    }
    let reply_to_id = match reply_to.as_deref().filter(|s| !s.is_empty()) {
        Some(target) => Some(parse_message_id(target)?),
        None => None,
    };
    let (author_sk, author_name, reply_author_name, reply_preview) =
        STATE.with(|s| -> Result<_, String> {
            let s = s.borrow();
            let room = s.rooms.get(&owner.to_bytes()).ok_or("room not loaded")?;
            let sk = room
                .self_sk
                .clone()
                .ok_or("this room has no local signing key")?;
            let author_id = MemberId::from(&sk.verifying_key());
            let secrets = room.secrets();
            let author_name = nickname_display(&room.room_state, &secrets, &author_id)
                .or_else(|| room.self_nickname.clone())
                .unwrap_or_else(|| "You".to_string());
            let (ra, rp) = if let Some(target) = reply_to_id.clone() {
                let (name, preview) = room
                    .room_state
                    .recent_messages
                    .messages
                    .iter()
                    .find(|m| m.id() == target)
                    .map(|m| message_preview(&room.room_state, &secrets, &m.message))
                    .unwrap_or_else(|| ("Someone".to_string(), "...".to_string()));
                (Some(name), Some(preview))
            } else {
                (None, None)
            };
            Ok((sk, author_name, ra, rp))
        })?;
    let author_id = MemberId::from(&author_sk.verifying_key());
    let timestamp_ms = js_sys::Date::now() as i64;
    let entry_id = STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.outbox_seq = s.outbox_seq.saturating_add(1);
        let id = s.outbox_seq;
        s.outbox.push(OutboxEntry {
            id,
            owner,
            author_sk,
            author_id,
            author_name,
            text: trimmed,
            reply_to: reply_to_id,
            reply_author_name,
            reply_preview,
            timestamp_ms,
            state: OutboxState::Sending,
            committed_id: None,
        });
        id
    });
    notify_change();
    kick_outbox();
    Ok(format!("outbox-{entry_id}"))
}

fn outbox_entry_id(message_id: &str) -> Option<u64> {
    message_id.strip_prefix("outbox-")?.parse().ok()
}

fn fail_outbox_entry(id: u64, reason: String) {
    STATE.with(|s| {
        if let Some(entry) = s.borrow_mut().outbox.iter_mut().find(|e| e.id == id) {
            entry.state = OutboxState::Failed(reason);
        }
    });
    notify_change();
}

fn kick_outbox() {
    if OUTBOX_BUSY.with(|busy| busy.replace(true)) {
        return;
    }
    spawn_local(async move {
        loop {
            let next = STATE.with(|s| {
                s.borrow()
                    .outbox
                    .iter()
                    .find(|e| matches!(e.state, OutboxState::Sending))
                    .cloned()
            });
            let Some(entry) = next else { break };
            process_outbox_entry(entry).await;
        }
        OUTBOX_BUSY.with(|busy| busy.set(false));
    });
}

fn build_message_delta(
    room: &mut RoomRecord,
    owner: &VerifyingKey,
    sk: &SigningKey,
    body: RoomMessageBody,
) -> Result<(MessageId, ChatRoomStateV1Delta), String> {
    private::refuse_banned_sender(&room.room_state, owner, &sk.verifying_key())?;
    let message = private::new_message(&room.room_state, owner, sk, body);
    let auth = AuthorizedMessageV1::new(message, sk);
    let id = auth.id();
    let delta = ChatRoomStateV1Delta {
        recent_messages: Some(vec![auth]),
        members: identity::rejoin_members_delta(room),
        ..Default::default()
    };
    let params = room.room_params();
    let parent = room.room_state.clone();
    room.room_state
        .apply_delta(&parent, &params, &Some(delta.clone()))
        .map_err(|e| format!("apply delta failed: {e}"))?;
    room.rebuild_private_actions();
    private::refuse_if_dropped(&room.room_state, &id)?;
    Ok((id, delta))
}

async fn process_outbox_entry(entry: OutboxEntry) {
    let owner = entry.owner;
    let built = STATE.with(|s| -> Result<(MessageId, ChatRoomStateV1Delta), String> {
        let s = s.borrow();
        let room = s
            .rooms
            .get(&owner.to_bytes())
            .ok_or_else(|| "the room is no longer open".to_string())?;
        let invited = room.invitation_secrets_map();
        let body = if let Some(target) = entry.reply_to {
            private::build_reply_body(
                &room.room_state,
                &owner,
                &entry.author_sk,
                &invited,
                entry.text.clone(),
                target,
                entry
                    .reply_author_name
                    .clone()
                    .unwrap_or_else(|| "Someone".to_string()),
                entry
                    .reply_preview
                    .clone()
                    .unwrap_or_else(|| "...".to_string()),
            )?
        } else {
            let resolved = private::resolve_outgoing_mentions(&room.room_state, &entry.text);
            private::build_message_body(
                &room.room_state,
                &owner,
                &entry.author_sk,
                &invited,
                resolved,
            )?
        };
        let mut trial = room.clone();
        build_message_delta(&mut trial, &owner, &entry.author_sk, body)
    });
    let (committed_id, delta) = match built {
        Ok(value) => value,
        Err(reason) => {
            fail_outbox_entry(entry.id, reason);
            return;
        }
    };
    STATE.with(|s| {
        if let Some(entry) = s
            .borrow_mut()
            .outbox
            .iter_mut()
            .find(|e| e.id == entry.id)
        {
            entry.committed_id = Some(committed_id.clone());
        }
    });
    if let Err(e) = send_delta(&owner, delta.clone()).await {
        fail_outbox_entry(entry.id, format!("Could not reach the node: {e}"));
        return;
    }
    let applied = STATE.with(|s| -> Result<(), String> {
        let mut s = s.borrow_mut();
        let Some(room) = s.rooms.get_mut(&owner.to_bytes()) else {
            return Err("the room is no longer open".to_string());
        };
        let params = room.room_params();
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &params, &Some(delta))
            .map_err(|e| format!("apply delta failed: {e}"))?;
        if let Err(e) = private::refuse_if_dropped(&room.room_state, &committed_id) {
            room.room_state = parent;
            return Err(e);
        }
        room.rebuild_private_actions();
        s.outbox.retain(|e| e.id != entry.id);
        Ok(())
    });
    match applied {
        Ok(()) => {
            let _ = save_room_to_delegate(&owner).await;
            notify_change();
        }
        Err(reason) => fail_outbox_entry(entry.id, reason),
    }
}

#[wasm_bindgen]
pub async fn retry_message(room_id: String, message_id: String) -> Result<(), JsValue> {
    retry_message_inner(room_id, message_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn retry_message_inner(room_id: String, message_id: String) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let Some(id) = outbox_entry_id(&message_id) else {
        return Ok(());
    };
    let changed = STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(entry) = s
            .outbox
            .iter_mut()
            .find(|e| e.id == id && e.owner == owner)
        else {
            return false;
        };
        if !matches!(entry.state, OutboxState::Failed(_)) {
            return false;
        }
        entry.state = OutboxState::Sending;
        true
    });
    if changed {
        notify_change();
        kick_outbox();
    }
    Ok(())
}

#[wasm_bindgen]
pub async fn discard_outbox_message(room_id: String, message_id: String) -> Result<(), JsValue> {
    discard_outbox_message_inner(room_id, message_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn discard_outbox_message_inner(room_id: String, message_id: String) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let Some(id) = outbox_entry_id(&message_id) else {
        return Ok(());
    };
    let removed = STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(index) = s
            .outbox
            .iter()
            .position(|e| e.id == id && e.owner == owner)
        else {
            return Ok(false);
        };
        if !matches!(s.outbox[index].state, OutboxState::Failed(_)) {
            return Err("the message is still sending".to_string());
        }
        s.outbox.remove(index);
        Ok(true)
    })?;
    if removed {
        notify_change();
    }
    Ok(())
}

#[wasm_bindgen]
pub async fn toggle_reaction(
    room_id: String,
    message_id: String,
    emoji: String,
) -> Result<(), JsValue> {
    toggle_reaction_inner(room_id, message_id, emoji)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn toggle_reaction_inner(
    room_id: String,
    message_id: String,
    emoji: String,
) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let target = parse_message_id(&message_id)?;
    with_room_mut(&room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        let self_id = MemberId::from(&sk.verifying_key());
        let reacted = room
            .room_state
            .recent_messages
            .actions_state
            .reactions
            .get(&target)
            .and_then(|m| m.get(&emoji))
            .map(|ids| ids.contains(&self_id))
            .unwrap_or(false);
        let action = if reacted {
            ActionContentV1::remove_reaction(target, emoji)
        } else {
            ActionContentV1::reaction(target, emoji)
        };
        let body = private::build_action_body(
            &room.room_state,
            &owner,
            &sk,
            &room.invitation_secrets_map(),
            action,
        )?;
        append_message(&owner, room, body)?;
        Ok(())
    })?;
    notify_change();
    Ok(())
}

#[wasm_bindgen]
pub async fn edit_message(
    room_id: String,
    message_id: String,
    text: String,
) -> Result<(), JsValue> {
    edit_message_inner(room_id, message_id, text)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn edit_message_inner(
    room_id: String,
    message_id: String,
    text: String,
) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let target = parse_message_id(&message_id)?;
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("message is empty".into());
    }
    with_room_mut(&room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        let body = private::build_action_body(
            &room.room_state,
            &owner,
            &sk,
            &room.invitation_secrets_map(),
            ActionContentV1::edit(target, trimmed.clone()),
        )?;
        append_message(&owner, room, body)?;
        Ok(())
    })?;
    notify_change();
    Ok(())
}

#[wasm_bindgen]
pub async fn delete_message(room_id: String, message_id: String) -> Result<(), JsValue> {
    delete_message_inner(room_id, message_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn delete_message_inner(room_id: String, message_id: String) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let target = parse_message_id(&message_id)?;
    with_room_mut(&room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        let body = private::build_action_body(
            &room.room_state,
            &owner,
            &sk,
            &room.invitation_secrets_map(),
            ActionContentV1::delete(target),
        )?;
        append_message(&owner, room, body)?;
        Ok(())
    })?;
    notify_change();
    Ok(())
}

// ---------------------------------------------------------------------------
// Direct messages (in-room, end-to-end encrypted)
// ---------------------------------------------------------------------------

fn upsert_outbound_entry(store: &mut OutboundDmStore, entry: OutboundDmEntry) {
    store.entries.retain(|e| {
        !(e.room_owner_vk == entry.room_owner_vk
            && e.recipient == entry.recipient
            && e.purge_token == entry.purge_token)
    });
    store.entries.push(entry.clone());
    let mut pair: Vec<(usize, u64)> = store
        .entries
        .iter()
        .enumerate()
        .filter(|(_, e)| {
            e.room_owner_vk == entry.room_owner_vk
                && e.sender == entry.sender
                && e.recipient == entry.recipient
        })
        .map(|(i, e)| (i, e.timestamp))
        .collect();
    if pair.len() > MAX_DM_MESSAGES_PER_PAIR {
        pair.sort_by_key(|(_, ts)| *ts);
        let drop_count = pair.len() - MAX_DM_MESSAGES_PER_PAIR;
        let drop_idx: HashSet<usize> = pair.into_iter().take(drop_count).map(|(i, _)| i).collect();
        let mut idx = 0;
        store.entries.retain(|_| {
            let keep = !drop_idx.contains(&idx);
            idx += 1;
            keep
        });
    }
    store.entries.sort_by(|a, b| {
        a.room_owner_vk
            .cmp(&b.room_owner_vk)
            .then_with(|| a.recipient.cmp(&b.recipient))
            .then_with(|| a.purge_token.0.cmp(&b.purge_token.0))
    });
}

async fn persist_outbound_dm(entry: OutboundDmEntry) -> Result<(), String> {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let mut store = st.outbound_dms.clone();
        upsert_outbound_entry(&mut store, entry.clone());
        store.hidden_threads.retain(|h| {
            !(h.room_owner_vk == entry.room_owner_vk && h.peer == entry.recipient)
        });
        st.outbound_dms = store;
    });
    delegate_update(OUTBOUND_DMS_STORAGE_KEY, 8, |current| {
        let mut store = match current {
            Some(bytes) => from_cbor::<OutboundDmStore>(bytes).unwrap_or_default(),
            None => OutboundDmStore::default(),
        };
        upsert_outbound_entry(&mut store, entry.clone());
        store.hidden_threads.retain(|h| {
            !(h.room_owner_vk == entry.room_owner_vk && h.peer == entry.recipient)
        });
        Ok(Some(to_cbor(&store)))
    })
    .await
}

#[wasm_bindgen]
pub async fn send_dm(room_id: String, member_id: String, text: String) -> Result<(), JsValue> {
    send_dm_inner(room_id, member_id, text)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn send_dm_inner(room_id: String, member_id: String, text: String) -> Result<(), String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("message is empty".into());
    }
    dm_ext::send_dm_body_inner(
        room_id,
        member_id,
        river_core::room_state::dm_body::DirectMessageBody::Text {
            text: trimmed.clone(),
        },
        trimmed,
    )
    .await
}

#[wasm_bindgen]
pub async fn send_dm_invite(
    room_id: String,
    member_id: String,
    target_room_id: String,
    personal_message: Option<String>,
) -> Result<(), JsValue> {
    dm_ext::send_dm_invite_impl(room_id, member_id, target_room_id, personal_message)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn mark_dm_read(room_id: String, member_id: String) -> Result<(), JsValue> {
    dm_ext::mark_dm_read_impl(&room_id, &member_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn archive_dm_thread(room_id: String, member_id: String) -> Result<(), JsValue> {
    dm_ext::archive_dm_thread_impl(&room_id, &member_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn unarchive_dm_thread(room_id: String, member_id: String) -> Result<(), JsValue> {
    dm_ext::unarchive_dm_thread_impl(&room_id, &member_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

fn token_hex(token: &PurgeToken) -> String {
    token.0.iter().map(|b| format!("{b:02x}")).collect()
}

fn decode_dm_text(room: &RoomRecord, msg: &AuthorizedDirectMessage) -> String {
    let Some(sk) = room.self_sk.as_ref() else {
        return "unable to decrypt".to_string();
    };
    match open_direct_message_in(&room.room_state, &room.owner_vk, sk, msg) {
        Ok(bytes) => match decode_body(&bytes) {
            Ok(DirectMessageBody::Text { text }) => text,
            Ok(DirectMessageBody::Invite(payload)) => match payload.personal_message {
                Some(msg) if !msg.trim().is_empty() => format!("[Invitation] {}", msg.trim()),
                _ => "[Invitation]".to_string(),
            },
            Err(_) => "unable to decode message".to_string(),
        },
        Err(_) => "unable to decrypt".to_string(),
    }
}

fn dm_threads_json(rooms: &[RoomRecord], outbound: &OutboundDmStore) -> Vec<Value> {
    let mut threads = Vec::new();
    for room in rooms {
        let Some(self_vk) = room.self_vk() else {
            continue;
        };
        let self_id = MemberId::from(&self_vk);
        let purged: HashSet<PurgeToken> = room
            .room_state
            .direct_messages
            .purges
            .iter()
            .flat_map(|envelope| envelope.state.purged.iter().copied())
            .collect();
        let mut by_peer: BTreeMap<MemberId, Vec<(u64, Value)>> = BTreeMap::new();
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
            let body = if sender == self_id {
                outbound
                    .entries
                    .iter()
                    .find(|e| {
                        e.room_owner_vk == room.owner_vk.to_bytes()
                            && e.sender == sender
                            && e.recipient == recipient
                            && e.purge_token == token
                    })
                    .map(|e| e.plaintext.clone())
                    .unwrap_or_else(|| "sent — ciphertext only".to_string())
            } else {
                decode_dm_text(room, msg)
            };
            let timestamp = msg.message.timestamp.saturating_mul(1000);
            by_peer.entry(peer).or_default().push((
                timestamp,
                json!({
                    "id": token_hex(&token),
                    "senderId": member_id_string(&sender),
                    "body": body,
                    "timestamp": timestamp,
                }),
            ));
        }
        for (peer, mut messages) in by_peer {
            messages.sort_by_key(|(ts, _)| *ts);
            let last_activity = messages.last().map(|(ts, _)| *ts).unwrap_or(0);
            let messages: Vec<Value> = messages.into_iter().map(|(_, m)| m).collect();
            threads.push(json!({
                "roomId": room_id_of(&room.owner_vk),
                "memberId": member_id_string(&peer),
                "messages": messages,
                "lastActivityAt": last_activity,
            }));
        }
    }
    threads
}

// ---------------------------------------------------------------------------
// Join a public room from Discover (proof-of-work admission)
// ---------------------------------------------------------------------------

fn set_join(join: Option<JoinState>) {
    STATE.with(|s| s.borrow_mut().join = join);
    notify_change();
}

#[wasm_bindgen]
pub async fn resolve_room_input(raw: String) -> Result<String, JsValue> {
    public_room::resolve_room_input_impl(raw)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn join_public_room(
    owner_id: String,
    nickname: String,
    first_message: String,
) -> Result<String, JsValue> {
    let result = join_public_room_inner(owner_id, nickname, first_message).await;
    set_join(None);
    result.map_err(|e| JsValue::from_str(&e))
}

async fn join_public_room_inner(
    owner_id: String,
    nickname: String,
    first_message: String,
) -> Result<String, String> {
    let owner = parse_room_id(&owner_id)?;
    if STATE.with(|s| s.borrow().rooms.contains_key(&owner.to_bytes())) {
        return Err("You are already a member of this room.".into());
    }
    let requested_nickname = {
        let n = nickname.trim().to_string();
        (!n.is_empty()).then_some(n)
    };
    let first_message = {
        let m = first_message.trim().to_string();
        if m.is_empty() {
            "Joined the room".to_string()
        } else {
            m
        }
    };
    let state = fetch_contract_state(&owner).await?;
    let config = &state.configuration.configuration;
    if config.privacy_mode != PrivacyMode::Public || !admits_by_pow(config) {
        return Err(
            "This room is not open to join without an invitation. Ask a member for an invite code."
                .into(),
        );
    }
    if first_message.len() > config.max_message_size {
        return Err(format!(
            "The message is longer than the room allows ({} bytes).",
            config.max_message_size
        ));
    }
    let params = ChatRoomParametersV1 { owner };
    let mut rng = rand::thread_rng();
    let empty_secrets: HashMap<u32, [u8; 32]> = HashMap::new();
    if let Some(chosen) = requested_nickname.as_deref() {
        if names::name_refused_in_state(&state, &empty_secrets, chosen, None) {
            return Err(names::NAME_TAKEN_REFUSAL.into());
        }
    }
    let mut signing_key = SigningKey::generate(&mut rng);
    if requested_nickname.is_none() {
        for _ in 0..32 {
            let candidate = nickname::generate_default_nickname(&signing_key.verifying_key());
            if !names::name_refused_in_state(&state, &empty_secrets, &candidate, None) {
                break;
            }
            signing_key = SigningKey::generate(&mut rng);
        }
    }
    let member_vk = signing_key.verifying_key();
    let member_id = MemberId::from(&member_vk);
    let nickname =
        requested_nickname.unwrap_or_else(|| nickname::generate_default_nickname(&member_vk));
    if names::name_refused_in_state(&state, &empty_secrets, &nickname, None) {
        return Err(names::NAME_TAKEN_REFUSAL.into());
    }
    let req = match admission_status(&state, &params, &member_vk, None, now_system_time()) {
        AdmissionStatus::NeedsAdmission {
            requirements: AdmissionRequirements::Open { pow: Some(req), .. },
            ..
        } => req,
        AdmissionStatus::Banned => return Err("You are banned from this room.".into()),
        AdmissionStatus::NeedsAdmission { .. } => return Err(
            "This room is not open to join without an invitation. Ask a member for an invite code."
                .into(),
        ),
        AdmissionStatus::Owner | AdmissionStatus::Member | AdmissionStatus::Provisional => {
            return Err("You are already a member of this room.".into())
        }
    };

    set_join(Some(JoinState {
        owner_id: owner_id.clone(),
        phase: "solving",
        tried: 0,
        expected: req.expected_hashes,
    }));
    let mut solver = PowSolver::new(&owner, &member_vk, &req, req.difficulty_bits);
    let mut last_report = 0.0f64;
    let nonce = loop {
        match solver.step(8_192) {
            PowStep::Found { nonce, .. } => break nonce,
            PowStep::Progress { tried, expected } => {
                let now = now_millis();
                if now - last_report >= 200.0 {
                    last_report = now;
                    set_join(Some(JoinState {
                        owner_id: owner_id.clone(),
                        phase: "solving",
                        tried,
                        expected,
                    }));
                }
                sleep(0).await;
            }
        }
    };

    set_join(Some(JoinState {
        owner_id: owner_id.clone(),
        phase: "submitting",
        tried: 0,
        expected: req.expected_hashes,
    }));

    let prog_member = ProvisionalMember {
        member_vk,
        evidence: AdmissionEvidence::Pow { nonce },
    };
    let entry_signature = signing_key.sign(&provisional_signing_bytes(&owner, &prog_member));
    let entry = assemble_provisional(prog_member, entry_signature);

    let next_version = state
        .member_info
        .member_info
        .iter()
        .filter(|i| i.member_info.member_id == member_id)
        .map(|i| i.member_info.version)
        .max()
        .map_or(1, |v| v + 1);
    let mut record = MemberInfo::new_public(member_id, next_version, nickname.clone());
    record.kem_public_key = river_core::pq_kem::published_kem_public_key(&signing_key);
    let info = AuthorizedMemberInfo::new_with_member_key(record, &signing_key);

    let now = private::now_signed();
    let first_time = private::send_time(now, private::newest_message_time(&state, now));
    let message = AuthorizedMessageV1::new(
        MessageV1 {
            room_owner: MemberId::from(&owner),
            author: member_id,
            content: RoomMessageBody::public(first_message),
            time: first_time,
        },
        &signing_key,
    );
    let message_id = message.id();
    let delta = admission_delta(&state, &params, &entry, info.clone(), message);
    let mut state_after = state.clone();
    state_after
        .apply_delta(&state, &params, &Some(delta.clone()))
        .map_err(|e| format!("join delta failed: {e}"))?;
    let kept = state_after
        .provisional
        .entries
        .iter()
        .any(|e| e.provisional.member_vk == member_vk)
        && state_after
            .recent_messages
            .messages
            .iter()
            .any(|m| m.id() == message_id);
    if !kept {
        return Err("This room has no free spot for a new person right now. Try again later, or ask a member for an invitation.".into());
    }
    state_after.recent_messages.rebuild_actions_state();

    let contract_key = contract_key_for(&owner);
    let room_record = RoomRecord {
        owner_vk: owner,
        room_state: state_after,
        self_sk: Some(signing_key),
        self_vk: Some(member_vk),
        contract_key,
        last_read_message_id: None,
        self_authorized_member: None,
        invite_chain: Vec::new(),
        self_member_info: Some(info),
        self_nickname: Some(nickname),
        previous_contract_key: None,
        rekey_merge: Default::default(),
        own_purges: Default::default(),
        invitation_secrets: BTreeMap::new(),
        topic: String::new(),
        pinned: false,
    };
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.rooms.insert(owner.to_bytes(), room_record);
        s.current = Some(owner.to_bytes());
    });
    notify_change();
    save_room_to_delegate(&owner).await?;
    save_current_room_to_meta(&owner).await;
    send_delta(&owner, delta).await?;
    let _ = send_get_subscribe(&contract_key, true).await;
    Ok(room_id_of(&owner))
}

#[wasm_bindgen]
pub async fn set_nickname(room_id: String, nickname: String) -> Result<(), JsValue> {
    set_nickname_inner(room_id, nickname)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn set_nickname_inner(room_id: String, nickname: String) -> Result<(), String> {
    identity::rename_identity_impl(&room_id, &nickname)
        .await
        .map(|_| ())
}

#[wasm_bindgen]
pub async fn switch_identity(room_id: String, identity_id: String) -> Result<(), JsValue> {
    identity::switch_identity_impl(&room_id, &identity_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn create_identity(room_id: String, nickname: Option<String>) -> Result<String, JsValue> {
    identity::create_identity_impl(&room_id, nickname)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn invite_identity(room_id: String, identity_id: String) -> Result<(), JsValue> {
    identity::invite_identity_impl(&room_id, &identity_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn rename_identity(room_id: String, nickname: String) -> Result<(), JsValue> {
    identity::rename_identity_impl(&room_id, &nickname)
        .await
        .map(|_| ())
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn export_identity(room_id: String) -> Result<String, JsValue> {
    identity::export_identity_impl(&room_id).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn preview_identity_token(token: String) -> Result<String, JsValue> {
    identity::preview_identity_token_impl(&token).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn import_identity(token: String) -> Result<String, JsValue> {
    identity::import_identity_impl(&token)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn update_room_display(
    room_id: String,
    name: String,
    description: String,
    admission: Option<String>,
    max_members: Option<u32>,
    privacy: Option<String>,
    listed: Option<bool>,
) -> Result<(), JsValue> {
    update_room_display_inner(
        room_id,
        name,
        description,
        admission,
        max_members,
        privacy,
        listed,
    )
    .await
    .map_err(|e| JsValue::from_str(&e))
}

fn build_self_info(
    room: &RoomRecord,
    sk: &SigningKey,
    self_id: MemberId,
    sealed: SealedBytes,
) -> Result<AuthorizedMemberInfo, String> {
    let existing = room.room_state.member_info.canonical(self_id);
    let version = existing
        .map(|i| {
            i.member_info
                .version
                .checked_add(1)
                .ok_or_else(|| "member info version overflow".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    let info = MemberInfo {
        member_id: self_id,
        version,
        preferred_nickname: sealed,
        deputies: existing
            .map(|i| i.member_info.deputies.clone())
            .unwrap_or_default(),
        kem_public_key: river_core::pq_kem::published_kem_public_key(sk),
    };
    Ok(AuthorizedMemberInfo::new_with_member_key(info, sk))
}

async fn update_room_display_inner(
    room_id: String,
    name: String,
    description: String,
    admission: Option<String>,
    max_members: Option<u32>,
    privacy: Option<String>,
    listed: Option<bool>,
) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    let trimmed_name = name.trim().to_string();
    if trimmed_name.is_empty() {
        return Err("room name is required".into());
    }
    let trimmed_desc = description.trim().to_string();
    let delta = with_room_mut(&room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        if sk.verifying_key() != owner {
            return Err("only the room owner can change room details".into());
        }
        let held = room.room_state.configuration.configuration.clone();
        let params = room.room_params();
        if trimmed_name.len() > held.max_room_name {
            return Err(format!(
                "room name is longer than {} bytes",
                held.max_room_name
            ));
        }
        if trimmed_desc.len() > held.max_room_description {
            return Err(format!(
                "room description is longer than {} bytes",
                held.max_room_description
            ));
        }
        let current_private = held.privacy_mode == PrivacyMode::Private;
        let want_private = match privacy.as_deref() {
            None => current_private,
            Some("private") => true,
            Some("public") => false,
            Some(other) => return Err(format!("unknown privacy mode: {other}")),
        };

        let self_id = MemberId::from(&sk.verifying_key());
        let self_nick = room
            .self_nickname
            .clone()
            .or_else(|| nickname_display(&room.room_state, &room.secrets(), &self_id))
            .unwrap_or_else(|| "Owner".to_string());

        let mut next = held.clone();
        next.configuration_version = next.configuration_version.saturating_add(1);
        if let Some(max_members) = max_members {
            if max_members < 2 {
                return Err("max members must be at least 2".into());
            }
            next.max_members = max_members as usize;
        }

        let mut delta = ChatRoomStateV1Delta::default();
        let mut new_secret: Option<(u32, [u8; 32])> = None;
        let mut new_self_info: Option<AuthorizedMemberInfo> = None;

        if want_private {
            if current_private {
                let secrets = room.secrets();
                let sealed_name = private::seal_field_for_room(
                    &room.room_state,
                    &secrets,
                    trimmed_name.as_bytes(),
                )?;
                let sealed_desc = if trimmed_desc.is_empty() {
                    None
                } else {
                    Some(private::seal_field_for_room(
                        &room.room_state,
                        &secrets,
                        trimmed_desc.as_bytes(),
                    )?)
                };
                next.display.name = sealed_name;
                next.display.description = sealed_desc;
                next.public_admission = None;
            } else {
                // Public -> private: create a fresh secret version, seal the
                // display metadata and the owner's nickname, and distribute
                // the secret to every current member.
                let version = room
                    .room_state
                    .secrets
                    .versions
                    .iter()
                    .map(|v| v.record.version)
                    .max()
                    .map(|v| {
                        v.checked_add(1)
                            .ok_or_else(|| "secret version overflow".to_string())
                    })
                    .transpose()?
                    .unwrap_or(0);
                let secret = river_core::ecies::generate_room_secret();
                let sealed = |plain: &[u8]| river_core::ecies::seal_bytes(plain, &secret, version);
                next.privacy_mode = PrivacyMode::Private;
                next.public_admission = None;
                next.display = RoomDisplayMetadata {
                    name: sealed(trimmed_name.as_bytes()),
                    description: if trimmed_desc.is_empty() {
                        None
                    } else {
                        Some(sealed(trimmed_desc.as_bytes()))
                    },
                };
                let info = build_self_info(room, &sk, self_id, sealed(self_nick.as_bytes()))?;
                let mut working_state = room.room_state.clone();
                {
                    let parent = working_state.clone();
                    working_state
                        .member_info
                        .apply_delta(&parent, &params, &Some(vec![info.clone()]))
                        .map_err(|e| {
                            format!("could not publish the owner's encryption key: {e}")
                        })?;
                }
                if !river_core::pq_secrets::owner_holds_key(&sk, &working_state) {
                    return Err(
                        "The owner's encryption key could not be published in this room; \
                         cannot make the room private."
                            .into(),
                    );
                }
                let excluded: BTreeSet<MemberId> = working_state
                    .members
                    .banned_member_ids(
                        &working_state.ban_evidence,
                        &working_state.bans,
                        &working_state.member_info,
                        &params,
                    )
                    .into_iter()
                    .collect();
                let distribution = river_core::pq_secrets::owner_distribution(
                    &sk,
                    &working_state,
                    Some((version, &secret)),
                    &excluded,
                );
                if distribution.owner_key_pending {
                    return Err(
                        "The owner's encryption key could not be published in this room; \
                         cannot make the room private."
                            .into(),
                    );
                }
                let version_record = SecretVersionRecordV1 {
                    version,
                    cipher_spec: river_core::room_state::privacy::RoomCipherSpec::Aes256Gcm,
                    created_at: private::now_signed(),
                };
                delta.secrets = Some(SecretsDelta {
                    current_version: Some(version),
                    new_versions: vec![AuthorizedSecretVersionRecord::new(version_record, &sk)],
                    new_encrypted_secrets: Vec::new(),
                    new_encrypted_secrets_v2: distribution.blobs,
                    new_member_key_wraps: distribution.wraps,
                });
                delta.member_info = Some(vec![info.clone()]);
                new_secret = Some((version, secret));
                new_self_info = Some(info);
            }
        } else {
            // Public (already public, or switching private -> public).
            next.privacy_mode = PrivacyMode::Public;
            next.display.name = SealedBytes::public(trimmed_name.as_bytes().to_vec());
            next.display.description = if trimmed_desc.is_empty() {
                None
            } else {
                Some(SealedBytes::public(trimmed_desc.as_bytes().to_vec()))
            };
            if let Some(admission) = admission.as_deref() {
                match admission {
                    "open" | "proof_of_work" => {
                        if next.public_admission.is_none() {
                            next.public_admission =
                                Some(open_admission_policy(next.max_recent_messages));
                            next.max_user_bans = next.max_user_bans.max(100);
                        }
                    }
                    "invite_only" => {
                        next.public_admission = None;
                    }
                    _ => return Err(format!("unknown admission policy: {admission}")),
                }
            } else if current_private {
                next.public_admission = None;
            }
            if let Some(listed) = listed {
                if listed && (next.privacy_mode != PrivacyMode::Public || next.public_admission.is_none()) {
                    return Err("Only an open public room can be listed in Discover.".into());
                }
                if let Some(policy) = next.public_admission.as_mut() {
                    policy.listed = listed;
                }
            }
            if current_private {
                let info = build_self_info(
                    room,
                    &sk,
                    self_id,
                    SealedBytes::public(self_nick.as_bytes().to_vec()),
                )?;
                delta.member_info = Some(vec![info.clone()]);
                new_self_info = Some(info);
            }
        }

        next.normalize_for_signing(&held, &params);
        if let Some(reason) = next.signing_refusal(&params) {
            return Err(reason);
        }
        delta.configuration = Some(AuthorizedConfigurationV1::new(next, &sk));
        let parent = room.room_state.clone();
        room.room_state
            .apply_delta(&parent, &params, &Some(delta.clone()))
            .map_err(|e| format!("apply delta failed: {e}"))?;
        if let Some((version, secret)) = new_secret {
            room.invitation_secrets.insert(version, secret);
        }
        if let Some(info) = new_self_info {
            room.self_member_info = Some(info);
        }
        room.rebuild_private_actions();
        Ok(delta)
    })?;
    notify_change();
    spawn_local(async move {
        let _ = send_delta(&owner, delta).await;
        let _ = save_room_to_delegate(&owner).await;
    });
    Ok(())
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub async fn create_invitation(room_id: String) -> Result<String, JsValue> {
    create_invitation_inner(room_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn create_invitation_inner(room_id: String) -> Result<String, String> {
    build_invitation_for_room(&room_id)?
        .to_encoded_string()
}

pub(crate) fn build_invitation_for_room(
    room_id: &str,
) -> Result<river_core::invitation::Invitation, String> {
    let owner = parse_room_id(room_id)?;
    with_room_mut(room_id, |room| {
        let sk = room
            .self_sk
            .clone()
            .ok_or("this room has no local signing key")?;
        let inviter_vk = sk.verifying_key();
        let invitee_sk = SigningKey::generate(&mut rand::thread_rng());
        let invitee_vk = invitee_sk.verifying_key();
        let member = Member {
            owner_member_id: owner.into(),
            invited_by: inviter_vk.into(),
            member_vk: invitee_vk,
        };
        let authorized_member = AuthorizedMember::new(member, &sk);
        let secrets = room.secrets();
        let mut room_secrets: Vec<(u32, [u8; 32])> =
            secrets.into_iter().map(|(v, s)| (v, s)).collect();
        room_secrets.sort_unstable_by_key(|(v, _)| *v);
        Ok(river_core::invitation::Invitation {
            room: owner,
            invitee_signing_key: invitee_sk,
            invitee: authorized_member,
            room_secrets,
        })
    })
}

#[wasm_bindgen]
pub async fn accept_invitation(code: String, nickname: String) -> Result<String, JsValue> {
    accept_invitation_inner(code, nickname)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn fetch_contract_state(owner: &VerifyingKey) -> Result<ChatRoomStateV1, String> {
    let contract_key = contract_key_for(owner);
    let id = contract_key.id().as_bytes().to_vec();
    let (tx, rx) = oneshot::channel();
    PENDING_GET.with(|m| m.borrow_mut().insert(id.clone(), tx));
    let request = ContractRequest::Get {
        key: *contract_key.id(),
        return_contract_code: false,
        subscribe: true,
        blocking_subscribe: false,
    };
    if let Err(e) = send_request(ClientRequest::ContractOp(request)).await {
        PENDING_GET.with(|m| m.borrow_mut().remove(&id));
        return Err(e);
    }
    let bytes = match wait_timeout(rx, 30_000).await {
        Some(Ok(Ok(bytes))) => bytes,
        Some(Ok(Err(e))) => return Err(format!("room not found on network: {e}")),
        Some(Err(_)) => return Err("get cancelled".into()),
        None => {
            PENDING_GET.with(|m| m.borrow_mut().remove(&id));
            return Err("timeout fetching room state".into());
        }
    };
    from_cbor(&bytes)
}

async fn accept_invitation_inner(code: String, nickname: String) -> Result<String, String> {
    let code = river_core::invitation::invitation_text_from_paste(&code);
    let invitation = river_core::invitation::Invitation::from_encoded_string(&code)?;
    let owner_vk = invitation.room;
    let owner_bytes = owner_vk.to_bytes();
    if STATE.with(|s| s.borrow().rooms.contains_key(&owner_bytes)) {
        return Err("This room is already in your room list.".into());
    }
    let room_state = fetch_contract_state(&owner_vk).await?;
    let params = ChatRoomParametersV1 { owner: owner_vk };
    let invite_chain = room_state
        .members
        .get_invite_chain(&invitation.invitee, &params)
        .unwrap_or_default();

    let signing_key = &invitation.invitee_signing_key;
    let self_vk = signing_key.verifying_key();
    let self_id = MemberId::from(&self_vk);
    let nickname = {
        let n = nickname.trim().to_string();
        if n.is_empty() {
            nickname::generate_default_nickname(&self_vk)
        } else {
            n
        }
    };
    private::refuse_banned_sender(&room_state, &owner_vk, &self_vk)?;
    let invitation_secret_map: HashMap<u32, [u8; 32]> =
        invitation.room_secrets.iter().copied().collect();
    if names::name_refused_in_state(
        &room_state,
        &invitation_secret_map,
        &nickname,
        Some(self_id),
    ) {
        return Err(names::NAME_TAKEN_REFUSAL.into());
    }

    let current_member_ids: std::collections::HashSet<MemberId> = room_state
        .members
        .members
        .iter()
        .map(|m| m.member.id())
        .collect();
    let mut members_to_add = vec![invitation.invitee.clone()];
    for chain_member in &invite_chain {
        if !current_member_ids.contains(&chain_member.member.id()) {
            members_to_add.push(chain_member.clone());
        }
    }
    let members_delta = MembersDelta::new(members_to_add);

    let invitation_secrets: HashMap<u32, [u8; 32]> =
        invitation.room_secrets.iter().copied().collect();
    let sealed_nickname = private::seal_invitee_nickname(
        &room_state,
        &owner_vk,
        signing_key,
        &invitation_secrets,
        &nickname,
    );
    let member_info_delta = sealed_nickname.map(|sealed| {
        let member_info = MemberInfo {
            member_id: self_id,
            version: 0,
            preferred_nickname: sealed,
            deputies: Vec::new(),
            kem_public_key: river_core::pq_kem::published_kem_public_key(signing_key),
        };
        vec![AuthorizedMemberInfo::new_with_member_key(
            member_info,
            signing_key,
        )]
    });

    let join_message = river_core::room_state::message::MessageV1 {
        room_owner: params.owner_id(),
        author: self_id,
        content: RoomMessageBody::join_event(),
        time: private::now_signed(),
    };
    let auth_join_message = AuthorizedMessageV1::new(join_message, signing_key);
    let join_message_id = auth_join_message.id();

    let delta = ChatRoomStateV1Delta {
        recent_messages: Some(vec![auth_join_message]),
        members: Some(members_delta),
        member_info: member_info_delta,
        ..Default::default()
    };

    let mut local_state = room_state.clone();
    local_state
        .apply_delta(&room_state, &params, &Some(delta.clone()))
        .map_err(|e| format!("join delta failed: {e}"))?;
    private::refuse_if_dropped(&local_state, &join_message_id)?;

    let contract_key = contract_key_for(&owner_vk);
    let record = RoomRecord {
        owner_vk,
        room_state: local_state,
        self_sk: Some(invitation.invitee_signing_key.clone()),
        self_vk: Some(self_vk),
        contract_key,
        last_read_message_id: None,
        self_authorized_member: Some(invitation.invitee.clone()),
        invite_chain,
        self_member_info: None,
        self_nickname: Some(nickname.clone()),
        previous_contract_key: None,
        rekey_merge: Default::default(),
        own_purges: Default::default(),
        invitation_secrets: invitation
            .room_secrets
            .iter()
            .map(|(v, s)| (*v, *s))
            .collect(),
        topic: String::new(),
        pinned: false,
    };
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.rooms.insert(owner_bytes, record);
        s.current = Some(owner_bytes);
    });
    notify_change();
    save_room_to_delegate(&owner_vk).await?;
    save_current_room_to_meta(&owner_vk).await;

    send_delta(&owner_vk, delta).await?;
    // Subscribe to future updates.
    let _ = send_get_subscribe(&contract_key, true).await;
    Ok(room_id_of(&owner_vk))
}

#[wasm_bindgen]
pub async fn leave_room(room_id: String) -> Result<(), JsValue> {
    leave_room_inner(room_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn leave_room_inner(room_id: String) -> Result<(), String> {
    let owner = parse_room_id(&room_id)?;
    STATE.with(|s| {
        s.borrow_mut().rooms.remove(&owner.to_bytes());
    });
    notify_change();
    let key = stored_rooms::room_storage_key(&owner);
    let tombstone = to_cbor(&RoomSlotWire::Tombstone);
    delegate_update(&key, 8, |_| Ok(Some(tombstone.clone()))).await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Snapshots for the UI
// ---------------------------------------------------------------------------

fn decode_body_text(
    body: &RoomMessageBody,
    secrets: &HashMap<u32, [u8; 32]>,
) -> Option<(u32, Vec<u8>)> {
    match body {
        RoomMessageBody::Public {
            content_type, data, ..
        } => Some((*content_type, data.clone())),
        RoomMessageBody::Private {
            content_type,
            ciphertext,
            nonce,
            secret_version,
            ..
        } => {
            let secret = secrets.get(secret_version)?;
            let plain =
                river_core::ecies::decrypt_with_symmetric_key(secret, ciphertext, nonce).ok()?;
            Some((*content_type, plain))
        }
    }
}

fn nickname_display(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    member_id: &MemberId,
) -> Option<String> {
    names::display_nickname(state, secrets, member_id)
}

/// Best-effort plain preview text of a message (for reply snapshots).
fn message_preview(
    state: &ChatRoomStateV1,
    secrets: &HashMap<u32, [u8; 32]>,
    message: &river_core::room_state::message::MessageV1,
) -> (String, String) {
    let author =
        nickname_display(state, secrets, &message.author).unwrap_or_else(|| "Unknown".to_string());
    let preview = decode_body_text(&message.content, secrets)
        .and_then(|(content_type, data)| {
            use river_core::room_state::content::*;
            match content_type {
                CONTENT_TYPE_TEXT => TextContentV1::decode(&data).ok().map(|t| t.text),
                CONTENT_TYPE_REPLY => ReplyContentV1::decode(&data).ok().map(|r| r.text),
                CONTENT_TYPE_EVENT => Some("*joined the room*".to_string()),
                _ => None,
            }
        })
        .unwrap_or_else(|| "[encrypted message]".to_string());
    let flat = preview.replace('\n', " ");
    let short: String = flat.chars().take(80).collect();
    (author, short)
}

fn initialize_last_read(record: &mut RoomRecord) {
    if record.last_read_message_id.is_some() {
        return;
    }
    if let Some(last) = record.room_state.recent_messages.messages.last() {
        record.last_read_message_id = Some(last.id());
    }
}

fn decode_message_text_and_reply(
    msg: &river_core::room_state::message::MessageV1,
    secrets: &HashMap<u32, [u8; 32]>,
) -> Option<(String, Option<MessageId>)> {
    use river_core::room_state::content::*;
    let (content_type, data) = decode_body_text(&msg.content, secrets)?;
    match content_type {
        CONTENT_TYPE_TEXT => TextContentV1::decode(&data).ok().map(|t| (t.text, None)),
        CONTENT_TYPE_REPLY => ReplyContentV1::decode(&data)
            .ok()
            .map(|r| (r.text, Some(r.target_message_id))),
        _ => None,
    }
}

fn message_mentions_self(
    record: &RoomRecord,
    index: usize,
    self_id: MemberId,
    secrets: &HashMap<u32, [u8; 32]>,
) -> bool {
    let messages = &record.room_state.recent_messages.messages;
    let Some(auth) = messages.get(index) else {
        return false;
    };
    let Some((text, reply_to)) = decode_message_text_and_reply(&auth.message, secrets) else {
        return false;
    };
    if river_core::mention::contains_mention_of(&text, self_id) {
        return true;
    }
    if let Some(target) = reply_to {
        if let Some(target_msg) = messages.iter().find(|m| m.id() == target) {
            return target_msg.message.author == self_id;
        }
    }
    false
}

/// `(unread display messages, unread mentions)`: messages after the read
/// marker, authored by others, excluding actions and room events.
fn room_unread_stats(record: &RoomRecord, self_id: Option<MemberId>) -> (usize, usize) {
    let recent = &record.room_state.recent_messages;
    let secrets = record.secrets();
    let marker_index = match record.last_read_message_id.as_ref() {
        None => return (0, 0),
        Some(id) => match recent.messages.iter().position(|m| &m.id() == id) {
            Some(idx) => idx,
            None => return (0, 0),
        },
    };
    let mut unread = 0usize;
    let mut mentions = 0usize;
    for idx in (marker_index + 1)..recent.messages.len() {
        let auth = &recent.messages[idx];
        if auth.message.content.is_action()
            || auth.message.content.is_event()
            || recent.actions_state.deleted.contains(&auth.id())
        {
            continue;
        }
        if self_id == Some(auth.message.author) {
            continue;
        }
        unread += 1;
        if let Some(self_id) = self_id {
            if message_mentions_self(record, idx, self_id, &secrets) {
                mentions += 1;
            }
        }
    }
    (unread, mentions)
}

fn compute_mentions(rooms: &[RoomRecord], read_mentions: &HashSet<String>) -> Vec<Value> {
    let mut out: Vec<(i64, Value)> = Vec::new();
    for room in rooms {
        let Some(self_vk) = room.self_vk() else {
            continue;
        };
        let self_id = MemberId::from(&self_vk);
        let secrets = room.secrets();
        let recent = &room.room_state.recent_messages;
        let marker_index = room
            .last_read_message_id
            .as_ref()
            .and_then(|id| recent.messages.iter().position(|m| &m.id() == id));
        let room_id = room_id_of(&room.owner_vk);
        let room_name = river_core::ecies::unseal_bytes_with_secrets(
            &room.room_state.configuration.configuration.display.name,
            &secrets,
        )
        .ok()
        .map(|b| String::from_utf8_lossy(&b).to_string())
        .unwrap_or_else(|| "Room".to_string());
        for (idx, auth) in recent.messages.iter().enumerate() {
            let msg = &auth.message;
            if msg.author == self_id
                || msg.content.is_action()
                || msg.content.is_event()
                || recent.actions_state.deleted.contains(&auth.id())
            {
                continue;
            }
            if !message_mentions_self(room, idx, self_id, &secrets) {
                continue;
            }
            let Some((raw_text, _)) = decode_message_text_and_reply(msg, &secrets) else {
                continue;
            };
            let body = recent
                .actions_state
                .edited_content
                .get(&auth.id())
                .cloned()
                .unwrap_or(raw_text);
            let flat = body.replace('\n', " ");
            let preview: String = flat.chars().take(280).collect();
            let id = format!("{}:{}", room_id, message_id_string(&auth.id()));
            let read = read_mentions.contains(&id)
                || marker_index.map(|m| idx <= m).unwrap_or(false);
            let timestamp = (msg.time.secs() as i64) * 1000;
            let author_name =
                nickname_display(&room.room_state, &secrets, &msg.author).unwrap_or_else(|| "Unknown".to_string());
            out.push((
                timestamp,
                json!({
                    "id": id,
                    "roomId": room_id,
                    "roomName": room_name,
                    "authorName": author_name,
                    "authorHue": hue_from_id(&msg.author),
                    "preview": preview,
                    "messageId": message_id_string(&auth.id()),
                    "timestamp": timestamp,
                    "read": read,
                }),
            ));
        }
    }
    out.sort_by(|a, b| b.0.cmp(&a.0));
    out.into_iter().take(200).map(|(_, v)| v).collect()
}

fn build_room_json(
    record: &RoomRecord,
    kept: &[RoomRecord],
    outbox: &[OutboxEntry],
) -> Value {
    use river_core::room_state::content::*;
    let state = &record.room_state;
    let secrets = record.secrets();
    let name_tags = names::name_tags(state, &secrets);
    let config = &state.configuration.configuration;

    let name = match river_core::ecies::unseal_bytes_with_secrets(&config.display.name, &secrets) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).to_string(),
        Err(_) => config.display.name.to_string_lossy(),
    };
    let description = config
        .display
        .description
        .as_ref()
        .and_then(|d| {
            river_core::ecies::unseal_bytes_with_secrets(d, &secrets)
                .ok()
                .map(|b| String::from_utf8_lossy(&b).to_string())
        })
        .unwrap_or_default();

    let self_vk = record.self_vk();
    let self_id = self_vk.map(|vk| MemberId::from(&vk));

    // One canonical nickname per member, computed once (canonical() ranks and
    // hashes every record for the id; calling it per message/member adds up).
    let mut nicknames: HashMap<MemberId, String> = HashMap::new();
    for info in &state.member_info.member_info {
        nicknames
            .entry(info.member_info.member_id)
            .or_insert_with(|| {
                nickname_display(state, &secrets, &info.member_info.member_id)
                    .unwrap_or_else(|| "Unknown".to_string())
            });
    }
    let name_of = |id: &MemberId| -> String {
        nicknames
            .get(id)
            .cloned()
            .unwrap_or_else(|| "Unknown".to_string())
    };
    let banned = state.members.banned_member_ids(
        &state.ban_evidence,
        &state.bans,
        &state.member_info,
        &record.room_params(),
    );

    let mut deputy_ids: HashSet<MemberId> = HashSet::new();
    let mut info_member_ids: HashSet<MemberId> = HashSet::new();
    for info in &state.member_info.member_info {
        info_member_ids.insert(info.member_info.member_id);
    }
    for id in info_member_ids {
        for deputy in state.member_info.deputies_of(id) {
            deputy_ids.insert(*deputy);
        }
    }

    let members: Vec<Value> = {
        let mut out = Vec::new();
        // Owner (implicit in members list)
        let owner_id = config.owner_member_id;
        let owner_name = nicknames
            .get(&owner_id)
            .cloned()
            .unwrap_or_else(|| "Owner".to_string());
        out.push(json!({
            "id": member_id_string(&owner_id),
            "displayName": owner_name,
            "shortHandle": member_id_string(&owner_id),
            "avatarHue": hue_from_id(&owner_id),
            "isOwner": true,
            "isSelf": Some(owner_id) == self_id,
            "isBanned": false,
            "isDeputy": false,
            "isNewcomer": false,
            "nameTag": name_tags.get(&owner_id),
            "invitedById": null,
            "presence": "online",
            "joinedAt": 0,
        }));
        for member in &state.members.members {
            let id = member.member.id();
            if banned.contains(&id) {
                continue;
            }
            let display = name_of(&id);
            out.push(json!({
                "id": member_id_string(&id),
                "displayName": display,
                "shortHandle": member_id_string(&id),
                "avatarHue": hue_from_id(&id),
                "isOwner": false,
                "isSelf": Some(id) == self_id,
                "isBanned": false,
                "isDeputy": deputy_ids.contains(&id),
                "isNewcomer": false,
                "nameTag": name_tags.get(&id),
                "invitedById": member_id_string(&member.member.invited_by),
                "presence": "online",
                "joinedAt": 0,
            }));
        }
        out
    };
    let member_count = members.len();
    let mut members = members;
    // Provisional newcomers admitted by proof of work, not yet members.
    let mut provisional_seen: HashSet<MemberId> = HashSet::new();
    for entry in &state.provisional.entries {
        let id = MemberId::from(&entry.provisional.member_vk);
        if id == config.owner_member_id
            || state
                .members
                .members
                .iter()
                .any(|m| m.member.id() == id)
            || banned.contains(&id)
            || !provisional_seen.insert(id)
        {
            continue;
        }
        let display = nickname_display(state, &secrets, &id)
            .unwrap_or_else(|| crate::nickname::generate_default_nickname(&entry.provisional.member_vk));
        members.push(json!({
            "id": member_id_string(&id),
            "displayName": display,
            "shortHandle": member_id_string(&id),
            "avatarHue": hue_from_id(&id),
            "isOwner": false,
            "isSelf": Some(id) == self_id,
            "isBanned": false,
            "isDeputy": false,
            "isNewcomer": true,
            "nameTag": name_tags.get(&id),
            "invitedById": null,
            "presence": "online",
            "joinedAt": 0,
        }));
    }

    let reader_vk = record.self_sk.as_ref().map(|sk| sk.verifying_key());
    let sponsor_offer_json = match river_core::room_state::admission::sponsor::sponsor_offer(
        state,
        &record.owner_vk,
        reader_vk.as_ref(),
    ) {
        river_core::room_state::admission::sponsor::SponsorOffer::NotASponsor => {
            json!({ "kind": "not_a_sponsor" })
        }
        river_core::room_state::admission::sponsor::SponsorOffer::RoomNearlyFull { held, max } => {
            json!({ "kind": "nearly_full", "held": held, "max": max })
        }
        river_core::room_state::admission::sponsor::SponsorOffer::Sponsor(newcomers) => json!({
            "kind": "sponsor",
            "newcomers": newcomers
                .into_iter()
                .map(|n| member_id_string(&n.id))
                .collect::<Vec<_>>(),
        }),
    };

    let actions = &state.recent_messages.actions_state;
    let mut messages: Vec<Value> = Vec::new();
    for auth in &state.recent_messages.messages {
        let msg = &auth.message;
        let id = auth.id();
        if actions.deleted.contains(&id) {
            continue;
        }
        let author_id = msg.author;
        let author_name = name_of(&author_id);
        let decoded = decode_body_text(&msg.content, &secrets);
        let (kind, body, reply_to) = match decoded {
            Some((content_type, data)) => match content_type {
                CONTENT_TYPE_TEXT => {
                    let text = TextContentV1::decode(&data)
                        .map(|t| t.text)
                        .unwrap_or_else(|_| "[unreadable message]".to_string());
                    let body = actions.edited_content.get(&id).cloned().unwrap_or(text);
                    ("message", body, None)
                }
                CONTENT_TYPE_REPLY => {
                    let reply = ReplyContentV1::decode(&data).ok();
                    match reply {
                        Some(reply) => {
                            let body = actions
                                .edited_content
                                .get(&id)
                                .cloned()
                                .unwrap_or(reply.text.clone());
                            let reply_to = Some(json!({
                                "authorName": reply.target_author_name,
                                "preview": reply.target_content_preview,
                                "messageId": message_id_string(&reply.target_message_id),
                            }));
                            ("message", body, reply_to)
                        }
                        None => ("message", "[unreadable reply]".to_string(), None),
                    }
                }
                CONTENT_TYPE_EVENT => ("join", "*joined the room*".to_string(), None),
                CONTENT_TYPE_ACTION => continue,
                _ => ("message", "[unsupported message]".to_string(), None),
            },
            None => ("message", "[encrypted message]".to_string(), None),
        };

        let reactions: Vec<Value> = actions
            .reactions
            .get(&id)
            .map(|map| {
                map.iter()
                    .map(|(emoji, reactors)| {
                        json!({
                            "emoji": emoji,
                            "count": reactors.len(),
                            "reactedByMe": self_id.map(|s| reactors.contains(&s)).unwrap_or(false),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let timestamp_ms = (msg.time.secs() as i64) * 1000 + (msg.time.nanos() / 1_000_000) as i64;
        messages.push(json!({
            "id": message_id_string(&id),
            "roomId": room_id_of(&record.owner_vk),
            "authorId": member_id_string(&author_id),
            "authorName": author_name,
            "authorHue": hue_from_id(&author_id),
            "body": body,
            "timestamp": timestamp_ms,
            "kind": kind,
            "reactions": reactions,
            "replyTo": reply_to,
            "state": "sent",
        }));
    }
    let committed: HashSet<MessageId> = state
        .recent_messages
        .messages
        .iter()
        .map(|auth| auth.id())
        .collect();
    for entry in outbox {
        if entry.owner != record.owner_vk {
            continue;
        }
        if entry
            .committed_id
            .as_ref()
            .is_some_and(|id| committed.contains(id))
        {
            continue;
        }
        let reply_to = entry.reply_to.as_ref().map(|target| {
            json!({
                "messageId": message_id_string(target),
                "authorName": entry.reply_author_name.clone().unwrap_or_default(),
                "preview": entry.reply_preview.clone().unwrap_or_default(),
            })
        });
        let (state, error) = match &entry.state {
            OutboxState::Sending => ("sending", None),
            OutboxState::Failed(reason) => ("failed", Some(reason.clone())),
        };
        messages.push(json!({
            "id": format!("outbox-{}", entry.id),
            "roomId": room_id_of(&record.owner_vk),
            "authorId": member_id_string(&entry.author_id),
            "authorName": entry.author_name,
            "authorHue": hue_from_id(&entry.author_id),
            "body": entry.text,
            "timestamp": entry.timestamp_ms,
            "kind": "message",
            "reactions": [],
            "replyTo": reply_to,
            "state": state,
            "error": error,
        }));
    }
    messages.sort_by_key(|m| m.get("timestamp").and_then(Value::as_i64).unwrap_or(0));

    let (privacy, admission) = match config.privacy_mode {
        PrivacyMode::Private => ("private", "invite_only"),
        PrivacyMode::Public => {
            let admission = if config.public_admission.is_some() {
                "open"
            } else {
                "invite_only"
            };
            ("public", admission)
        }
    };

    let last_activity = messages
        .last()
        .and_then(|m| m.get("timestamp").and_then(Value::as_i64))
        .unwrap_or_else(|| js_sys::Date::now() as i64);

    let self_name = self_id
        .and_then(|id| nicknames.get(&id).cloned())
        .or_else(|| record.self_nickname.clone())
        .unwrap_or_else(|| name.clone());
    let (unread_count, mention_count) = room_unread_stats(record, self_id);

    json!({
        "id": room_id_of(&record.owner_vk),
        "contractId": b58(record.contract_key.id().as_bytes()),
        "name": name,
        "description": description,
        "topic": record.topic,
        "pinned": record.pinned,
        "privacy": privacy,
        "admission": admission,
        "memberIds": members.iter().filter_map(|m| m.get("id").cloned()).collect::<Vec<_>>(),
        "memberCount": member_count,
        "ownerId": member_id_string(&config.owner_member_id),
        "unreadCount": unread_count,
        "mentionCount": mention_count,
        "lastActivityAt": last_activity,
        "avatarHue": hue_from_bytes(&record.owner_vk.to_bytes()),
        "maxMembers": config.max_members,
        "listed": config
            .public_admission
            .as_ref()
            .map(|policy| policy.listed)
            .unwrap_or(false),
        "joined": true,
        "messages": messages,
        "members": members,
        "sponsorOffer": sponsor_offer_json,
        "identities": identity::room_identities_json(record, kept),
        "selfMemberId": self_id.map(|id| member_id_string(&id)),
        "selfName": self_name,
        "isOwner": self_vk.map(|vk| vk == record.owner_vk).unwrap_or(false),
    })
}

fn hue_from_bytes(bytes: &[u8]) -> u32 {
    (bytes
        .iter()
        .fold(0u32, |acc, b| acc.wrapping_mul(31).wrapping_add(*b as u32)))
        % 360
}

fn hue_from_id(id: &MemberId) -> u32 {
    hue_from_bytes(&id.0 .0.to_le_bytes())
}

fn build_snapshot() -> Value {
    let (status, error, loaded, current, mut rooms, room_order, kept, outbound, read_mentions, join, outbox) =
        STATE.with(|s| {
            let s = s.borrow();
            (
                s.status.as_str().to_string(),
                s.error.clone(),
                s.loaded,
                s.current,
                s.rooms.values().cloned().collect::<Vec<_>>(),
                s.room_order.clone(),
                s.kept.clone(),
                s.outbound_dms.clone(),
                s.read_mentions.clone(),
                s.join.as_ref().map(|j| {
                    json!({
                        "ownerId": j.owner_id,
                        "phase": j.phase,
                        "tried": j.tried,
                        "expected": j.expected,
                    })
                }),
                s.outbox.clone(),
            )
        });
    // Persisted order first; rooms missing from it keep the map order after.
    rooms.sort_by_key(|r| {
        room_order
            .iter()
            .position(|key| *key == r.owner_vk.to_bytes())
            .unwrap_or(usize::MAX)
    });
    let rooms_json: Vec<Value> = rooms
        .iter()
        .map(|r| {
            let empty = Vec::new();
            let kept_for_room = kept.get(&r.owner_vk.to_bytes()).unwrap_or(&empty);
            build_room_json(r, kept_for_room, &outbox)
        })
        .collect();
    let joined_ids: HashSet<String> = rooms.iter().map(|r| room_id_of(&r.owner_vk)).collect();
    let dm_threads = dm_ext::dm_threads_json(&rooms, &outbound);
    let mentions = compute_mentions(&rooms, &read_mentions);
    let discover = discover_snapshot_json(&joined_ids);
    let current_room_id = current.and_then(|bytes| {
        rooms
            .iter()
            .find(|r| r.owner_vk.to_bytes() == bytes)
            .map(|r| room_id_of(&r.owner_vk))
    });
    let self_identity = rooms
        .iter()
        .find(|r| current.map(|c| c == r.owner_vk.to_bytes()).unwrap_or(false))
        .and_then(|r| {
            r.self_vk()
                .map(|vk| MemberId::from(&vk))
                .map(|id| {
                    (
                        id,
                        build_room_json(
                            r,
                            kept.get(&r.owner_vk.to_bytes()).map(Vec::as_slice).unwrap_or(&[]),
                            &outbox,
                        ),
                    )
                })
        })
        .map(|(id, room_json)| {
            json!({
                "id": member_id_string(&id),
                "displayName": room_json.get("selfName").cloned().unwrap_or(json!("You")),
                "shortHandle": member_id_string(&id),
                "avatarHue": hue_from_id(&id),
            })
        });
    let viewed = public_room::viewed_snapshot_json();
    let archive = archive::archive_snapshot_json();
    json!({
        "status": status,
        "error": error,
        "loaded": loaded,
        "currentRoomId": current_room_id,
        "self": self_identity,
        "rooms": rooms_json,
        "dmThreads": dm_threads,
        "mentions": mentions,
        "discover": discover,
        "join": join,
        "viewedRoom": viewed,
        "archivedRooms": archive,
    })
}

#[wasm_bindgen]
pub async fn update_room_topic(room_id: String, topic: String) -> Result<(), JsValue> {
    update_room_topic_inner(&room_id, &topic)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn update_room_topic_inner(room_id: &str, topic: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let trimmed: String = topic.trim().chars().take(200).collect();
    with_room_mut(room_id, |room| {
        room.topic = trimmed;
        Ok(())
    })?;
    save_room_to_delegate(&owner).await?;
    notify_change();
    Ok(())
}

#[wasm_bindgen]
pub async fn update_room_pinned(room_id: String, pinned: bool) -> Result<(), JsValue> {
    update_room_pinned_inner(&room_id, pinned)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn update_room_pinned_inner(room_id: &str, pinned: bool) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    with_room_mut(room_id, |room| {
        room.pinned = pinned;
        Ok(())
    })?;
    save_room_to_delegate(&owner).await?;
    notify_change();
    Ok(())
}

/// `rooms_meta` with `room_order` replaced, keeping every other field
/// (`current_room_key`, unknown fields) as stored.
fn meta_with_room_order(
    current: Option<&[u8]>,
    order: &[VerifyingKey],
) -> Result<Option<Vec<u8>>, String> {
    use ciborium::Value as CborValue;
    let wanted = CborValue::serialized(order).map_err(|e| format!("rooms_meta: {e}"))?;
    let mut entries = match current.filter(|b| !b.is_empty()) {
        None => Vec::new(),
        Some(bytes) => match ciborium::de::from_reader::<CborValue, _>(bytes) {
            Ok(CborValue::Map(entries)) => entries,
            Ok(_) => return Err("rooms_meta: not a map".into()),
            Err(e) => return Err(format!("rooms_meta: {e}")),
        },
    };
    match entries
        .iter_mut()
        .find(|(k, _)| k.as_text() == Some("room_order"))
    {
        Some((_, v)) if *v == wanted => return Ok(None),
        Some((_, v)) => *v = wanted,
        None => entries.push((CborValue::Text("room_order".into()), wanted)),
    }
    let mut out = Vec::new();
    ciborium::ser::into_writer(&CborValue::Map(entries), &mut out)
        .map_err(|e| format!("rooms_meta: {e}"))?;
    Ok(Some(out))
}

#[wasm_bindgen]
pub async fn update_room_order(room_ids: Vec<String>) -> Result<(), JsValue> {
    update_room_order_inner(room_ids)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn update_room_order_inner(room_ids: Vec<String>) -> Result<(), String> {
    let mut order: Vec<VerifyingKey> = Vec::new();
    for room_id in room_ids {
        let owner = parse_room_id(&room_id)?;
        let bytes = owner.to_bytes();
        let known = STATE.with(|s| s.borrow().rooms.contains_key(&bytes));
        if known && !order.iter().any(|vk| vk.to_bytes() == bytes) {
            order.push(owner);
        }
    }
    // Keep rooms missing from the caller's list at the end so the stored order
    // always covers every loaded room.
    STATE.with(|s| {
        for key in s.borrow().rooms.keys() {
            if !order.iter().any(|vk| vk.to_bytes() == *key) {
                if let Ok(vk) = VerifyingKey::from_bytes(key) {
                    order.push(vk);
                }
            }
        }
    });
    let key = ROOMS_META_KEY;
    delegate_update(key, 8, |current| meta_with_room_order(current, &order)).await?;
    STATE.with(|s| {
        s.borrow_mut().room_order = order.iter().map(|vk| vk.to_bytes()).collect();
    });
    // The UI already applied the optimistic order; a full snapshot notify here
    // would rebuild every room just to echo the same order and stall the drop.
    Ok(())
}

#[wasm_bindgen]
pub async fn ban_member(room_id: String, member_id: String) -> Result<(), JsValue> {
    moderation::ban_member_impl(&room_id, &member_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn set_deputy(room_id: String, member_id: String, add: bool) -> Result<(), JsValue> {
    moderation::set_deputy_impl(&room_id, &member_id, add)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn sponsor_newcomer(room_id: String, member_id: String) -> Result<(), JsValue> {
    moderation::sponsor_newcomer_impl(&room_id, &member_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub async fn mark_room_read(room_id: String) -> Result<(), JsValue> {
    mark_room_read_inner(&room_id)
        .await
        .map_err(|e| JsValue::from_str(&e))
}

async fn mark_room_read_inner(room_id: &str) -> Result<(), String> {
    let owner = parse_room_id(room_id)?;
    let changed = STATE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(room) = s.rooms.get_mut(&owner.to_bytes()) else {
            return false;
        };
        let Some(last) = room.room_state.recent_messages.messages.last() else {
            return false;
        };
        let latest = last.id();
        if room.last_read_message_id.as_ref() == Some(&latest) {
            return false;
        }
        room.last_read_message_id = Some(latest);
        true
    });
    if changed {
        let _ = save_room_to_delegate(&owner).await;
        notify_change();
    }
    Ok(())
}

async fn save_read_mentions() {
    let list: Vec<String> = STATE.with(|s| {
        let mut ids: Vec<String> = s.borrow().read_mentions.iter().cloned().collect();
        ids.sort();
        ids
    });
    let blob = to_cbor(&list);
    let _ = delegate_update(MENTIONS_READ_KEY, 8, |_| Ok(Some(blob.clone()))).await;
}

#[wasm_bindgen]
pub async fn mark_mention_read(mention_id: String) -> Result<(), JsValue> {
    STATE.with(|s| {
        s.borrow_mut().read_mentions.insert(mention_id);
    });
    save_read_mentions().await;
    notify_change();
    Ok(())
}

#[wasm_bindgen]
pub async fn mark_all_mentions_read() -> Result<(), JsValue> {
    let rooms: Vec<RoomRecord> = STATE.with(|s| s.borrow().rooms.values().cloned().collect());
    let current: HashSet<String> = STATE.with(|s| s.borrow().read_mentions.clone());
    let mentions = compute_mentions(&rooms, &HashSet::new());
    let mut ids: Vec<String> = mentions
        .iter()
        .filter_map(|m| m.get("id").and_then(Value::as_str).map(str::to_string))
        .collect();
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        for id in ids.drain(..) {
            if !current.contains(&id) {
                s.read_mentions.insert(id);
            }
        }
    });
    save_read_mentions().await;
    notify_change();
    Ok(())
}

#[wasm_bindgen]
pub fn hello() -> String {
    format!(
        "bridge ok: delegate {} contract {}",
        delegate_key().encode(),
        b58(
            contract_key_for(&SigningKey::from_bytes(&[1u8; 32]).verifying_key())
                .id()
                .as_bytes()
        )
    )
}
