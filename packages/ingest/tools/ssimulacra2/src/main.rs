use std::process::ExitCode;

use fast_ssim2::{PixelDescriptor, PixelSlice, compute_ssimulacra2};

fn run() -> Result<f64, Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() != 2 {
        return Err("usage: ssimulacra2 <original.png> <distorted.png>".into());
    }
    let reference = image::open(&args[0])?.to_rgba8();
    let distorted = image::open(&args[1])?.to_rgba8();
    if reference.dimensions() != distorted.dimensions() {
        return Err(format!(
            "dimension mismatch: {:?} vs {:?}",
            reference.dimensions(),
            distorted.dimensions()
        ).into());
    }
    let (width, height) = reference.dimensions();
    let stride = width as usize * 4;
    let reference_view = PixelSlice::new(
        reference.as_raw(),
        width,
        height,
        stride,
        PixelDescriptor::RGBA8_SRGB,
    )?;
    let distorted_view = PixelSlice::new(
        distorted.as_raw(),
        width,
        height,
        stride,
        PixelDescriptor::RGBA8_SRGB,
    )?;
    Ok(compute_ssimulacra2(&reference_view, &distorted_view)?)
}

fn main() -> ExitCode {
    match run() {
        Ok(score) => {
            println!("{score}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("ssimulacra2: {error}");
            ExitCode::FAILURE
        }
    }
}
