//! The galley directory: documents, their snapshots and the annotations on them.
//!
//! ```text
//! <root>/
//!   GALLEY.md
//!   <document>/        e.g. 2026-10-09_1430_cache-design
//!     01/              snapshot
//!       document.md    written by the agent (or document.pdf), or by the reviewer in write mode
//!       images/        written by the agent
//!       questions.md   questions to the reviewer, written by the agent
//!       annotations.md written by Galley
//!       annotations/   screenshots of region annotations, written by Galley
//! ```

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const RULES_FILE: &str = "GALLEY.md";
pub const DOCUMENT_FILE: &str = "document.md";
pub const PDF_FILE: &str = "document.pdf";
pub const ANNOTATIONS_FILE: &str = "annotations.md";
pub const QUESTIONS_FILE: &str = "questions.md";
pub const REGIONS_DIR: &str = "annotations";
pub const IMAGES_DIR: &str = "images";
/// The file extensions of the images that write mode adds to a snapshot.
const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "svg", "webp"];
pub const RULES_TEMPLATE: &str = include_str!("GALLEY.md");

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Snapshot {
    pub name: String,
    pub path: String,
    /// The file name of the document: `document.md` or `document.pdf`.
    pub document: String,
    /// Modification time of the document in milliseconds since the Unix epoch.
    pub document_modified: u64,
    /// Modification time of `annotations.md`, or `None` if the file does not exist.
    pub annotations_modified: Option<u64>,
    /// Modification time of `questions.md`, or `None` if the file does not exist.
    pub questions_modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Document {
    pub name: String,
    pub path: String,
    /// Snapshots in ascending order.
    pub snapshots: Vec<Snapshot>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Galley {
    pub path: String,
    pub has_rules: bool,
    /// Documents in descending order of name, so the newest document is first.
    pub documents: Vec<Document>,
}

fn is_snapshot_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|b| b.is_ascii_digit())
}

fn modified_ms(path: &Path) -> Option<u64> {
    let meta = std::fs::metadata(path).ok()?;
    let t = meta.modified().ok()?;
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn path_string(path: &Path) -> AppResult<String> {
    path.to_str().map(String::from).ok_or(AppError::NonUtf8Path)
}

fn subdirs(dir: &Path) -> AppResult<Vec<(String, PathBuf)>> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        out.push((name, entry.path()));
    }
    Ok(out)
}

/// Lists all documents and snapshots under `root`. A snapshot is a directory
/// with a numeric name that contains `document.md` or `document.pdf`. If both
/// files exist, `document.md` is the document. Documents without snapshots
/// are left out.
pub fn scan(root: &Path) -> AppResult<Galley> {
    let mut documents = Vec::new();
    for (name, path) in subdirs(root)? {
        let mut snapshots = Vec::new();
        for (snap_name, snap_path) in subdirs(&path)? {
            if !is_snapshot_name(&snap_name) {
                continue;
            }
            let Some((document, document_modified)) = [DOCUMENT_FILE, PDF_FILE]
                .into_iter()
                .find_map(|f| Some((f, modified_ms(&snap_path.join(f))?)))
            else {
                continue;
            };
            snapshots.push(Snapshot {
                name: snap_name,
                path: path_string(&snap_path)?,
                document: document.to_string(),
                document_modified,
                annotations_modified: modified_ms(&snap_path.join(ANNOTATIONS_FILE)),
                questions_modified: modified_ms(&snap_path.join(QUESTIONS_FILE)),
            });
        }
        if snapshots.is_empty() {
            continue;
        }
        snapshots.sort_by_key(|s| s.name.parse::<u64>().unwrap_or(0));
        documents.push(Document {
            name,
            path: path_string(&path)?,
            snapshots,
        });
    }
    documents.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(Galley {
        path: path_string(root)?,
        has_rules: root.join(RULES_FILE).is_file(),
        documents,
    })
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SearchHit {
    pub document: String,
    pub snapshot: String,
    /// `document.md` or `annotations.md`.
    pub file: String,
    /// Line number, starting at 1.
    pub line: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    /// True if the search stopped at the limit of hits.
    pub truncated: bool,
}

/// The longest line text that a search hit contains.
const HIT_TEXT_MAX: usize = 2000;

/// Finds the lines that contain `query` (case-insensitive) in `document.md` and
/// `annotations.md` of all snapshots. The newest document and the newest
/// snapshot come first. The search stops after `limit` hits.
pub fn search(root: &Path, query: &str, limit: usize) -> AppResult<SearchResult> {
    let needle = query.trim().to_lowercase();
    let mut hits = Vec::new();
    if needle.is_empty() {
        return Ok(SearchResult { hits, truncated: false });
    }
    let galley = scan(root)?;
    for document in &galley.documents {
        for snap in document.snapshots.iter().rev() {
            for file in [DOCUMENT_FILE, ANNOTATIONS_FILE] {
                let Ok(text) = std::fs::read_to_string(Path::new(&snap.path).join(file)) else {
                    continue;
                };
                for (i, line) in text.lines().enumerate() {
                    if !line.to_lowercase().contains(&needle) {
                        continue;
                    }
                    if hits.len() == limit {
                        return Ok(SearchResult { hits, truncated: true });
                    }
                    let end = line.char_indices().nth(HIT_TEXT_MAX).map_or(line.len(), |(b, _)| b);
                    hits.push(SearchHit {
                        document: document.name.clone(),
                        snapshot: snap.name.clone(),
                        file: file.to_string(),
                        line: i + 1,
                        text: line[..end].to_string(),
                    });
                }
            }
        }
    }
    Ok(SearchResult { hits, truncated: false })
}

/// Writes `GALLEY.md` into `root` if the file does not exist.
pub fn init_rules(root: &Path) -> AppResult<()> {
    let p = root.join(RULES_FILE);
    if p.exists() {
        return Ok(());
    }
    std::fs::write(p, RULES_TEMPLATE)?;
    Ok(())
}

/// Reads `GALLEY.md` of `root`. Returns an empty string if the file does not
/// exist.
pub fn read_rules(root: &Path) -> AppResult<String> {
    let p = root.join(RULES_FILE);
    if !p.exists() {
        return Ok(String::new());
    }
    crate::fs::read_text(p)
}

/// Writes `GALLEY.md` of `root` atomically.
pub fn write_rules(root: &Path, text: &str) -> AppResult<()> {
    let tmp = root.join(format!(".{RULES_FILE}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, root.join(RULES_FILE))?;
    Ok(())
}

/// Returns the canonical path of `path` if it is inside `root`.
fn inside(root: &Path, path: &Path) -> AppResult<PathBuf> {
    let root = std::fs::canonicalize(root)?;
    let p = std::fs::canonicalize(path)?;
    if !p.starts_with(&root) {
        return Err(AppError::Invalid(format!("{} is outside the galley directory", p.display())));
    }
    Ok(p)
}

/// Returns the canonical path of `document` if it is a document directory of `root`.
fn document_dir(root: &Path, document: &Path) -> AppResult<PathBuf> {
    let p = inside(root, document)?;
    if p.parent() != Some(std::fs::canonicalize(root)?.as_path()) {
        return Err(AppError::Invalid(format!("{} is not a document", p.display())));
    }
    Ok(p)
}

/// Returns the canonical path of `snapshot` if it is a snapshot directory of `root`.
fn snapshot_dir(root: &Path, snapshot: &Path) -> AppResult<PathBuf> {
    let p = inside(root, snapshot)?;
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let is_snapshot = is_snapshot_name(name)
        && p.parent().and_then(|r| r.parent()) == Some(std::fs::canonicalize(root)?.as_path());
    if !is_snapshot {
        return Err(AppError::Invalid(format!("{} is not a snapshot", p.display())));
    }
    Ok(p)
}

/// Returns the canonical path of `path` if it is a directory inside `root`.
pub fn dir_inside(root: &Path, path: &Path) -> AppResult<PathBuf> {
    let p = inside(root, path)?;
    if !p.is_dir() {
        return Err(AppError::Invalid(format!("{} is not a directory", p.display())));
    }
    Ok(p)
}

/// Reads a text file inside `root`.
pub fn read_text(root: &Path, path: &Path) -> AppResult<String> {
    crate::fs::read_text(inside(root, path)?)
}

/// Reads a file inside `root` as bytes.
pub fn read_bytes(root: &Path, path: &Path) -> AppResult<Vec<u8>> {
    Ok(std::fs::read(inside(root, path)?)?)
}

/// Reads `annotations.md` of a snapshot. Returns an empty string if the file
/// does not exist.
pub fn read_annotations(root: &Path, snapshot: &Path) -> AppResult<String> {
    let p = snapshot_dir(root, snapshot)?.join(ANNOTATIONS_FILE);
    if !p.exists() {
        return Ok(String::new());
    }
    crate::fs::read_text(p)
}

/// Writes `annotations.md` of a snapshot atomically. An empty `text` removes
/// the file. Screenshots in the `annotations` directory that `text` does not
/// refer to are deleted, and an empty `annotations` directory too. A failed
/// deletion leaves the files and does not fail the write.
pub fn write_annotations(root: &Path, snapshot: &Path, text: &str) -> AppResult<()> {
    let dir = snapshot_dir(root, snapshot)?;
    let p = dir.join(ANNOTATIONS_FILE);
    if text.trim().is_empty() {
        if p.exists() {
            std::fs::remove_file(p)?;
        }
    } else {
        let tmp = dir.join(format!(".{ANNOTATIONS_FILE}.tmp"));
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &p)?;
    }
    let _ = prune_region_images(&dir, text);
    Ok(())
}

/// Deletes the PNG files in the `annotations` directory of `dir` that `text`
/// does not refer to as `annotations/<name>`.
fn prune_region_images(dir: &Path, text: &str) -> AppResult<()> {
    let regions = dir.join(REGIONS_DIR);
    if !regions.is_dir() {
        return Ok(());
    }
    for entry in std::fs::read_dir(&regions)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".png") && !text.contains(&format!("{REGIONS_DIR}/{name}")) {
            std::fs::remove_file(entry.path())?;
        }
    }
    if std::fs::read_dir(&regions)?.next().is_none() {
        std::fs::remove_dir(&regions)?;
    }
    Ok(())
}

/// Writes the screenshot `png` of a region annotation as
/// `annotations/<name>` into a snapshot. `name` is a plain file name that
/// ends with `.png`. Returns the path relative to the snapshot.
pub fn write_region_image(root: &Path, snapshot: &Path, name: &str, png: &[u8]) -> AppResult<String> {
    let valid = name.ends_with(".png")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !valid {
        return Err(AppError::Invalid(format!("{name} is not a valid image name")));
    }
    let dir = snapshot_dir(root, snapshot)?.join(REGIONS_DIR);
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join(name), png)?;
    Ok(format!("{REGIONS_DIR}/{name}"))
}

/// True for a document name `YYYY-MM-DD_HHMM_<name>`, where the name has
/// lowercase ASCII letters, digits and `-`.
fn is_document_name(name: &str) -> bool {
    let b = name.as_bytes();
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    b.len() > 16
        && digits(0..4)
        && b[4] == b'-'
        && digits(5..7)
        && b[7] == b'-'
        && digits(8..10)
        && b[10] == b'_'
        && digits(11..15)
        && b[15] == b'_'
        && b[16..].iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// Makes a new document `name` (`YYYY-MM-DD_HHMM_<name>`) with the snapshot
/// `01`, whose `document.md` has the heading `title`. The directory gets its
/// name at the end, so that a scan never sees a partial document.
pub fn create_document(root: &Path, name: &str, title: &str) -> AppResult<()> {
    if !is_document_name(name) {
        return Err(AppError::Invalid(format!("{name} is not a document name YYYY-MM-DD_HHMM_<name>")));
    }
    let root = std::fs::canonicalize(root)?;
    let target = root.join(name);
    if target.exists() {
        return Err(AppError::Invalid(format!("{name} exists already")));
    }
    let tmp = root.join(format!(".{name}.tmp"));
    if tmp.exists() {
        std::fs::remove_dir_all(&tmp)?;
    }
    let snap = tmp.join("01");
    std::fs::create_dir_all(&snap)?;
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    std::fs::write(snap.join(DOCUMENT_FILE), format!("# {title}\n\n"))?;
    std::fs::rename(&tmp, &target)?;
    Ok(())
}

/// Writes `document.md` of a snapshot atomically. The snapshot must have a
/// Markdown document: a PDF document is never replaced.
pub fn write_document(root: &Path, snapshot: &Path, text: &str) -> AppResult<()> {
    let dir = snapshot_dir(root, snapshot)?;
    let p = dir.join(DOCUMENT_FILE);
    if !p.is_file() {
        return Err(AppError::Invalid(format!("{} has no {DOCUMENT_FILE}", dir.display())));
    }
    let tmp = dir.join(format!(".{DOCUMENT_FILE}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, &p)?;
    Ok(())
}

/// Copies the directory `from` into `to`, without the annotations and the
/// questions of a snapshot (`annotations.md`, `annotations/` and
/// `questions.md`) when `top` is true. The document files are copied last.
fn copy_snapshot_files(from: &Path, to: &Path, top: bool) -> AppResult<()> {
    std::fs::create_dir_all(to)?;
    let mut entries = std::fs::read_dir(from)?.collect::<Result<Vec<_>, _>>()?;
    let is_document = |e: &std::fs::DirEntry| top && [DOCUMENT_FILE, PDF_FILE].iter().any(|f| e.file_name() == *f);
    entries.sort_by_key(|e| is_document(e));
    for entry in entries {
        let name = entry.file_name();
        if top && (name == ANNOTATIONS_FILE || name == REGIONS_DIR || name == QUESTIONS_FILE) {
            continue;
        }
        let src = entry.path();
        // Follow symbolic links: the copy holds the content of their targets.
        let meta = std::fs::metadata(&src)?;
        if meta.is_dir() {
            copy_snapshot_files(&src, &to.join(&name), false)?;
        } else if meta.is_file() {
            std::fs::copy(&src, to.join(&name))?;
        }
    }
    Ok(())
}

/// Makes a new snapshot of a document from its snapshot `from`: a copy of
/// all files of `from` without its annotations and questions, in the
/// directory with the next free number. The number has the width of the
/// widest snapshot name, at least two digits. The copy goes into a hidden directory first, which
/// gets its name at the end, so that a scan never sees a partial snapshot.
/// Returns the name of the new snapshot.
pub fn new_snapshot(root: &Path, from: &Path) -> AppResult<String> {
    let src = snapshot_dir(root, from)?;
    let doc = src.parent().ok_or_else(|| AppError::Invalid("snapshot without document".into()))?;
    let names: Vec<String> = subdirs(doc)?
        .into_iter()
        .map(|(n, _)| n)
        .filter(|n| is_snapshot_name(n))
        .collect();
    let next = names.iter().filter_map(|n| n.parse::<u64>().ok()).max().unwrap_or(0) + 1;
    let width = names.iter().map(|n| n.len()).max().unwrap_or(2).max(2);
    let name = format!("{next:0width$}");
    let target = doc.join(&name);
    let tmp = doc.join(format!(".{name}.tmp"));
    if tmp.exists() {
        std::fs::remove_dir_all(&tmp)?;
    }
    if let Err(e) = copy_snapshot_files(&src, &tmp, true) {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(e);
    }
    // A rename replaces an empty directory, so check for the target first.
    if target.exists() {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(AppError::Invalid(format!("{} exists already", target.display())));
    }
    std::fs::rename(&tmp, &target)?;
    Ok(name)
}

/// A free file name in `dir` from `name`: the characters other than ASCII
/// letters, digits, `-`, `_` and `.` become `-`, the extension is lowercase
/// and must be an image extension, and a name that exists gets `-2`, `-3`
/// and so on before the extension.
fn free_image_name(dir: &Path, name: &str) -> AppResult<String> {
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, ""));
    let ext = ext.to_ascii_lowercase();
    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(AppError::Invalid(format!("{name} is not a PNG, JPEG, GIF, SVG or WebP image")));
    }
    let stem: String = stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    let stem = stem.trim_matches('-');
    let stem = if stem.is_empty() { "image" } else { stem };
    let mut candidate = format!("{stem}.{ext}");
    let mut n = 2;
    while dir.join(&candidate).exists() {
        candidate = format!("{stem}-{n}.{ext}");
        n += 1;
    }
    Ok(candidate)
}

/// Writes the image `bytes` into the `images` directory of a Markdown
/// snapshot under a free name from `name` (see `free_image_name`). Returns
/// the path relative to the snapshot, for example `images/plot.png`.
pub fn write_image(root: &Path, snapshot: &Path, name: &str, bytes: &[u8]) -> AppResult<String> {
    let snap = snapshot_dir(root, snapshot)?;
    if !snap.join(DOCUMENT_FILE).is_file() {
        return Err(AppError::Invalid(format!("{} has no {DOCUMENT_FILE}", snap.display())));
    }
    let dir = snap.join(IMAGES_DIR);
    std::fs::create_dir_all(&dir)?;
    let file = free_image_name(&dir, name)?;
    std::fs::write(dir.join(&file), bytes)?;
    Ok(format!("{IMAGES_DIR}/{file}"))
}

/// Copies the image file `source` (any path) into the `images` directory of
/// a Markdown snapshot. Returns the path relative to the snapshot.
pub fn import_image(root: &Path, snapshot: &Path, source: &Path) -> AppResult<String> {
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| AppError::Invalid(format!("{} has no file name", source.display())))?;
    let bytes = std::fs::read(source)?;
    write_image(root, snapshot, name, &bytes)
}

/// Deletes a document directory with all its snapshots.
pub fn delete_document(root: &Path, document: &Path) -> AppResult<()> {
    std::fs::remove_dir_all(document_dir(root, document)?)?;
    Ok(())
}

/// Deletes the snapshots `names` of a document. All names are checked before
/// the first deletion, so that an invalid name deletes nothing. Other
/// snapshot directories (also one that the agent writes at the moment) stay.
pub fn delete_snapshots(root: &Path, document: &Path, names: &[String]) -> AppResult<()> {
    let dir = document_dir(root, document)?;
    let paths = names
        .iter()
        .map(|name| {
            let p = dir.join(name);
            if !is_snapshot_name(name) || !p.is_dir() {
                return Err(AppError::Invalid(format!("{name} is not a snapshot of {}", dir.display())));
            }
            Ok(p)
        })
        .collect::<AppResult<Vec<_>>>()?;
    for p in paths {
        std::fs::remove_dir_all(p)?;
    }
    Ok(())
}

/// Returns a content hash for each file inside `root`, or `None` for files
/// that cannot be read. The hash identifies changed images between snapshots.
pub fn hash_files(root: &Path, paths: &[String]) -> Vec<Option<String>> {
    paths
        .iter()
        .map(|p| {
            let p = inside(root, Path::new(p)).ok()?;
            let bytes = std::fs::read(p).ok()?;
            let mut h = std::collections::hash_map::DefaultHasher::new();
            bytes.hash(&mut h);
            Some(format!("{:016x}", h.finish()))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn snapshot(root: &Path, document: &str, snap: &str) -> PathBuf {
        let p = root.join(document).join(snap);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(DOCUMENT_FILE), "# r\n").unwrap();
        p
    }

    #[test]
    fn scan_orders_documents_and_snapshots() {
        let dir = tempdir().unwrap();
        snapshot(dir.path(), "2026-01-01_0900_a", "01");
        snapshot(dir.path(), "2026-01-02_0900_b", "02");
        snapshot(dir.path(), "2026-01-02_0900_b", "10");
        snapshot(dir.path(), "2026-01-02_0900_b", "01");
        let g = scan(dir.path()).unwrap();
        let names: Vec<_> = g.documents.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["2026-01-02_0900_b", "2026-01-01_0900_a"]);
        let snaps: Vec<_> = g.documents[0].snapshots.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(snaps, ["01", "02", "10"]);
        assert!(!g.has_rules);
    }

    #[test]
    fn create_document_makes_the_first_snapshot() {
        let dir = tempdir().unwrap();
        create_document(dir.path(), "2026-12-01_1045_cache-design", "Cache\n design").unwrap();
        let doc = dir.path().join("2026-12-01_1045_cache-design/01").join(DOCUMENT_FILE);
        assert_eq!(fs::read_to_string(doc).unwrap(), "# Cache design\n\n");
        assert!(create_document(dir.path(), "2026-12-01_1045_cache-design", "x").is_err());
        assert!(create_document(dir.path(), "2026-12-01_1045_Cache", "x").is_err());
        assert!(create_document(dir.path(), "../2026-12-01_1045_x", "x").is_err());
        assert!(create_document(dir.path(), "2026-12-01_1045_", "x").is_err());
        assert_eq!(scan(dir.path()).unwrap().documents.len(), 1);
    }

    #[test]
    fn write_document_replaces_only_markdown() {
        let dir = tempdir().unwrap();
        let p = snapshot(dir.path(), "r", "01");
        write_document(dir.path(), &p, "# new\n").unwrap();
        assert_eq!(fs::read_to_string(p.join(DOCUMENT_FILE)).unwrap(), "# new\n");
        let q = dir.path().join("r/02");
        fs::create_dir_all(&q).unwrap();
        fs::write(q.join(PDF_FILE), "%PDF").unwrap();
        assert!(write_document(dir.path(), &q, "x").is_err());
        assert!(!q.join(DOCUMENT_FILE).exists());
        assert!(write_document(dir.path(), &dir.path().join("r"), "x").is_err());
    }

    #[test]
    fn write_image_uses_free_safe_names() {
        let dir = tempdir().unwrap();
        let p = snapshot(dir.path(), "r", "01");
        assert_eq!(write_image(dir.path(), &p, "My Plot.PNG", b"a").unwrap(), "images/My-Plot.png");
        assert_eq!(write_image(dir.path(), &p, "My Plot.png", b"b").unwrap(), "images/My-Plot-2.png");
        assert_eq!(write_image(dir.path(), &p, "../x.svg", b"c").unwrap(), "images/x.svg");
        assert_eq!(fs::read(p.join("images/My-Plot-2.png")).unwrap(), b"b");
        assert!(write_image(dir.path(), &p, "run.sh", b"d").is_err());
        let q = dir.path().join("r/02");
        fs::create_dir_all(&q).unwrap();
        fs::write(q.join(PDF_FILE), "%PDF").unwrap();
        assert!(write_image(dir.path(), &q, "a.png", b"e").is_err());
    }

    #[test]
    fn import_image_copies_a_file() {
        let dir = tempdir().unwrap();
        let p = snapshot(dir.path(), "r", "01");
        let other = tempdir().unwrap();
        let src = other.path().join("fig.jpg");
        fs::write(&src, "jpg").unwrap();
        assert_eq!(import_image(dir.path(), &p, &src).unwrap(), "images/fig.jpg");
        assert_eq!(fs::read_to_string(p.join("images/fig.jpg")).unwrap(), "jpg");
    }

    #[test]
    fn new_snapshot_copies_without_annotations() {
        let dir = tempdir().unwrap();
        let p = snapshot(dir.path(), "r", "01");
        snapshot(dir.path(), "r", "02");
        fs::create_dir_all(p.join("images/sub")).unwrap();
        fs::write(p.join("images/sub/a.png"), "png").unwrap();
        fs::write(p.join(ANNOTATIONS_FILE), "# Annotations\n").unwrap();
        fs::write(p.join(QUESTIONS_FILE), "# Questions\n").unwrap();
        fs::create_dir_all(p.join(REGIONS_DIR)).unwrap();
        fs::write(p.join(REGIONS_DIR).join("region-1.png"), "png").unwrap();
        assert_eq!(new_snapshot(dir.path(), &p).unwrap(), "03");
        let n = dir.path().join("r/03");
        assert_eq!(fs::read_to_string(n.join(DOCUMENT_FILE)).unwrap(), "# r\n");
        assert_eq!(fs::read_to_string(n.join("images/sub/a.png")).unwrap(), "png");
        assert!(!n.join(ANNOTATIONS_FILE).exists());
        assert!(!n.join(REGIONS_DIR).exists());
        assert!(!n.join(QUESTIONS_FILE).exists());
        assert!(!dir.path().join("r/.03.tmp").exists());
        assert_eq!(new_snapshot(dir.path(), &n).unwrap(), "04");
    }

    #[test]
    fn new_snapshot_keeps_the_width_of_names() {
        let dir = tempdir().unwrap();
        let p = snapshot(dir.path(), "r", "1");
        assert_eq!(new_snapshot(dir.path(), &p).unwrap(), "02");
        snapshot(dir.path(), "r", "099");
        assert_eq!(new_snapshot(dir.path(), &p).unwrap(), "100");
        assert!(new_snapshot(dir.path(), &dir.path().join("r")).is_err());
    }

    #[test]
    fn scan_finds_pdf_documents() {
        let dir = tempdir().unwrap();
        let p = dir.path().join("r/01");
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(PDF_FILE), "%PDF").unwrap();
        snapshot(dir.path(), "r", "02");
        fs::write(dir.path().join("r/02").join(PDF_FILE), "%PDF").unwrap();
        let g = scan(dir.path()).unwrap();
        let docs: Vec<_> = g.documents[0].snapshots.iter().map(|s| s.document.as_str()).collect();
        assert_eq!(docs, [PDF_FILE, DOCUMENT_FILE]);
    }

    #[test]
    fn scan_skips_incomplete_and_hidden_entries() {
        let dir = tempdir().unwrap();
        fs::create_dir_all(dir.path().join("r/01")).unwrap();
        fs::create_dir_all(dir.path().join("r/images")).unwrap();
        snapshot(dir.path(), ".hidden", "01");
        let g = scan(dir.path()).unwrap();
        assert!(g.documents.is_empty());
    }

    #[test]
    fn annotations_round_trip_and_removal() {
        let dir = tempdir().unwrap();
        let s = snapshot(dir.path(), "r", "01");
        assert_eq!(read_annotations(dir.path(), &s).unwrap(), "");
        write_annotations(dir.path(), &s, "# Annotations\n").unwrap();
        assert_eq!(read_annotations(dir.path(), &s).unwrap(), "# Annotations\n");
        let g = scan(dir.path()).unwrap();
        assert!(g.documents[0].snapshots[0].annotations_modified.is_some());
        write_annotations(dir.path(), &s, "  \n").unwrap();
        assert!(!s.join(ANNOTATIONS_FILE).exists());
    }

    #[test]
    fn region_images_are_written_and_pruned() {
        let dir = tempdir().unwrap();
        let s = snapshot(dir.path(), "r", "01");
        let a = write_region_image(dir.path(), &s, "region-1.png", b"png").unwrap();
        let b = write_region_image(dir.path(), &s, "region-2.png", b"png").unwrap();
        assert_eq!(a, "annotations/region-1.png");
        for bad in ["../x.png", "a/b.png", ".png", "x.txt", ""] {
            assert!(write_region_image(dir.path(), &s, bad, b"png").is_err(), "{bad}");
        }
        write_annotations(dir.path(), &s, &format!("## 1\n\nRegion: {b}\n")).unwrap();
        assert!(!s.join(&a).exists());
        assert!(s.join(&b).exists());
        write_annotations(dir.path(), &s, "").unwrap();
        assert!(!s.join(REGIONS_DIR).exists());
    }

    #[test]
    fn annotations_only_in_snapshots() {
        let dir = tempdir().unwrap();
        snapshot(dir.path(), "r", "01");
        assert!(write_annotations(dir.path(), &dir.path().join("r"), "x").is_err());
        let other = tempdir().unwrap();
        let s = snapshot(other.path(), "r", "01");
        assert!(write_annotations(dir.path(), &s, "x").is_err());
    }

    #[test]
    fn delete_snapshots_deletes_only_the_names() {
        let dir = tempdir().unwrap();
        snapshot(dir.path(), "r", "01");
        snapshot(dir.path(), "r", "02");
        snapshot(dir.path(), "r", "03");
        fs::create_dir_all(dir.path().join("r/04")).unwrap();
        let names = ["01".to_string(), "03".to_string()];
        delete_snapshots(dir.path(), &dir.path().join("r"), &names).unwrap();
        assert!(!dir.path().join("r/01").exists());
        assert!(dir.path().join("r/02/document.md").exists());
        assert!(!dir.path().join("r/03").exists());
        assert!(dir.path().join("r/04").exists());
    }

    #[test]
    fn delete_snapshots_refuses_invalid_names() {
        let dir = tempdir().unwrap();
        snapshot(dir.path(), "r", "01");
        fs::create_dir_all(dir.path().join("r/images")).unwrap();
        let r = dir.path().join("r");
        for bad in ["", "..", "images", "09", "../r"] {
            let names = ["01".to_string(), bad.to_string()];
            assert!(delete_snapshots(dir.path(), &r, &names).is_err(), "{bad}");
        }
        assert!(dir.path().join("r/01").exists());
        assert!(dir.path().join("r/images").exists());
    }

    #[test]
    fn delete_document_deletes_only_documents() {
        let dir = tempdir().unwrap();
        let s = snapshot(dir.path(), "r", "01");
        assert!(delete_document(dir.path(), &s).is_err());
        assert!(delete_document(dir.path(), dir.path()).is_err());
        let other = tempdir().unwrap();
        snapshot(other.path(), "x", "01");
        assert!(delete_document(dir.path(), &other.path().join("x")).is_err());
        assert!(other.path().join("x/01").exists());
        delete_document(dir.path(), &dir.path().join("r")).unwrap();
        assert!(!dir.path().join("r").exists());
        assert!(dir.path().exists());
    }

    #[test]
    fn search_finds_lines_newest_first() {
        let dir = tempdir().unwrap();
        let s1 = snapshot(dir.path(), "r", "01");
        let s2 = snapshot(dir.path(), "r", "02");
        fs::write(s1.join(DOCUMENT_FILE), "# T\nThe Cache is hot.\n").unwrap();
        fs::write(s2.join(DOCUMENT_FILE), "# T\nno match\nthe cache is cold\n").unwrap();
        fs::write(s2.join(ANNOTATIONS_FILE), "## 1\n\nWhy a cache?\n").unwrap();
        let r = search(dir.path(), " CACHE ", 10).unwrap();
        let found: Vec<_> = r.hits.iter().map(|h| (h.snapshot.as_str(), h.file.as_str(), h.line)).collect();
        assert_eq!(
            found,
            [("02", DOCUMENT_FILE, 3), ("02", ANNOTATIONS_FILE, 3), ("01", DOCUMENT_FILE, 2)]
        );
        assert!(!r.truncated);
        assert_eq!(r.hits[2].text, "The Cache is hot.");
        let r = search(dir.path(), "cache", 2).unwrap();
        assert_eq!(r.hits.len(), 2);
        assert!(r.truncated);
        assert!(search(dir.path(), "  ", 10).unwrap().hits.is_empty());
    }

    #[test]
    fn write_and_read_rules() {
        let dir = tempdir().unwrap();
        assert_eq!(read_rules(dir.path()).unwrap(), "");
        write_rules(dir.path(), "# Rules\n").unwrap();
        assert_eq!(read_rules(dir.path()).unwrap(), "# Rules\n");
        assert!(!dir.path().join(".GALLEY.md.tmp").exists());
    }

    #[test]
    fn init_rules_does_not_overwrite() {
        let dir = tempdir().unwrap();
        init_rules(dir.path()).unwrap();
        assert!(scan(dir.path()).unwrap().has_rules);
        fs::write(dir.path().join(RULES_FILE), "custom").unwrap();
        init_rules(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join(RULES_FILE)).unwrap(), "custom");
    }

    #[test]
    fn hash_files_detects_changes() {
        let dir = tempdir().unwrap();
        let a = dir.path().join("a.png");
        let b = dir.path().join("b.png");
        fs::write(&a, "1").unwrap();
        fs::write(&b, "2").unwrap();
        let paths = [a, b, dir.path().join("missing.png")]
            .map(|p| p.to_str().unwrap().to_string());
        let h = hash_files(dir.path(), &paths);
        assert!(h[0].is_some() && h[1].is_some());
        assert_ne!(h[0], h[1]);
        assert_eq!(h[2], None);
    }
}
