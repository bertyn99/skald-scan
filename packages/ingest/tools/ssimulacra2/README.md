# ssimulacra2 CLI (SSIMULACRA2 scorer)

Optional dependency for the ingest quality-eval harness
(`pnpm ingest:quality-eval`). The upstream Cloudinary binary is C++ and ships no
prebuilt releases; this is a ~40-line wrapper around
[`fast-ssim2`](https://crates.io/crates/fast-ssim2) (SIMD Rust port of the same
metric) with an equivalent CLI: `ssimulacra2 original.png distorted.png` → one
score on stdout, exit 0.

## Build

```bash
cargo install --path packages/ingest/tools/ssimulacra2
```

This installs `~/.cargo/bin/ssimulacra2`. Make sure `~/.cargo/bin` is on PATH
(`source $HOME/.cargo/env` in `~/.profile` does this), or point the harness at
it with `SSIMULACRA2_BIN=~/.cargo/bin/ssimulacra2`.

Without the binary on PATH, the eval harness still completes and reports
PSNR + SSIM + size; the SSIMULACRA2 columns stay empty (`SSIMULACRA2: missing`).
