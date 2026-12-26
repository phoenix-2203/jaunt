//! zcash_keys is the library Zcash wallets are built on. Money sent to our address must belong to its account 0.
use zcash_address::unified::{self, Container, Encoding, Receiver};
use zcash_keys::keys::UnifiedSpendingKey;
use zcash_protocol::consensus::Network;

#[test]
fn wallet_library_owns_our_address() {
    for n in 0u8..20 {
        let seed: Vec<u8> = (0..64).map(|i| i as u8 ^ n.wrapping_mul(37)).collect();
        let ours = jaunt_zcash_address::address_from_seed(&seed).unwrap();
        let (_, _, ua) = unified::Address::decode(&ours).unwrap();
        let items = ua.items();
        assert_eq!(items.len(), 1, "Orchard only");
        let Receiver::Orchard(raw) = items[0] else { panic!("not an Orchard receiver") };
        let addr = orchard::Address::from_raw_address_bytes(&raw).unwrap();
        let usk = UnifiedSpendingKey::from_seed(&Network::MainNetwork, &seed, zip32::AccountId::ZERO).unwrap();
        let ufvk = usk.to_unified_full_viewing_key();
        assert_eq!(ufvk.orchard().unwrap().scope_for_address(&addr), Some(orchard::keys::Scope::External));
    }
}

#[test]
fn rejects_short_seed() {
    assert!(jaunt_zcash_address::address_from_seed(&[0u8; 8]).is_none());
}
