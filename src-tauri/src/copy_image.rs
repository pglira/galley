//! The "Copy Image" item of the context menu of the webview. For an image of
//! the `galley` URI scheme, an item replaces the stock item of WebKitGTK: it
//! reads the image file of the open galley and puts its pixels on the
//! clipboard.
//!
//! Only Linux (WebKitGTK) needs this item: on other platforms `install` does
//! nothing. The clipboard reads for a paste in write mode exist for Linux and
//! macOS.

use tauri::{Runtime, WebviewWindow};

#[cfg(target_os = "linux")]
pub fn install<R: Runtime>(window: &WebviewWindow<R>) {
    use tauri::Manager;
    use webkit2gtk::{ContextMenuAction, ContextMenuExt, ContextMenuItem, ContextMenuItemExt, HitTestResultExt, WebViewExt};

    let app = window.app_handle().clone();
    let _ = window.with_webview(move |webview| {
        webview.inner().connect_context_menu(move |_, menu, _, hit| {
            let Some(uri) = hit.image_uri() else { return false };
            let Some(path) = crate::protocol::resolve_uri(&app, &uri) else { return false };
            let items = menu.items();
            let Some(position) =
                items.iter().position(|item| item.stock_action() == ContextMenuAction::CopyImageToClipboard)
            else {
                return false;
            };

            let action = gio::SimpleAction::new("galley-copy-image", None);
            let app = app.clone();
            action.connect_activate(move |_, _| {
                if let Err(e) = copy_to_clipboard(&app, &path) {
                    eprintln!("galley: copy image failed: {e}");
                }
            });
            menu.remove(&items[position]);
            menu.insert(&ContextMenuItem::from_gaction(&action, "Copy Image", None), position as i32);
            false
        });
    });
}

#[cfg(not(target_os = "linux"))]
pub fn install<R: Runtime>(_window: &WebviewWindow<R>) {}

/// Puts the image at `path` on the clipboard as pixels.
#[cfg(target_os = "linux")]
fn copy_to_clipboard<R: Runtime>(app: &tauri::AppHandle<R>, path: &std::path::Path) -> Result<(), String> {
    use gtk::gdk_pixbuf::PixbufLoader;
    use gtk::prelude::*;

    let bytes = crate::protocol::read_open_file(app, path).ok_or("the file is not in an open galley")?;
    let loader = PixbufLoader::new();
    loader.write(&bytes).map_err(|e| e.to_string())?;
    loader.close().map_err(|e| e.to_string())?;
    let pixbuf = loader.pixbuf().ok_or("the file is not an image")?;
    let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    clipboard.set_image(&pixbuf);
    clipboard.store();
    Ok(())
}

/// Returns the image on the clipboard as PNG, or none if the clipboard has
/// no image. WebKitGTK does not give the image to the paste event of the
/// page, so the editor of write mode reads it here.
#[cfg(target_os = "linux")]
pub fn clipboard_png<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
        let png = clipboard
            .wait_for_image()
            .map(|pixbuf| pixbuf.save_to_bufferv("png", &[]).map_err(|e| e.to_string()))
            .transpose();
        let _ = tx.send(png);
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

/// Returns the image on the clipboard as PNG, or none if the clipboard has
/// no image. The editor of write mode reads it here when the paste event of
/// the page has no image.
#[cfg(target_os = "macos")]
pub fn clipboard_png<R: Runtime>(_app: &tauri::AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF};

    // The command runs on a worker thread, which has no autorelease pool.
    objc2::rc::autoreleasepool(|_| {
        let pasteboard = NSPasteboard::generalPasteboard();
        if let Some(png) = pasteboard.dataForType(unsafe { NSPasteboardTypePNG }) {
            return Ok(Some(png.to_vec()));
        }
        match pasteboard.dataForType(unsafe { NSPasteboardTypeTIFF }) {
            Some(tiff) => crate::macos::tiff_png(&tiff).map(Some),
            None => Ok(None),
        }
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn clipboard_png<R: Runtime>(_app: &tauri::AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
    Ok(None)
}

/// Returns the local files on the clipboard, for example files that a file
/// manager copied: the URI list, else the list of GNOME file managers
/// (`x-special/gnome-copied-files`).
#[cfg(target_os = "linux")]
pub fn clipboard_files<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<Vec<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
        let mut uris: Vec<String> = clipboard.wait_for_uris().into_iter().map(|u| u.to_string()).collect();
        if uris.is_empty() {
            let target = gtk::gdk::Atom::intern("x-special/gnome-copied-files");
            if let Some(data) = clipboard.wait_for_contents(&target) {
                let text = String::from_utf8_lossy(&data.data()).into_owned();
                uris = text.lines().filter(|l| l.starts_with("file://")).map(String::from).collect();
            }
        }
        let _ = tx.send(uris);
    })
    .map_err(|e| e.to_string())?;
    let uris = rx.recv().map_err(|e| e.to_string())?;
    Ok(uris
        .iter()
        .filter_map(|u| url::Url::parse(u).ok()?.to_file_path().ok())
        .filter(|p| p.is_file())
        .filter_map(|p| p.to_str().map(String::from))
        .collect())
}

/// Returns the local files on the clipboard, for example files that Finder
/// copied.
#[cfg(target_os = "macos")]
pub fn clipboard_files<R: Runtime>(_app: &tauri::AppHandle<R>) -> Result<Vec<String>, String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
    use objc2_foundation::NSURL;

    // The command runs on a worker thread, which has no autorelease pool.
    objc2::rc::autoreleasepool(|_| {
        let items = NSPasteboard::generalPasteboard().pasteboardItems().unwrap_or_default();
        Ok(items
            .iter()
            .filter_map(|item| item.stringForType(unsafe { NSPasteboardTypeFileURL }))
            // Finder puts file reference URLs (`file:///.file/id=...`) on the
            // clipboard; `filePathURL` turns them into path URLs.
            .filter_map(|u| NSURL::URLWithString(&u)?.filePathURL()?.path())
            .map(|p| std::path::PathBuf::from(p.to_string()))
            .filter(|p| p.is_file())
            .filter_map(|p| p.to_str().map(String::from))
            .collect())
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn clipboard_files<R: Runtime>(_app: &tauri::AppHandle<R>) -> Result<Vec<String>, String> {
    Ok(Vec::new())
}
