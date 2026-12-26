//! The shielded Zcash address of a wallet seed: ZIP 32 account 0, external scope, default diversifier,
//! encoded as a mainnet unified address with an Orchard receiver only (no transparent part).
//! Any wallet restored from the same seed phrase finds money sent here in its first account.
use orchard::keys::{FullViewingKey, Scope, SpendingKey};
use zcash_address::{
    unified::{self, Encoding, Receiver, Revision, Uitem},
    ToAddress, ZcashAddress,
};
use zip32::AccountId;

const ZCASH_COIN_TYPE: u32 = 133;

pub fn address_from_seed(seed: &[u8]) -> Option<String> {
    // Zcash wallets use the full 64-byte BIP 39 seed.
    if seed.len() != 64 {
        return None;
    }
    let sk = SpendingKey::from_zip32_seed(seed, ZCASH_COIN_TYPE, AccountId::ZERO).ok()?;
    let addr = FullViewingKey::from(&sk).address_at(0u32, Scope::External);
    let ua = unified::Address::try_from_items(Revision::R0, vec![Uitem::Data(Receiver::Orchard(addr.to_raw_address_bytes()))]).ok()?;
    Some(ZcashAddress::from_unified(zcash_protocol::consensus::NetworkType::Main, ua).encode())
}

const CAP: usize = 512;
static mut BUF: [u8; CAP] = [0; CAP];

/// The caller writes the seed here, and reads the address from here.
#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 {
    core::ptr::addr_of_mut!(BUF) as *mut u8
}

/// Returns the address length, or 0 if the seed is unusable. The seed is overwritten either way.
#[no_mangle]
pub extern "C" fn derive(seed_len: usize) -> usize {
    if seed_len > CAP {
        return 0;
    }
    // Single-threaded wasm: nothing else touches BUF during this call.
    let buf = unsafe { &mut *core::ptr::addr_of_mut!(BUF) };
    let out = address_from_seed(&buf[..seed_len]);
    buf.fill(0);
    match out {
        Some(a) if a.len() <= CAP => {
            buf[..a.len()].copy_from_slice(a.as_bytes());
            a.len()
        }
        _ => 0,
    }
}
