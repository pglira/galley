//! Saves the page of the webview as a PDF file, without a print dialog. The
//! page decides what prints through its print styles.
//!
//! Linux (WebKitGTK) and macOS (WKWebView) support this. Other platforms
//! return `AppError::Unsupported`, and the frontend opens the print dialog
//! instead.

use crate::error::{AppError, AppResult};
use tauri::WebviewWindow;

/// The page setup of a PDF export.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct PageOptions {
    /// A libpaper paper name such as `a4` or `letter`, or `system` for the
    /// paper size of the system.
    pub paper: String,
    pub landscape: bool,
    /// Top and bottom margin in mm.
    pub margin_vertical: f64,
    /// Left and right margin in mm.
    pub margin_horizontal: f64,
}

#[cfg(target_os = "linux")]
pub async fn export(window: WebviewWindow, path: std::path::PathBuf, options: PageOptions) -> AppResult<()> {
    use std::sync::mpsc;
    use webkit2gtk::PrintOperationExt;

    let uri = glib::filename_to_uri(&path, None).map_err(|e| AppError::Invalid(e.to_string()))?;
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    window
        .with_webview(move |webview| {
            let settings = gtk::PrintSettings::new();
            // GTK names its file printer with this translated text.
            settings.set_printer(&glib::dgettext(Some("gtk30"), "Print to File"));
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_FILE_FORMAT, Some("pdf"));
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_URI, Some(&uri));
            let paper = if options.paper == "system" {
                paper_name()
            } else {
                gtk_paper_name(&options.paper).map(String::from)
            };
            let orientation = if options.landscape {
                gtk::PageOrientation::Landscape
            } else {
                gtk::PageOrientation::Portrait
            };
            settings.set_orientation(orientation);
            let page = gtk::PageSetup::new();
            page.set_paper_size(&gtk::PaperSize::new(paper.as_deref()));
            page.set_orientation(orientation);
            page.set_top_margin(options.margin_vertical, gtk::Unit::Mm);
            page.set_bottom_margin(options.margin_vertical, gtk::Unit::Mm);
            page.set_left_margin(options.margin_horizontal, gtk::Unit::Mm);
            page.set_right_margin(options.margin_horizontal, gtk::Unit::Mm);
            let op = webkit2gtk::PrintOperation::new(&webview.inner());
            op.set_print_settings(&settings);
            op.set_page_setup(&page);
            let failed = tx.clone();
            op.connect_failed(move |_, e| {
                let _ = failed.send(Err(e.to_string()));
            });
            op.connect_finished(move |_| {
                let _ = tx.send(Ok(()));
            });
            op.print();
        })
        .map_err(|e| AppError::Other(e.into()))?;
    // A failed print sends an error and then finishes. The first message counts.
    let result = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| AppError::Other(e.into()))?
        .map_err(|_| AppError::Invalid("the print operation stopped without a result".into()))?;
    result.map_err(|e| AppError::Other(anyhow::anyhow!("PDF export failed: {e}")))?;
    if !path.is_file() {
        return Err(AppError::Invalid(format!("{} was not written", path.display())));
    }
    Ok(())
}

/// The GTK name of the system paper size, as libpaper finds it: `$PAPERSIZE`,
/// then `/etc/papersize`. `None` selects the paper size of the locale.
#[cfg(target_os = "linux")]
fn paper_name() -> Option<String> {
    let name = std::env::var("PAPERSIZE")
        .ok()
        .or_else(|| std::fs::read_to_string("/etc/papersize").ok())?;
    let name = name
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('#'))?
        .to_ascii_lowercase();
    gtk_paper_name(&name).map(String::from)
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn gtk_paper_name(libpaper_name: &str) -> Option<&'static str> {
    Some(match libpaper_name {
        "a3" => "iso_a3",
        "a4" => "iso_a4",
        "a5" => "iso_a5",
        "letter" => "na_letter",
        "legal" => "na_legal",
        _ => return None,
    })
}

/// Prints the web view into the PDF file `path` through `NSPrintOperation`,
/// without the print panel. "system" keeps the paper size of the default
/// printer, else of the region.
#[cfg(target_os = "macos")]
pub async fn export(window: WebviewWindow, path: std::path::PathBuf, options: PageOptions) -> AppResult<()> {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2::{sel, MainThreadMarker};
    use objc2_app_kit::{
        NSPaperOrientation, NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob, NSPrintingPaginationMode, NSWindow,
    };
    use objc2_foundation::{NSCopying, NSSize, NSString, NSURL};
    use objc2_web_kit::WKWebView;
    use std::sync::mpsc;

    const POINTS_PER_MM: f64 = 72.0 / 25.4;
    let paper = match options.paper.as_str() {
        "system" => None,
        name => Some(paper_points(name).ok_or_else(|| AppError::Invalid(format!("unknown paper size {name}")))?),
    };
    let file = path.to_string_lossy().into_owned();
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    window
        .with_webview(move |webview| unsafe {
            let mtm = MainThreadMarker::new_unchecked();
            let view = &*webview.inner().cast::<WKWebView>();
            let ns_window = &*webview.ns_window().cast::<NSWindow>();

            let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
            info.setJobDisposition(NSPrintSaveJob);
            let url = NSURL::fileURLWithPath(&NSString::from_str(&file));
            info.dictionary().setObject_forKey(&*url as &AnyObject, ProtocolObject::from_ref(NSPrintJobSavingURL));
            info.setOrientation(NSPaperOrientation::Portrait);
            if let Some((w, h)) = paper {
                info.setPaperSize(NSSize::new(w, h));
            }
            if options.landscape {
                info.setOrientation(NSPaperOrientation::Landscape);
            }
            info.setTopMargin(options.margin_vertical * POINTS_PER_MM);
            info.setBottomMargin(options.margin_vertical * POINTS_PER_MM);
            info.setLeftMargin(options.margin_horizontal * POINTS_PER_MM);
            info.setRightMargin(options.margin_horizontal * POINTS_PER_MM);
            info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
            info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
            info.setHorizontallyCentered(false);
            info.setVerticallyCentered(false);

            let op = view.printOperationWithPrintInfo(&info);
            op.setShowsPrintPanel(false);
            op.setShowsProgressPanel(false);
            // Without a frame, the print view of WebKit prints blank pages.
            if let Some(print_view) = op.view() {
                print_view.setFrame(view.bounds());
            }
            // The operation must run modal for the window: WebKit draws the
            // pages in its web process, which a blocking run would stop. The
            // operation does not retain the delegate: the delegate keeps
            // itself until its callback.
            let delegate = Retained::into_raw(PrintDelegate::new(mtm, tx));
            op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                ns_window,
                Some(&*delegate),
                Some(sel!(printOperationDidRun:success:contextInfo:)),
                std::ptr::null_mut(),
            );
        })
        .map_err(|e| AppError::Other(e.into()))?;
    let result = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| AppError::Other(e.into()))?
        .map_err(|_| AppError::Invalid("the print operation stopped without a result".into()))?;
    result.map_err(|e| AppError::Other(anyhow::anyhow!("PDF export failed: {e}")))?;
    if !path.is_file() {
        return Err(AppError::Invalid(format!("{} was not written", path.display())));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
struct PrintIvars {
    tx: std::cell::Cell<Option<std::sync::mpsc::Sender<Result<(), String>>>>,
}

#[cfg(target_os = "macos")]
objc2::define_class!(
    // Receives the end of a print operation.
    #[unsafe(super(objc2_foundation::NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[name = "GalleyPrintDelegate"]
    #[ivars = PrintIvars]
    struct PrintDelegate;

    impl PrintDelegate {
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn did_run(&self, _op: &objc2_app_kit::NSPrintOperation, success: objc2::runtime::Bool, _context: *mut std::ffi::c_void) {
            use objc2::rc::Retained;
            use objc2::DefinedClass;

            if let Some(tx) = self.ivars().tx.take() {
                let _ = tx.send(if success.as_bool() { Ok(()) } else { Err("the print operation failed".into()) });
            }
            // Releases the reference that `export` kept, after this call.
            // SAFETY: `export` passed exactly one reference from `into_raw`,
            // and the operation calls this method once.
            if let Some(this) = unsafe { Retained::from_raw(self as *const Self as *mut Self) } {
                let _ = Retained::autorelease_ptr(this);
            }
        }
    }
);

#[cfg(target_os = "macos")]
impl PrintDelegate {
    fn new(mtm: objc2::MainThreadMarker, tx: std::sync::mpsc::Sender<Result<(), String>>) -> objc2::rc::Retained<Self> {
        use objc2::MainThreadOnly;

        let this = Self::alloc(mtm).set_ivars(PrintIvars { tx: std::cell::Cell::new(Some(tx)) });
        unsafe { objc2::msg_send![super(this), init] }
    }
}

/// The size of a libpaper paper name in points, portrait.
#[cfg(target_os = "macos")]
fn paper_points(libpaper_name: &str) -> Option<(f64, f64)> {
    Some(match libpaper_name {
        "a3" => (841.89, 1190.55),
        "a4" => (595.28, 841.89),
        "a5" => (419.53, 595.28),
        "letter" => (612.0, 792.0),
        "legal" => (612.0, 1008.0),
        _ => return None,
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub async fn export(_window: WebviewWindow, _path: std::path::PathBuf, _options: PageOptions) -> AppResult<()> {
    Err(AppError::Unsupported)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_libpaper_names() {
        assert_eq!(gtk_paper_name("a4"), Some("iso_a4"));
        assert_eq!(gtk_paper_name("letter"), Some("na_letter"));
        assert_eq!(gtk_paper_name("b7"), None);
    }
}
