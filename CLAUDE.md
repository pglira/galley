# CLAUDE.md — Galley

## What this is

Galley is a Tauri desktop app to review Markdown and PDF documents from AI agents. It opens a **galley directory**, shows its documents and snapshots, lets the user annotate text, diffs snapshots, and copies a prompt for the agent. See `README.md` for the workflow and `PLAN.md` for the scope.

Galley is a fork of Marky. Keep the scope small: the only editors are write mode for Markdown documents (`src/components/WritePane.tsx`: source next to the live preview, a strip of format buttons from `src/lib/mdCommands.ts`, saved with `Ctrl S`) and the editor for `GALLEY.md`. Files are the main channel to the agent: **Copy prompt** works for agents in containers and on remote hosts. **Send prompt** to a local Claude Code (`claude` command) is the only agent integration. The annotations are the channel: there is no chat; the panel shows the output of the agent read only. The only free text for the agent is the initial prompt of a new document (`src/components/NewDocumentDialog.tsx`, from the document list). The same dialog makes a new document for the user to write (`create_document` in `galley.rs`, name from `src/lib/newDocument.ts`).

## Galley directory

```
<root>/GALLEY.md                         rules for the agent (template: src-tauri/src/GALLEY.md)
<root>/<YYYY-MM-DD_HHMM_name>/<NN>/document.md     agent (or document.pdf); the user in write mode
<root>/<YYYY-MM-DD_HHMM_name>/<NN>/images/         agent; new images from the user in write mode
<root>/<YYYY-MM-DD_HHMM_name>/<NN>/questions.md    agent (optional): questions to the user
<root>/<YYYY-MM-DD_HHMM_name>/<NN>/annotations.md  Galley
<root>/<YYYY-MM-DD_HHMM_name>/<NN>/annotations/    Galley (screenshots of region annotations)
```

- Galley writes `annotations.md`, the screenshots in `annotations/` and `GALLEY.md`. On request, it writes `document.md` (write mode), copies a snapshot without its annotations to the next number (**New snapshot**), and deletes documents and snapshots. In write mode, it also adds images to `images/` (paste with `Ctrl V`, or the image button). It never writes a PDF document or changes an existing image. Saving `annotations.md` deletes the screenshots that it does not refer to.
- Prompts for the agent use only paths relative to the galley root. The agent can see the directory under another absolute path (container, SSH host).
- The format of `annotations.md` is documented in `src-tauri/src/GALLEY.md` and implemented in `src/lib/annotations.ts`. Change both together. The same holds for `questions.md` and `src/lib/questions.ts`. The questions show in the annotations panel (`src/components/QuestionsList.tsx`), never in the document; the answers are `Question:` entries at the end of `annotations.md`.

## Stack (do not swap without asking)

Tauri v2 (Rust), `claude-codes` (Claude Code stream-json protocol), Vite + React + TypeScript, pnpm, markdown-it, Shiki, mermaid, KaTeX (`@vscode/markdown-it-katex`), markdown-it plugins (anchor, footnote, task lists, front matter, deflist, mark), shadcn/ui, Tailwind CSS, DOMPurify, `diff` (jsdiff), `pdfjs-dist` (PDF.js), CodeMirror 6 (`@uiw/react-codemirror`, only in write mode and in the editor for `GALLEY.md`).

## Layout

- `src-tauri/src/galley.rs` — scan, annotations I/O, `document.md` writes, new snapshots, deletion, image hashes. All paths are checked to be inside the galley root.
- `src-tauri/src/commands.rs` — Tauri commands; the open roots live in `OpenDirs` managed state. Commands on a galley take its root, which must be open.
- `src-tauri/src/protocol.rs` — the `galley` URI scheme for the images of the open galleys.
- `src-tauri/src/capture.rs` — screenshots of a rectangle of the webview through WebKitGTK (Linux) or WKWebView (macOS) for region annotations (`src/lib/region.ts`).
- `src-tauri/src/copy_image.rs` — **Copy Image** in the context menu of WebKitGTK (Linux): for a `galley` image, it puts the pixels of the image file on the clipboard. It also reads the clipboard image for a paste in write mode, because WebKitGTK does not give it to the paste event. On macOS, it reads the image and the files on the clipboard from `NSPasteboard`, for a paste event without them; "Copy Image" is the stock item of WKWebView.
- `src-tauri/src/chat.rs` — chat with Claude Code: one `claude` process (stream-json, `claude-codes` crate) per chat in the galley root, with `--dangerously-skip-permissions`. The chat id is the session id; `--resume` continues a session after a restart. Events go to the frontend as the `chat` Tauri event. The history comes from the transcript of `claude`. The sessions of the documents are in the settings (`chat_sessions`).
- `src-tauri/src/pdf.rs` — PDF export through WebKitGTK (Linux) or `NSPrintOperation` of WKWebView (macOS); other platforms use the print dialog.
- `src-tauri/src/macos.rs` — macOS helpers: image to PNG, and the `PATH` of the login shell at start, so that an app started from Finder finds `claude`.
- `src/App.tsx` — `AppShell` holds the tabs (`src/components/TabBar.tsx`), one per open galley. `GalleyView` holds the state of one galley: selection, diff, annotations. The shown galley polls `scan_dir` every 2 s (works on sshfs and container volumes, where file events do not).
- `src/components/Viewer.tsx` — rendering pipeline: markdown → optional diff → Shiki/mermaid → annotation marks.
- `src/components/PdfViewer.tsx` — PDF documents: pages with a canvas and a PDF.js text layer (`src/lib/pdf.ts`), annotation marks in the text layer. The canvases render only near the view. PDF bytes load through the `read_binary` command. The text selection follows the nearest text (`src/lib/pdfSelection.ts`). The diff is a word diff of the text streams (`src/lib/pdfDiff.ts`), drawn in a layer on top of each page (`src/lib/pdfDiffLayer.ts`). The side-by-side view puts the pages of the reference (`.pdf-old-page`) next to the pages (`.pdf-page`) in a two-column grid.
- `src/lib/diff.ts` — block diff of rendered HTML with word-level diff inside text blocks.
- `src/components/DiffGutter.tsx` — the overview strip of the diff beside the scroller of both viewers; the marks come from `src/lib/diffGutter.ts`.
- `src/lib/math.ts` — LaTeX math: each formula (`.katex`) holds its TeX source in a hidden `.katex-tex`. Text indexes skip `.katex-html`, so quotes and annotation marks use the TeX source.
- `src/lib/textRange.ts` — character index over DOM text, wrap and insert helpers.
- `src/lib/prompt.ts` — the prompt for the agent.
- `src/lib/enhance.ts` — Shiki and mermaid on rendered HTML; used by the viewer and the PDF export.
- `src/lib/print.ts` — PDF export: renders the document into `#print-root`, which only print media shows.
- `src/components/PdfExportDialog.tsx` — the options of the PDF export (`src/lib/pdfOptions.ts`), stored in the preferences as `pdf`.
- `src/components/RulesEditor.tsx` — the dialog to edit `GALLEY.md`, with the Markdown editor `src/components/MarkdownEditor.tsx` (CodeMirror, syntax colors).
- `src/components/ChatPanel.tsx` — the output of the agent, read only, below the annotations in the right sidebar. `src/lib/useChats.ts` holds the chats of a galley (one per document, `NEW_TASK` for a new task), `src/lib/chat.ts` the state logic.
- `src/components/SearchPanel.tsx` — search in all documents (`search` command in `galley.rs`).
- `src/components/TableOfContents.tsx` — the headings of the shown document below the document tree (`src/lib/toc.ts`).

## Conventions

- All `invoke()` calls go through `src/lib/tauri.ts`.
- One markdown-it instance in `src/lib/markdown.ts`. Sanitize all HTML with DOMPurify.
- Relative image paths resolve against the document and load through the `galley` URI scheme (`src-tauri/src/protocol.rs`). It serves only files inside an open galley root. The CSP in `index.html` allows images only from the app, this scheme and `data:`.
- Markdown styles live in `src/styles/markdown.css`, including the diff and annotation styles.
- The look is flat and academic: all corners are square (the radius tokens in `src/styles/index.css` are 0; do not add `border-radius` or `rounded-full`), the app font is IBM Plex Sans, the document font is a setting (`src/lib/fonts.ts`, default Inter, CSS variable `--font-doc`), and code uses IBM Plex Mono, and the accent is a muted steel blue.
- The app chrome is always dark. The document renders on a `.paper` element with a selectable color (`src/lib/theme.tsx`). `.paper-light` and `.paper-dark` set the color variables for content on the paper; Shiki and mermaid use the tone of the paper.
- The website is in `docs/` (static HTML and CSS). `scripts/screenshots/capture.sh` makes its screenshots in `docs/images/` from the installed Galley in Xvfb.
- `scripts/install.sh` builds the release and installs the launcher, the desktop entry and the icons below `$PREFIX`.
- A tag `v<version>` (equal to the version in `src-tauri/tauri.conf.json`) starts `.github/workflows/release.yml`: it builds the `.deb`, `.rpm` and AppImage (bundle settings in `tauri.conf.json`, desktop entry template `src-tauri/galley.desktop`) and publishes a GitHub Release, with each file also under a fixed name for the download links of the website.

## Testing

- `pnpm test` and `pnpm typecheck` for the frontend; `cargo test` in `src-tauri/`.
- Before reporting a task done, run `pnpm tauri dev` on a galley directory with images and look at the result.
