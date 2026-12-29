//! Deterministic default handle generation, ported from `ui/src/nickname.rs`
//! so identities created in Better River get the same "Cipher Daylight" style
//! names the Dioxus client assigns.

use ed25519_dalek::VerifyingKey;

const FIRST_NAMES: [&str; 100] = [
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

const LAST_NAMES: [&str; 100] = [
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

fn fold(bytes: &[u8]) -> u64 {
    bytes
        .iter()
        .fold(0u64, |acc, &b| acc.wrapping_mul(31).wrapping_add(b as u64))
}

pub fn generate_default_nickname(vk: &VerifyingKey) -> String {
    let bytes = vk.as_bytes();
    let first = FIRST_NAMES[(fold(&bytes[0..16]) % FIRST_NAMES.len() as u64) as usize];
    let last = LAST_NAMES[(fold(&bytes[16..32]) % LAST_NAMES.len() as u64) as usize];
    format!("{first} {last}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::SigningKey;

    #[test]
    fn generated_name_is_deterministic_and_in_pools() {
        let vk = SigningKey::from_bytes(&[7u8; 32]).verifying_key();
        let name = generate_default_nickname(&vk);
        assert_eq!(name, generate_default_nickname(&vk));
        let (first, last) = name.split_once(' ').expect("two words");
        assert!(FIRST_NAMES.contains(&first));
        assert!(LAST_NAMES.contains(&last));
        assert!(name.len() <= 20);
    }
}
