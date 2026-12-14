# Galley

Galley is a desktop app to review Markdown and PDF documents from AI agents. You read a document, annotate it, and give the annotations back to the agent. The agent writes a new snapshot of the document, and Galley shows you what changed.

Website: <https://pglira.github.io/galley/>

Galley is a fork of [Marky](https://github.com/GRVYDEV/marky) (Tauri v2, Rust, React).

## Workflow

1. Give the agent a task and point it to a galley directory. Galley writes the rules for the agent into `GALLEY.md` in that directory.
2. The agent writes a document: `YYYY-MM-DD_HHMM_<name>/01/document.md`, with figures in `images/`, or a PDF document `YYYY-MM-DD_HHMM_<name>/01/document.pdf`.
3. Open the galley directory in Galley. The left side shows all documents and their snapshots.
4. Select text in the document and click **Annotate**. Galley saves the annotations in `annotations.md` next to the document.
5. Click **Copy prompt** (`Ctrl Shift C`) and paste the prompt into the terminal of the agent. The prompt uses only relative paths, so it works when the agent runs in a container or on a remote host. If Claude Code runs on the same computer, click **Send prompt** (`Ctrl Shift Enter`) instead: Galley sends the prompt to Claude Code and shows its output.
6. The agent writes the next snapshot. Enable **Diff against** (`Ctrl D`) to see only the changes since a reference snapshot. A gutter beside the scrollbar marks where the changes are in the full document: green for inserted text, red for removed text. Click the gutter to go there.
7. When the document is complete, delete the old snapshots: open the menu (`…`) of the snapshot to keep and click **Delete all other snapshots**. The menu can also delete one snapshot, copy the absolute path of the snapshot directory, and open the directory in the file manager. The trash icon of a document deletes the full document directory.

## Galley directory

```
galley/
  GALLEY.md                        rules for the agent
  2026-10-09_1430_cache-design/    one document
    01/                            one snapshot
      document.md                  written by the agent (or document.pdf), or by you in write mode
      images/                      written by the agent
      questions.md                 written by the agent: questions to you (optional)
      annotations.md               written by Galley
      annotations/                 written by Galley: screenshots of regions
    02/
```

Galley polls the directory every 2 seconds. Thus it also works on network mounts (for example `sshfs`) and on DevContainer volumes.

## Install

Download a package for x86_64 Linux from the [latest release](https://github.com/pglira/galley/releases/latest):

```bash
sudo apt install ./galley_amd64.deb                    # Debian, Ubuntu
sudo dnf install ./galley.x86_64.rpm                   # Fedora, openSUSE (zypper)
chmod +x Galley_amd64.AppImage && ./Galley_amd64.AppImage  # other distributions
```

The `.deb` and the `.rpm` install the dependency WebKitGTK 4.1. The AppImage contains it.

### Build from source

Requirements: Rust, Node.js, pnpm, and the [Tauri system dependencies](https://tauri.app/start/prerequisites/) (on Debian/Ubuntu: `libwebkit2gtk-4.1-dev`).

```bash
scripts/install.sh               # build, install into ~/.local, add Galley to the app menu
scripts/install.sh --no-desktop  # do not add the desktop entry and the icon
scripts/install.sh --uninstall
```

The script installs the launcher `~/.local/bin/galley`. Set `PREFIX` to install to another location.

```bash
galley                           # start screen: open or create a galley directory
galley path/to/galley-directory
```

On macOS, install the Xcode Command Line Tools (`xcode-select --install`), Rust, Node.js and pnpm, then build the app bundle and copy it to `/Applications`:

```bash
pnpm install
pnpm tauri build --bundles app
cp -R src-tauri/target/release/bundle/macos/Galley.app /Applications/
```

## Usage

- Open many galley directories in one window, each in a tab. The folder icon above the document list (`Ctrl O`) opens a galley directory in a new tab. `Ctrl T` or the plus icon in the tab bar shows the start screen in a new tab. `Ctrl W` or a middle click closes a tab. `Ctrl Tab`, `Ctrl Shift Tab`, `Ctrl Page Down` and `Ctrl Page Up` change the tab. A tab shows the name of the directory; when two tabs have the same name, they also show their parent directories. Double-click a tab to give it a name, and remove the name to show the directory name again.
- Click an image to open it in an overlay. Zoom with the mouse wheel or `+` and `-`, pan with drag. `0` fits the image, `1` shows it at 100 %, `Esc` closes. `c` comments on the full image. `Ctrl` and a drag, or a drag in the area mode (`a`), draw a rectangle to comment on an area of the image.
- Move in the document with the keys: `j` and `k` or the arrow keys (two lines), `d` and `u` (half a page), `Space`, `Shift Space`, `b`, `Page Down` and `Page Up` (a page), `g` or `Home` (top), `G` or `End` (bottom), `]` and `[` (next and previous heading).
- Hide or show the document list and the annotations panel with the panel icons at the left and right ends of the toolbar, or with `Ctrl 1` (document list) and `Ctrl 2` (annotations panel), for example to give the side-by-side diff more space. Galley shows the annotations panel when you start a comment and the document list when you search all documents.
- Change the text size of the document with `Ctrl +`, `Ctrl -` and `Ctrl 0` (reset), or with `Ctrl` and the mouse wheel (or a pinch on a trackpad; turn it off with **Zoom with Ctrl + wheel and pinch** in the settings menu). The images scale with the text.
- Set the text size and the page width of all documents in the settings menu. The paper color (the page of the document), the font of the document and "Copy as Markdown" apply only to Markdown documents. Galley is always dark.
- Galley renders LaTeX math with KaTeX: `$...$` or `\(...\)` in a line of text, and `$$...$$`, `\[...\]` or a `math` code block for display math. A quote that contains a formula has its TeX source. A changed paragraph with a formula shows as the old and the new paragraph in the diff, without a word diff.
- Galley also renders GitHub alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), definition lists (`Term` and `: Definition` on the next line), highlighted text (`==text==`) and mermaid diagrams. The `GALLEY.md` template tells the agent which Markdown features it can use.
- Search all documents and annotations with the field above the document list (`Ctrl Shift F`). Click a hit to open its snapshot at the match. `Ctrl F` finds text in the open document.
- Edit `GALLEY.md` with the scroll icon above the document list. **Revert to default** replaces the text with the default `GALLEY.md` of the installed Galley version. Save with `Ctrl Enter`.
- Hold `Ctrl` (`Cmd` on macOS) and drag over the document to comment on a region, for example a figure, a table or a diagram. Galley saves a screenshot of the region in `annotations/` of the snapshot.
- Annotate the selected text with the "Annotate" button or `Ctrl M`. Hold `Alt` while you select text to open the comment at once. Add a general comment with the plus icon in the annotations panel or `Ctrl Shift M`. Save a comment with `Ctrl Enter`, cancel with `Esc`.
- Answer the questions of the agent at the top of the annotations panel. The agent writes them to `questions.md` of the snapshot, for Markdown and PDF documents. Select an option, or several options, and type an answer or a comment into the text field (it saves when it loses the focus, or with `Ctrl Enter`). The eye icon ignores a question: the agent then decides itself and does not ask again. The arrow icon undoes it. The answers go to `annotations.md` and count for **Copy prompt** and **Send prompt**.
- Reload the selected snapshot with the reload icon in the toolbar (`F5`). Galley reads the document, its annotations and its images again. Galley also polls the directory every 2 s, but a reload also loads images that changed under the same name.
- Export the document as a PDF with the export icon in the toolbar (`Ctrl P`). The PDF shows the document as it shows on screen, with the diff if it is on, on white paper. A dialog first asks for the paper size, the orientation, the margins and the scale of the content; Galley remembers the choice. On Linux and macOS, Galley saves the PDF directly. The paper size "System" comes on Linux from `$PAPERSIZE` or `/etc/papersize`, else from the locale, and on macOS from the default printer, else from the region. On other systems, the print dialog opens.
- Edit a Markdown document in write mode: click **Write** in the toolbar (`Ctrl E`). The Markdown source of the snapshot shows next to the document, and the document updates as you type. Annotations work as in read mode. Save `document.md` with **Save** or `Ctrl S`. Galley asks about unsaved changes before you leave write mode, select another snapshot or close the tab. With **Follow cursor** in the header of the editor (on by default), the document scrolls to the block of the cursor when that block leaves the middle of the view, and a bar in the left margin of the page marks the block. The diff turns it off. The strip above the editor formats the selected text (bold `Ctrl B`, italic `Ctrl I`, link `Ctrl K`, headings, lists, quotes) and inserts blocks (code, math, table, horizontal rule, image). Its menu of special blocks inserts alerts (note, tip, important, warning, caution), a mermaid diagram, a definition list and a footnote. `Ctrl V` pastes an image from the clipboard, or image files that a file manager copied: Galley writes them into `images/` of the snapshot and inserts them with the caption selected. The image button copies an image file into `images/`. Write mode changes the shown snapshot in place: to keep the old text, click **New snapshot** first. **New snapshot** (also in the menu (`…`) of each snapshot) copies the snapshot without its annotations to the next snapshot number. An annotation whose quoted text or image is no longer in the document shows "not in the document" in the annotations panel. **Attach to selection** replaces its quote with the next text that you select (`Esc` cancels). **Make general** removes the quote and keeps the comment for the full document. Set the monospace font of the editors (write mode and `GALLEY.md`) and the font size of write mode in the settings menu (group "Editor"). PDF documents have no write mode.
- A snapshot with `document.pdf` instead of `document.md` shows the pages of the PDF. Select text on a page and annotate it; the annotation gets the number of the page. `Ctrl F`, the zoom and the page width also apply to PDF documents; `]` and `[` move to the next and previous page. The diff of a PDF document compares the words against another PDF snapshot: inserted words are green, and a red marker shows where text was removed (hover over it to see the text). Running headers and footers are compared page by page. The diff does not show changes in figures. **Side by side** shows the pages of the reference snapshot on the left, with the removed words marked red. The PDF export is only for Markdown documents, and the search of all documents does not search PDF documents.
- Send the annotations to Claude Code with **Send prompt** (`Ctrl Shift Enter`). Galley starts the `claude` command in the galley directory, with `--dangerously-skip-permissions`, so the agent can write and run anything without a question. The annotations are the only channel to the agent: the right sidebar shows the output of the agent below the annotations, read only. The agent icon in the toolbar (`Ctrl J`) shows or hides it; drag its top edge to change its height. Each document has its own session of Claude Code; Galley remembers it and shows its output again after a restart. A new snapshot of the shown document shows at once. The **New document** icon above the document list opens a dialog with two choices. **Write it myself** asks for a title: Galley makes `YYYY-MM-DD_HHMM_<title>/01/document.md` with the title as its heading and opens it in write mode. **Agent writes it** asks for the initial prompt and the model; **Start** (`Ctrl Enter`) starts the agent. The document list shows "New document" while the agent writes it; when the agent makes the document directory, the session belongs to that document and the document shows. The panel has the model, **Stop**, a new session (the arrow icon) and the size of the context in tokens at the end of each turn. A spinner in the document list and in the tab bar shows sessions that work. Galley finds `claude` on the `PATH` and in `~/.local/bin`; set `claude_path` in `settings.json` in the data directory of Galley (for example `~/.local/share/galley/` on Linux) to use another binary. Without `claude`, the panel shows a note and **Send prompt** does not show.
- Links to web pages open in the browser. Remote images do not load: a document can only show images from the galley directory.

## Develop

```bash
pnpm install
pnpm tauri dev
```

## Release

A tag `v<version>` that matches the version in `src-tauri/tauri.conf.json` starts `.github/workflows/release.yml`. It builds the `.deb`, the `.rpm` and the AppImage on Ubuntu 22.04 and publishes them as a GitHub Release.

## Website

The website <https://pglira.github.io/galley/> is in `docs/` (static HTML and CSS). GitHub Pages publishes it from `main`. `scripts/screenshots/capture.sh` takes its screenshots from the installed Galley in a virtual X display and writes them to `docs/images/`.

## Tests

```bash
pnpm test && pnpm typecheck      # frontend
cd src-tauri && cargo test        # backend
```

## License

Apache-2.0, see [LICENSE](LICENSE).
