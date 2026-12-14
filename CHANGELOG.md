# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Zoom with Ctrl + wheel and pinch** in the settings menu: turn it off to stop `Ctrl` + mouse wheel and the pinch of a trackpad from changing the text size. Galley remembers the choice.

## [0.3.0] - 2026-12-12

### Added
- Write mode for Markdown documents (`Ctrl E`): the Markdown source of the snapshot shows in an editor next to the document, and the document updates as you type. Annotations work in both modes. `Ctrl S` saves `document.md`. Galley asks about unsaved changes before it leaves them. The settings menu sets the monospace font of the editors (also of `GALLEY.md`) and the font size of write mode. A strip of buttons above the editor formats text and inserts blocks; a menu inserts special blocks (alerts, mermaid diagram, definition list, footnote). `Ctrl V` pastes an image or copied image files into `images/` of the snapshot, and the image button copies an image file there.
- Annotations whose quote or image is not in the document show a note in the annotations panel, with **Attach to selection** (a new quote from the next text selection) and **Make general** (the comment applies to the full document). The `GALLEY.md` template tells the agent to treat such an annotation as a general comment.
- **Follow cursor** in write mode: the document scrolls to the block of the line of the cursor, and a bar in the margin marks the block. A button in the header of the editor turns it on or off; Galley remembers the choice.
- **New document** has two choices: **Write it myself** (a title; Galley makes snapshot `01` and opens it in write mode) and **Agent writes it** (the initial prompt for Claude Code). The icon shows also without `claude`.
- The menu (`…`) of a snapshot copies the absolute path of the snapshot directory and opens the directory in the file manager.
- **New snapshot**: copies a snapshot without its annotations to the next snapshot number, from write mode or from the menu of a snapshot.
- Positions of questions: a question in `questions.md` can start with a quote of the document (`> text`, with optional `Page:` and `Context:` lines). Galley marks the quote in the Markdown or PDF document with a dashed underline and a badge (`Q1`). A click on the mark highlights the question in the annotations panel; the locate button of the question scrolls the document to the mark. A question whose quote is not in the document shows a note. The `GALLEY.md` template tells the agent which text to quote: the statement, the heading of a section, the last words before a place, or no quote for a question about the full document.
- Annotations on an area of an image: in the image overlay, draw a rectangle with `Ctrl` and a drag, or with a drag in the area mode (`a`). `annotations.md` gives the area in pixels of the image (`Area: x, y, width, height`). The overlay and the annotation list show the areas on the image.

### Changed
- Questions of the agent show in the annotations panel, not in the document, for Markdown and PDF documents. The agent writes them to `questions.md` of the snapshot; options start with `( )` (select one) or `[ ]` (select any). Answer a question with its options and its text field, or ignore it with the eye icon. The answers go to `annotations.md` as `Question:` entries with `Selected:` lines or an `Ignored` line. The checkboxes and the `answer` blocks in documents are no longer answer fields. **New snapshot** does not copy `questions.md`.
- The editor of a new annotation shows at the top of the annotations panel, above the list, and not at the end of a long list.

### Fixed
- Linux: Galley sets `WEBKIT_DISABLE_DMABUF_RENDERER=1`, unless the environment sets it. The DMA-BUF renderer of WebKitGTK can freeze the window with the NVIDIA driver.
- Linux: **Copy Image** in the context menu of an image puts the image on the clipboard.
- Side-by-side view of a PDF diff: both pages always fit the width of the view, also with a zoom above 100 %. Pages narrower than the widest page touch the gap between the two columns.

## [0.2.0] - 2026-11-19

### Added
- Linux packages: `.deb`, `.rpm` and AppImage. A version tag starts `.github/workflows/release.yml`, which builds them and publishes a GitHub Release. The website links to the newest packages.
- Website in `docs/` with screenshots of the app, in the design language of the app. `scripts/screenshots/capture.sh` makes the screenshots again.
- Diff gutter: a strip beside the scrollbar shows where the diff has changes (green for inserted, red for removed text). A click on the strip scrolls there.
- `Ctrl D` turns the diff on or off.
- **Send prompt** (`Ctrl Shift Enter`): sends the prompt for the annotations to a local Claude Code, one session per document, through the `claude-codes` crate. The right sidebar shows the output of the agent below the annotations, read only (`Ctrl J`). **New document** above the document list starts the agent with an initial prompt and a model; the session gets the new document of the agent. Each turn shows the size of the context in tokens.
- Galley directories: a tree of documents and their snapshots, newest document first.
- Annotations on selected text and general comments, saved in `annotations.md` of each snapshot.
- Diff of a snapshot against a reference snapshot, with word-level changes, added and removed blocks, and changed images.
- **Copy prompt** (`Ctrl Shift C`): a prompt for the agent with relative paths only.
- Deletion of a document, of one snapshot, and of all other snapshots of a document.
- `GALLEY.md`: the rules for the agent, created from the app.
- Local images in documents, through the `galley` URI scheme. It serves only files of the open galley directory. Remote images do not load.
- Image overlay with zoom and pan.
- Reload of the selected snapshot with its annotations and images: a toolbar button and `F5`.
- Start screen to open or create a galley directory, with recent directories.
- Dark app with a selectable paper color for the document.
- `scripts/install.sh`: installs the launcher, a desktop entry and an icon.
- Page width setting.
- LaTeX math with KaTeX: `$...$`, `\(...\)`, `$$...$$`, `\[...\]` and `math` code blocks. Quotes of annotations contain the TeX source of a formula.
- GitHub alerts (`> [!NOTE]` and the other kinds), definition lists and highlighted text (`==text==`). `GALLEY.md` lists the Markdown features for the agent.
- Search in all documents and annotations, with jump to the match.
- PDF export of the document as it shows, with the diff if it is on.
- Editor for `GALLEY.md`, with a revert to the default of the installed Galley version.
- `GALLEY.md` tells the agent to write absolute documents: each snapshot describes the subject as it is, not the changes since the previous snapshot.
- Text size applies to the document only, with browser shortcuts: `Ctrl +`, `Ctrl -`, `Ctrl 0`, `Ctrl` + mouse wheel, and the numpad keys.

### Fixed
- The comment field takes the focus when `Ctrl M` or `Ctrl Shift M` shows the hidden annotations panel.
- The release build contains the Geist font.
- Dropdown menus are opaque.
- A deletion of snapshots deletes only the snapshots that the dialog names, also when the agent writes a new snapshot at that time.
- A fast change of the selection cannot show or save the annotations of another snapshot.
- Comments that start with `>` or contain a `## N` line survive a save and load.
- A changed code block shows as a removed block and an added block in the diff.
- Code and diagrams take the colors of a new paper tone at once.
- Links in a document do not navigate the window. Web links open in the browser.
- `<style>` elements in a document are removed.
- Copy of a part of one block, for example a line of a code block, copies only the selected text, also with "copy as Markdown" on.
- `GALLEY.md` tells the agent to write `document.md` last in each snapshot.

### Changed
- `Ctrl 1` hides or shows the document list, `Ctrl 2` the annotations panel. No shortcut hides both sidebars.
- The toolbar spans the full width of the window, above the document list and the annotations panel.
- The agent writes `document.md` instead of `report.md`. The app calls the reports "documents".

### Removed
- Marky features that Galley does not use: folder workspaces, command palette, tabs, split panes, and the light and dark themes.
- Unused UI components and packages.

Galley is a fork of [Marky](https://github.com/GRVYDEV/marky) 0.1.3.
