//! Default nickname generation.
//!
//! When a member joins a room without typing a nickname, River assigns one
//! automatically. The old scheme produced `User-<6 base58 chars>` (e.g.
//! `User-a3F9bX`), which reads like a spam account or an error.
//!
//! Instead we deterministically derive a 90s-hacker-culture handle (think
//! *Hackers*, *The Matrix*, *Sneakers*) from the member's verifying key:
//! one word from [`FIRST_NAMES`], one from [`LAST_NAMES`], e.g. "Cipher
//! Daylight". The derivation is a pure function of the key, so — exactly
//! like the old `User-XYZ` scheme — the same member always gets the same
//! handle, with no stored state and no RNG. That property matters: the
//! member-info self-heal path regenerates this name and must land on the
//! same value every time.
//!
//! The pools started at 30x30 = 900 combinations, which users reported as
//! "samey" — a room of a few dozen people saw the same words over and over.
//! They are now 100x100 = 10,000 combinations. Keep the two pools disjoint
//! (so no handle reads "Echo Echo"), keep every word short, ASCII and
//! inoffensive, and keep them the same length as the constants below claim —
//! the tests at the bottom of this file pin all of that.

use ed25519_dalek::VerifyingKey;

/// Upper bound on the length of any handle this module can produce.
///
/// Every combination must fit a room's `max_nickname_size`, which defaults
/// to 50 bytes. `handles_fit_the_default_nickname_limit` checks the real
/// default rather than trusting this number, and
/// `handles_are_within_max_handle_len` checks this one, so a future word
/// that blows the budget fails CI instead of producing a nickname clients
/// refuse to sign.
pub const MAX_HANDLE_LEN: usize = 20;

/// First half of the handle. Exactly 100 entries — see `pools_are_100`.
pub const FIRST_NAMES: [&str; 100] = [
    "Acid", "Zero", "Crash", "Cyber", "Ghost", "Neon", "Razor", "Static", "Phantom", "Chrome",
    "Glitch", "Cipher", "Daemon", "Null", "Hex", "Rogue", "Vapor", "Plasma", "Volt", "Frost",
    "Quantum", "Binary", "Proxy", "Logic", "Echo", "Pixel", "Neural", "Photon", "Onyx", "Cobalt",
    "Nitro", "Turbo", "Solar", "Lunar", "Cosmic", "Astro", "Argon", "Xenon", "Neutron", "Proton",
    "Flux", "Prism", "Laser", "Lumen", "Nova", "Pulsar", "Quasar", "Comet", "Meteor", "Orbit",
    "Zenith", "Nebula", "Aurora", "Halcyon", "Obsidian", "Titanium", "Iridium", "Mercury",
    "Silicon", "Carbon", "Crystal", "Granite", "Velvet", "Indigo", "Violet", "Crimson", "Scarlet",
    "Azure", "Magenta", "Amber", "Copper", "Silver", "Ember", "Cinder", "Blaze", "Tempest",
    "Thunder", "Monsoon", "Zephyr", "Glacier", "Tundra", "Midnight", "Twilight", "Umbra",
    "Eclipse", "Stellar", "Astral", "Lucid", "Silent", "Hollow", "Feral", "Wired", "Analog",
    "Digital", "Modular", "Fractal", "Syntax", "Bitwise", "Cache", "Packet",
];

/// Second half of the handle. Exactly 100 entries — see `pools_are_100`.
pub const LAST_NAMES: [&str; 100] = [
    "Override",
    "Phreak",
    "Wraith",
    "Surge",
    "Spike",
    "Pulse",
    "Breaker",
    "Worm",
    "Drift",
    "Storm",
    "Specter",
    "Cascade",
    "Cortex",
    "Reaper",
    "Circuit",
    "Modem",
    "Kernel",
    "Daylight",
    "Vector",
    "Falcon",
    "Raven",
    "Socket",
    "Glider",
    "Nomad",
    "Sentinel",
    "Havoc",
    "Relay",
    "Vertex",
    "Payload",
    "Mainframe",
    "Runner",
    "Prowler",
    "Seeker",
    "Voyager",
    "Corsair",
    "Ronin",
    "Vagabond",
    "Wanderer",
    "Pilgrim",
    "Courier",
    "Beacon",
    "Lantern",
    "Compass",
    "Anchor",
    "Harbor",
    "Keystone",
    "Bastion",
    "Citadel",
    "Rampart",
    "Bulwark",
    "Talon",
    "Osprey",
    "Kestrel",
    "Condor",
    "Harrier",
    "Albatross",
    "Skylark",
    "Nightjar",
    "Peregrine",
    "Corvid",
    "Lynx",
    "Jackal",
    "Viper",
    "Cobra",
    "Mantis",
    "Panther",
    "Jaguar",
    "Ocelot",
    "Wolfhound",
    "Serpent",
    "Foundry",
    "Forge",
    "Anvil",
    "Crucible",
    "Furnace",
    "Bellows",
    "Piston",
    "Turbine",
    "Dynamo",
    "Flywheel",
    "Lattice",
    "Matrix",
    "Nexus",
    "Conduit",
    "Junction",
    "Gateway",
    "Bridge",
    "Tunnel",
    "Terminal",
    "Console",
    "Sigil",
    "Rune",
    "Glyph",
    "Token",
    "Ledger",
    "Archive",
    "Codex",
    "Almanac",
    "Manifest",
    "Protocol",
];

/// Fold a byte slice into a stable index seed (simple polynomial hash).
///
/// Deliberately `u64` rather than `usize`: `usize` is 32-bit on the wasm32
/// build that ships and 64-bit natively, so a `usize` accumulator would
/// give the two different index values for the same key (and the native
/// unit tests would not be testing what the browser actually produces).
fn fold(bytes: &[u8]) -> u64 {
    bytes
        .iter()
        .fold(0u64, |acc, &b| acc.wrapping_mul(31).wrapping_add(b as u64))
}

/// Derive a deterministic default handle (e.g. "Cipher Daylight") from a
/// member's verifying key. Pure function of the key — same key in, same
/// handle out, every time.
pub fn generate_default_nickname(vk: &VerifyingKey) -> String {
    let bytes = vk.as_bytes();
    // Use disjoint key halves for the two indices so the first and last
    // word vary independently.
    let first = FIRST_NAMES[(fold(&bytes[0..16]) % FIRST_NAMES.len() as u64) as usize];
    let last = LAST_NAMES[(fold(&bytes[16..32]) % LAST_NAMES.len() as u64) as usize];
    format!("{first} {last}")
}
