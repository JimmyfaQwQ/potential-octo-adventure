//! Ink core.
//!
//! The logic lives in plain Rust modules that are tested natively with
//! `cargo test`. The `#[wasm_bindgen]` functions in this file are a thin layer
//! over them and only pass numbers and byte arrays across the boundary.
//!
//! For now this crate holds a single function. It exists to prove the build
//! chain (Rust -> wasm -> Vite -> browser) before the real work starts.

use wasm_bindgen::prelude::*;

/// The version of the stored stroke format. Stored pages will carry this as
/// their first byte so old pages can still be read after the format changes.
pub const FORMAT_VERSION: u32 = 1;

/// Returns the stroke format version this build reads and writes.
#[wasm_bindgen(js_name = formatVersion)]
pub fn format_version() -> u32 {
    FORMAT_VERSION
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_the_format_version() {
        assert_eq!(format_version(), 1);
    }
}
