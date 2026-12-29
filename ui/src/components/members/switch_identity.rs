//! Switch identity: the room-scoped dialog for choosing which of the user's
//! identities in this room signs their messages.

use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::rc::Rc;

use dioxus::prelude::*;
use ed25519_dalek::VerifyingKey;
use river_core::room_state::member::MemberId;

use crate::components::app::freenet_api::archived_recovery::{
    alternate_identities, claim_switch, create_new_identity, load_alternate_identities, own_name,
    switch_identity,
};
use crate::components::app::{CURRENT_ROOM, ROOMS};
use crate::components::conversation::avatar;
use crate::components::icons::{line_icon, EDIT_ICON_PATH, IMPORT_ICON_PATH, PLUS_ICON_PATH};
use crate::components::members::rename_current_identity_in_room;
use crate::components::user_wait_dots::LocalModals;
use crate::room_data::RoomData;
use crate::util::signal_guard;

/// One identity line in the dialog. Built once per render from the room and
/// the alternate copies, so the markup has no crypto or secret lookups in it.
#[derive(Clone, PartialEq, Eq, Debug)]
struct IdentityRow {
    identity: VerifyingKey,
    name: String,
    member_id: String,
    initials: String,
    hue: Option<u16>,
    is_current: bool,
    is_member: bool,
}

fn short_member_id(identity: &VerifyingKey) -> String {
    MemberId::from(identity)
        .to_string()
        .chars()
        .take(8)
        .collect()
}

fn identity_row(
    identity: VerifyingKey,
    name: Option<String>,
    is_current: bool,
    is_member: bool,
    salt: Option<&[u8; 32]>,
) -> IdentityRow {
    let name = name
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| format!("Member {}", short_member_id(&identity)));
    IdentityRow {
        member_id: short_member_id(&identity),
        initials: avatar::initials(&name),
        hue: salt.map(|salt| avatar::display_hue(salt, identity.as_bytes())),
        name,
        identity,
        is_current,
        is_member,
    }
}

/// Whether `identity` is a member (or the owner, or a waiting newcomer) in the
/// room's current state. A saved identity can stop being a member later; the
/// dialog says so instead of pretending the switch will let them post.
fn identity_in_room(room: &RoomData, identity: &VerifyingKey) -> bool {
    *identity == room.owner_vk
        || room
            .room_state
            .members
            .members
            .iter()
            .any(|member| member.member.member_vk == *identity)
        || room
            .room_state
            .provisional
            .entries
            .iter()
            .any(|entry| entry.provisional.member_vk == *identity)
}

/// The dialog's rows: the identity in use first, then every other known
/// identity for this room, sorted by name. Duplicates and copies without a
/// private key cannot be switched to and are left out. Pure.
fn build_identity_rows(
    current: &RoomData,
    alternates: &[RoomData],
    salt: Option<&[u8; 32]>,
) -> Vec<IdentityRow> {
    let mut rows = Vec::new();
    let mut seen: HashSet<[u8; 32]> = HashSet::new();

    if let Some(identity) = current.self_verifying_key() {
        seen.insert(identity.to_bytes());
        rows.push(identity_row(
            identity,
            own_name(current),
            true,
            identity_in_room(current, &identity),
            salt,
        ));
    }

    let mut others = Vec::new();
    for alternate in alternates {
        if alternate.signing_key().is_none() {
            continue;
        }
        let Some(identity) = alternate.self_verifying_key() else {
            continue;
        };
        if !seen.insert(identity.to_bytes()) {
            continue;
        }
        others.push(identity_row(
            identity,
            own_name(alternate),
            false,
            identity_in_room(current, &identity),
            salt,
        ));
    }
    others.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.member_id.cmp(&b.member_id))
    });
    rows.extend(others);
    rows
}

/// Switch to `identity`, keeping the current identity first (the backend does
/// the storage). Every signal write is deferred; the one-switch claim is
/// synchronous so a double click cannot start two switches.
fn start_switch(
    owner: VerifyingKey,
    identity: VerifyingKey,
    name: String,
    mut busy: Signal<Option<VerifyingKey>>,
    mut error: Signal<Option<String>>,
    mut notice: Signal<Option<String>>,
    mut alternates: Signal<Vec<RoomData>>,
) {
    if !claim_switch() {
        crate::util::defer(move || {
            error.set(Some(
                "A switch is already in progress. Try again when it finishes.".to_string(),
            ));
        });
        return;
    }
    crate::util::defer(move || {
        busy.set(Some(identity));
        error.set(None);
        notice.set(None);
    });
    crate::util::safe_spawn_local(async move {
        let result = switch_identity(owner, identity).await;
        // switch_identity updates the in-memory kept list before returning, so
        // the new alternates already contain the identity just replaced.
        let refreshed = result.as_ref().ok().map(|_| alternate_identities(owner));
        crate::util::defer(move || {
            busy.set(None);
            match result {
                Ok(()) => {
                    if let Some(rows) = refreshed {
                        alternates.set(rows);
                    }
                    notice.set(Some(format!("You're now using {name} in this room.")));
                }
                Err(e) => error.set(Some(e)),
            }
        });
    });
}

/// Create a fresh identity for the room and switch to it; the current identity
/// is kept first, so the switch can be reversed.
fn start_create_identity(
    owner: VerifyingKey,
    mut creating: Signal<bool>,
    mut error: Signal<Option<String>>,
    mut notice: Signal<Option<String>>,
    mut alternates: Signal<Vec<RoomData>>,
) {
    if !claim_switch() {
        crate::util::defer(move || {
            error.set(Some(
                "A switch is already in progress. Try again when it finishes.".to_string(),
            ));
        });
        return;
    }
    crate::util::defer(move || {
        creating.set(true);
        error.set(None);
        notice.set(None);
    });
    crate::util::safe_spawn_local(async move {
        let result = create_new_identity(owner).await;
        let refreshed = result.as_ref().ok().map(|_| alternate_identities(owner));
        crate::util::defer(move || {
            creating.set(false);
            match result {
                Ok((_, name)) => {
                    if let Some(rows) = refreshed {
                        alternates.set(rows);
                    }
                    notice.set(Some(format!(
                        "Created {name}. You're now using it in this room."
                    )));
                }
                Err(e) => error.set(Some(e)),
            }
        });
    });
}

#[component]
pub(crate) fn SwitchIdentityModal(is_active: Signal<bool>) -> Element {
    let local_modals = use_context::<LocalModals>();
    let mut import_modal_active = local_modals.import_identity;

    let mut alternates = use_signal(Vec::<RoomData>::new);
    let mut loaded_for = use_signal(|| None::<VerifyingKey>);
    let mut busy = use_signal(|| None::<VerifyingKey>);
    let mut creating = use_signal(|| false);
    let mut renaming = use_signal(|| false);
    let mut rename_text = use_signal(String::new);
    let mut rename_error = use_signal(|| None::<String>);
    let mut error = use_signal(|| None::<String>);
    let mut notice = use_signal(|| None::<String>);
    // Which (open, room) the effect last handled: a contended nudge or a
    // status signal must not restart the load and wipe the result message.
    let last_request = use_hook(|| Rc::new(RefCell::new(None::<(bool, Option<VerifyingKey>)>)));
    let load_generation = use_hook(|| Rc::new(Cell::new(0u64)));

    use_effect(move || {
        signal_guard::anchor();
        let open = match is_active.try_read() {
            Ok(open) => *open,
            Err(_) => {
                signal_guard::schedule_nudge();
                return;
            }
        };
        let owner = match CURRENT_ROOM.try_read() {
            Ok(room) => room.owner_key,
            Err(_) => {
                signal_guard::schedule_nudge();
                return;
            }
        };
        let request = (open, owner);
        if *last_request.borrow() == Some(request) {
            return;
        }
        *last_request.borrow_mut() = Some(request);

        let mine = load_generation.get().wrapping_add(1);
        load_generation.set(mine);
        busy.set(None);
        creating.set(false);
        renaming.set(false);
        rename_text.set(String::new());
        rename_error.set(None);
        error.set(None);
        notice.set(None);
        loaded_for.set(None);
        alternates.set(Vec::new());
        let Some(owner) = owner.filter(|_| open) else {
            return;
        };
        let generation = load_generation.clone();
        crate::util::safe_spawn_local(async move {
            // Reload from the node first: another tab may have added a kept
            // identity since this page loaded. On failure the old list stays.
            let rows = load_alternate_identities(owner).await;
            let still_open = is_active.try_peek().is_ok_and(|open| *open);
            let still_here = CURRENT_ROOM
                .try_peek()
                .is_ok_and(|room| room.owner_key == Some(owner));
            if generation.get() != mine || !still_open || !still_here {
                return;
            }
            crate::util::defer(move || {
                if generation.get() != mine {
                    return;
                }
                alternates.set(rows);
                loaded_for.set(Some(owner));
            });
        });
    });

    let on_close = use_callback(move |_| {
        if busy.try_peek().is_ok_and(|busy| busy.is_some())
            || creating.try_peek().is_ok_and(|creating| *creating)
        {
            return;
        }
        crate::util::defer(move || {
            if let Ok(mut open) = is_active.try_write() {
                *open = false;
            }
        });
    });

    let commit_rename = use_callback(move |(owner, value): (VerifyingKey, String)| {
        crate::util::defer(
            move || match rename_current_identity_in_room(owner, &value) {
                Ok(Some(name)) => {
                    renaming.set(false);
                    rename_error.set(None);
                    notice.set(Some(format!("Renamed to {name}.")));
                }
                Ok(None) => {
                    renaming.set(false);
                    rename_error.set(None);
                }
                Err(e) => rename_error.set(Some(e)),
            },
        );
    });

    signal_guard::anchor();
    let open = match is_active.try_read() {
        Ok(open) => *open,
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    if !open {
        return rsx! {};
    }
    let owner = match CURRENT_ROOM.try_read() {
        Ok(room) => room.owner_key,
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let Some(owner) = owner else {
        return rsx! {};
    };
    let busy_identity = match busy.try_read() {
        Ok(busy) => *busy,
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let creating_now = match creating.try_read() {
        Ok(creating) => *creating,
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let renaming_now = match renaming.try_read() {
        Ok(renaming) => *renaming,
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let rename_error_text = match rename_error.try_read() {
        Ok(error) => error.clone(),
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let error_text = match error.try_read() {
        Ok(error) => error.clone(),
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let notice_text = match notice.try_read() {
        Ok(notice) => notice.clone(),
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };
    let loaded = match loaded_for.try_read() {
        Ok(loaded) => *loaded == Some(owner),
        Err(_) => {
            signal_guard::schedule_nudge();
            return rsx! {};
        }
    };

    let salt = {
        crate::avatar_salt::ensure_avatar_salt(owner.to_bytes());
        crate::avatar_salt::salt_for_render(&owner.to_bytes())
    };
    let (room_name, rows) = {
        let Ok(rooms) = ROOMS.try_read() else {
            signal_guard::schedule_nudge();
            return rsx! {};
        };
        let Some(room) = rooms.map.get(&owner) else {
            return rsx! {};
        };
        let Ok(alternate_rows) = alternates.try_read() else {
            signal_guard::schedule_nudge();
            return rsx! {};
        };
        (
            room.display_name(),
            build_identity_rows(room, &alternate_rows, salt.as_ref()),
        )
    };
    let current_row = rows.iter().find(|row| row.is_current).cloned();
    let other_rows: Vec<IdentityRow> = rows.into_iter().filter(|row| !row.is_current).collect();

    rsx! {
        div {
            "data-testid": "switch-identity-backdrop",
            class: "fixed inset-0 bg-black/50 flex items-center justify-center z-50",
            onclick: move |_| on_close.call(()),
            crate::modal_a11y::DialogA11yGuard {
                dialog_id: "switch-identity-modal".to_string(),
                on_close: Some(on_close),
            }
            div {
                id: "switch-identity-modal",
                role: "dialog",
                "aria-modal": "true",
                "aria-labelledby": "switch-identity-modal-title",
                tabindex: "-1",
                class: "bg-panel border border-border rounded-xl shadow-lg p-6 max-w-lg w-full mx-4 max-h-[85vh] overflow-y-auto",
                onclick: move |e| e.stop_propagation(),
                h3 {
                    id: "switch-identity-modal-title",
                    class: "text-[16px] font-semibold text-text",
                    "Switch identity"
                }
                p { class: "mt-1.5 mb-4 text-[13px] text-text-muted [overflow-wrap:anywhere]",
                    "Choose who you post as in {room_name}. Your current identity is kept here so you can switch back."
                }

                div { class: "space-y-2",
                    if let Some(row) = current_row {
                        if renaming_now {
                            div {
                                "data-testid": "identity-row-{row.member_id}",
                                "data-current": "true",
                                class: "rounded-xl border border-border bg-surface px-3 py-3",
                                label {
                                    r#for: "identity-rename-input",
                                    class: "block text-[12px] font-medium text-text-muted",
                                    "Identity name"
                                }
                                input {
                                    id: "identity-rename-input",
                                    "data-testid": "identity-rename-input",
                                    r#type: "text",
                                    class: "mt-1.5 w-full px-3 py-2 bg-panel border border-border rounded-lg text-[15px] font-medium text-text focus:outline-none focus:border-link",
                                    "aria-label": "Identity name",
                                    value: "{rename_text}",
                                    disabled: creating_now || busy_identity.is_some(),
                                    oninput: move |evt| {
                                        rename_text.set(evt.value());
                                        if rename_error.try_read().is_ok_and(|e| e.is_some()) {
                                            crate::util::defer(move || rename_error.set(None));
                                        }
                                    },
                                    onmounted: move |cx| {
                                        let element = cx.data();
                                        crate::util::safe_spawn_local(async move {
                                            let _ = element.set_focus(true).await;
                                        });
                                    },
                                    onkeydown: move |evt: KeyboardEvent| {
                                        if evt.key() == Key::Enter {
                                            evt.prevent_default();
                                            evt.stop_propagation();
                                            commit_rename.call((owner, rename_text()));
                                        } else if evt.key() == Key::Escape {
                                            evt.prevent_default();
                                            evt.stop_propagation();
                                            crate::util::defer(move || {
                                                renaming.set(false);
                                                rename_error.set(None);
                                            });
                                        }
                                    },
                                }
                                if let Some(err) = rename_error_text.clone() {
                                    p {
                                        "data-testid": "identity-rename-error",
                                        role: "alert",
                                        class: "mt-1.5 text-[12.5px] text-danger",
                                        "{err}"
                                    }
                                }
                                div { class: "mt-2.5 flex items-center justify-end gap-2",
                                    button {
                                        "data-testid": "identity-rename-cancel",
                                        r#type: "button",
                                        class: "px-3 py-1.5 rounded-lg text-[13px] font-medium text-text-secondary hover:text-text hover:bg-surface-hover transition-colors",
                                        onclick: move |_| crate::util::defer(move || {
                                            renaming.set(false);
                                            rename_error.set(None);
                                        }),
                                        "Cancel"
                                    }
                                    button {
                                        "data-testid": "identity-rename-save",
                                        r#type: "button",
                                        class: "px-3 py-1.5 bg-accent text-white text-[13px] font-semibold rounded-lg hover:opacity-90 transition-opacity",
                                        onclick: move |_| commit_rename.call((owner, rename_text())),
                                        "Save name"
                                    }
                                }
                            }
                        } else {
                            div {
                                "data-testid": "identity-row-{row.member_id}",
                                "data-current": "true",
                                class: "flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5",
                                span {
                                    "aria-hidden": "true",
                                    class: format!(
                                        "msg-avatar member-avatar{}",
                                        if row.hue.is_some() { " msg-avatar-hued" } else { "" },
                                    ),
                                    style: avatar::avatar_style(row.hue),
                                    "{row.initials}"
                                }
                                span { class: "min-w-0 flex-1",
                                    span { class: "block truncate text-[15px] font-semibold text-text", title: "{row.name}", "{row.name}" }
                                    span { class: "block truncate text-[13px] text-text-muted", "Member ID {row.member_id}" }
                                }
                                span {
                                    class: "flex-shrink-0 inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-link",
                                    "Current"
                                }
                                {
                                    let start_name = row.name.clone();
                                    rsx! {
                                        button {
                                            "data-testid": "identity-rename-start",
                                            r#type: "button",
                                            class: "flex-shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg text-text-muted hover:text-text hover:bg-surface-hover border border-transparent hover:border-border transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-link)]",
                                            "aria-label": "Rename current identity",
                                            title: "Rename identity",
                                            disabled: busy_identity.is_some() || creating_now,
                                            onclick: move |_| {
                                                let name = start_name.clone();
                                                crate::util::defer(move || {
                                                    rename_text.set(name);
                                                    rename_error.set(None);
                                                    error.set(None);
                                                    notice.set(None);
                                                    renaming.set(true);
                                                });
                                            },
                                            {line_icon(EDIT_ICON_PATH, 14)}
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if !loaded {
                        p {
                            "data-testid": "identity-switcher-loading",
                            class: "py-2 text-[13px] text-text-muted",
                            "Checking for saved identities\u{2026}"
                        }
                    } else if other_rows.is_empty() {
                        div {
                            "data-testid": "identity-switcher-empty",
                            class: "rounded-xl border border-dashed border-border px-4 py-4",
                            p { class: "text-[15px] font-medium text-text", "You only have one identity in this room." }
                            p { class: "mt-1 text-[13px] text-text-muted",
                                "Create a new identity or import an identity token to add another one. Your current identity stays saved, so you can switch back."
                            }
                        }
                    } else {
                        div { "data-testid": "identity-options", class: "space-y-2",
                            for row in other_rows {
                                {
                                    let row_identity = row.identity;
                                    let row_busy = busy_identity == Some(row_identity);
                                    let disabled =
                                        busy_identity.is_some() || creating_now || renaming_now;
                                    let option_id = row.member_id.clone();
                                    let aria = if row.is_member {
                                        format!("Switch to {}", row.name)
                                    } else {
                                        format!("Switch to {} (not a member)", row.name)
                                    };
                                    let click_name = row.name.clone();
                                    rsx! {
                                        button {
                                            key: "{option_id}",
                                            r#type: "button",
                                            "data-testid": "identity-row-{option_id}",
                                            "data-current": "false",
                                            class: "w-full flex items-center gap-3 rounded-xl border border-border bg-transparent hover:bg-surface px-3 py-2.5 text-left transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-link)]",
                                            disabled,
                                            "aria-label": "{aria}",
                                            title: "{aria}",
                                            onclick: move |_| start_switch(
                                                owner,
                                                row_identity,
                                                click_name.clone(),
                                                busy,
                                                error,
                                                notice,
                                                alternates,
                                            ),
                                            span {
                                                "aria-hidden": "true",
                                                class: format!(
                                                    "msg-avatar member-avatar{}",
                                                    if row.hue.is_some() { " msg-avatar-hued" } else { "" },
                                                ),
                                                style: avatar::avatar_style(row.hue),
                                                "{row.initials}"
                                            }
                                            span { class: "min-w-0 flex-1",
                                                span { class: "block truncate text-[15px] font-semibold text-text", "{row.name}" }
                                                span { class: "block truncate text-[13px] text-text-muted",
                                                    "Member ID {row.member_id}"
                                                    if !row.is_member {
                                                        span { class: "text-warning-text", " \u{00b7} Not a member" }
                                                    }
                                                }
                                            }
                                            span {
                                                class: if row_busy {
                                                    "flex-shrink-0 text-[13px] font-medium text-text-muted"
                                                } else {
                                                    "flex-shrink-0 text-[13px] font-medium text-link"
                                                },
                                                if row_busy { "Switching\u{2026}" } else { "Switch" }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if let Some(err) = error_text {
                    p {
                        "data-testid": "identity-switcher-error",
                        role: "alert",
                        class: "mt-3 rounded-lg bg-error-bg px-3 py-2 text-[13px] text-danger",
                        "{err}"
                    }
                }
                if let Some(msg) = notice_text {
                    p {
                        "data-testid": "identity-switcher-notice",
                        role: "status",
                        class: "mt-3 rounded-lg bg-success-bg px-3 py-2 text-[13px] text-success",
                        "{msg}"
                    }
                }

                p { class: "mt-4 text-[13px] text-text-muted",
                    "Your identity is separate in every room, so this changes only who you post as here. Close other tabs and the desktop app first, or one of them could switch it back."
                }

                div { class: "mt-4 flex flex-wrap items-center justify-between gap-3",
                    div { class: "flex flex-wrap items-center gap-2",
                        button {
                            "data-testid": "identity-switcher-create",
                            r#type: "button",
                            class: "inline-flex items-center gap-1.5 px-3 py-2 bg-accent text-white text-[13px] font-medium rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed",
                            disabled: busy_identity.is_some() || creating_now || renaming_now,
                            onclick: move |_| start_create_identity(
                                owner,
                                creating,
                                error,
                                notice,
                                alternates,
                            ),
                            {line_icon(PLUS_ICON_PATH, 14)}
                            if creating_now {
                                span { "Creating\u{2026}" }
                            } else {
                                span { "Create new identity" }
                            }
                        }
                        button {
                            "data-testid": "identity-switcher-import",
                            r#type: "button",
                            class: "inline-flex items-center gap-1.5 px-3 py-2 bg-surface hover:bg-surface-hover border border-border-hover text-text text-[13px] font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
                            disabled: busy_identity.is_some() || creating_now || renaming_now,
                            onclick: move |_| {
                                if busy.try_peek().is_ok_and(|busy| busy.is_some())
                                    || creating.try_peek().is_ok_and(|creating| *creating)
                                {
                                    return;
                                }
                                crate::util::defer(move || {
                                    if let Ok(mut open) = is_active.try_write() {
                                        *open = false;
                                    }
                                    if let Ok(mut open) = import_modal_active.try_write() {
                                        *open = true;
                                    }
                                });
                            },
                            {line_icon(IMPORT_ICON_PATH, 14)}
                            span { "Import identity" }
                        }
                    }
                    button {
                        "data-testid": "identity-switcher-close",
                        r#type: "button",
                        class: "ml-auto px-4 py-2 rounded-lg text-sm font-semibold text-text-secondary hover:text-text hover:bg-surface transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
                        disabled: busy_identity.is_some() || creating_now,
                        onclick: move |_| on_close.call(()),
                        "Close"
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::SigningKey;

    fn room_with(owner: &SigningKey, seed: u8, name: Option<&str>) -> RoomData {
        let mut room = crate::room_data::test_minimal_room_data(owner.verifying_key());
        let sk = SigningKey::from_bytes(&[seed; 32]);
        room.self_sk = Some(sk.clone());
        room.self_vk = Some(sk.verifying_key());
        room.self_nickname = name.map(str::to_owned);
        room
    }

    #[test]
    fn rows_are_current_first_then_named_alternates_once_each() {
        let owner = SigningKey::from_bytes(&[1; 32]);
        let current = room_with(&owner, 1, Some("Owner"));
        let zed = room_with(&owner, 3, Some("Zed"));
        let alice = room_with(&owner, 2, Some("Alice"));
        let mut keyless = room_with(&owner, 4, Some("No key"));
        keyless.self_sk = None;

        let rows = build_identity_rows(&current, &[zed.clone(), alice.clone(), zed, keyless], None);
        let listed: Vec<_> = rows
            .iter()
            .map(|row| (row.name.as_str(), row.is_current, row.is_member))
            .collect();
        assert_eq!(
            listed,
            [
                ("Owner", true, true),
                ("Alice", false, false),
                ("Zed", false, false)
            ]
        );
        // The identity in use is never offered as a switch target as well.
        assert_eq!(
            rows.iter().filter(|row| row.is_current).count(),
            1,
            "one current row"
        );
    }

    #[test]
    fn a_nameless_identity_gets_a_short_member_label_not_an_empty_row() {
        let owner = SigningKey::from_bytes(&[1; 32]);
        let current = room_with(&owner, 1, None);
        let row = &build_identity_rows(&current, &[], None)[0];
        assert_eq!(
            row.name,
            format!("Member {}", short_member_id(&owner.verifying_key()))
        );
        assert_eq!(row.member_id.len(), 8);
        assert!(!row.initials.is_empty());
    }

    #[test]
    fn a_saved_identity_that_is_not_in_the_room_is_marked_not_a_member() {
        let owner = SigningKey::from_bytes(&[1; 32]);
        let current = room_with(&owner, 1, Some("Owner"));
        let alt = room_with(&owner, 2, Some("Former member"));
        let rows = build_identity_rows(&current, &[alt], None);
        assert!(!rows[1].is_member, "not in members or provisional entries");
        // The owner is a member from the room key alone.
        assert!(rows[0].is_member);
    }
}
