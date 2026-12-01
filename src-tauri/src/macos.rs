//! Helpers for macOS.

use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
use objc2_foundation::{NSData, NSDictionary};

/// The pixels of `image` as PNG, at the resolution of its best
/// representation (the backing scale of the screen for a screenshot).
pub fn image_png(image: &NSImage) -> Result<Vec<u8>, String> {
    let tiff = image.TIFFRepresentation().ok_or("the image has no pixels")?;
    tiff_png(&tiff)
}

/// Converts image data that AppKit reads (TIFF, PNG, JPEG, ...) to PNG.
pub fn tiff_png(data: &NSData) -> Result<Vec<u8>, String> {
    let rep = NSBitmapImageRep::imageRepWithData(data).ok_or("the data is not an image")?;
    let png = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }
        .ok_or("PNG encoding failed")?;
    Ok(png.to_vec())
}

/// Sets `PATH` to the `PATH` of the login shell of the user. An app that
/// Finder or the Dock starts gets only the system `PATH`, so it would not
/// find `claude` and the tools that `claude` runs in the usual install
/// locations (Homebrew, npm).
pub fn use_login_shell_path() {
    const MARK: &str = "__GALLEY_PATH__";
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let Ok(out) = std::process::Command::new(shell)
        .args(["-ilc", &format!("printf '{MARK}%s{MARK}' \"$PATH\"")])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
    else {
        return;
    };
    // The startup files of an interactive shell can print text around it.
    let text = String::from_utf8_lossy(&out.stdout);
    if let Some(path) = text.split(MARK).nth(1).filter(|p| !p.is_empty()) {
        std::env::set_var("PATH", path);
    }
}
