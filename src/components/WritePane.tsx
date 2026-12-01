import { useMemo, useRef, useState } from "react";
import { Prec, type EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  Bold,
  Code,
  CopyPlus,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  MessageSquareWarning,
  Save,
  SeparatorHorizontal,
  Sigma,
  SquareCode,
  SquareSigma,
  Strikethrough,
  Table,
  TextQuote,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { cn } from "@/lib/utils";
import { BLOCKS, insertBlock, insertImage, insertLink, setHeading, toggleLines, toggleWrap } from "@/lib/mdCommands";

interface Props {
  // The name of the snapshot that the editor changes.
  snapshot: string;
  value: string;
  onChange: (value: string) => void;
  // True if the text has changes that are not saved.
  dirty: boolean;
  onSave: () => void;
  // Copies the snapshot to the next snapshot number.
  onNewSnapshot: () => void;
  // The width in pixels, or null for half of the space.
  width: number | null;
  // Writes an image from the clipboard into the snapshot; returns its path
  // relative to the snapshot.
  onPasteImage: (bytes: Uint8Array, name: string) => Promise<string>;
  // Reads the image on the clipboard as PNG, for a paste event without the
  // image; null if the clipboard has no image.
  readClipboardImage: () => Promise<Uint8Array | null>;
  // Asks for an image file and copies it into the snapshot; returns its path
  // relative to the snapshot, or null if no file was selected.
  onPickImage: () => Promise<string | null>;
  onError: (message: string) => void;
}

type Command = (state: EditorState) => TransactionSpec;

interface Action {
  label: string;
  icon: React.ComponentType;
  // The key of the action in the editor, as the tooltip shows it.
  key?: string;
  run: Command;
}

const GROUPS: Action[][] = [
  [
    { label: "Bold", icon: Bold, key: "Ctrl B", run: (s) => toggleWrap(s, "**") },
    { label: "Italic", icon: Italic, key: "Ctrl I", run: (s) => toggleWrap(s, "*") },
    { label: "Strikethrough", icon: Strikethrough, run: (s) => toggleWrap(s, "~~") },
    { label: "Highlight", icon: Highlighter, run: (s) => toggleWrap(s, "==") },
    { label: "Inline code", icon: Code, run: (s) => toggleWrap(s, "`", "code") },
    { label: "Inline math", icon: Sigma, run: (s) => toggleWrap(s, "$", "x^2") },
    { label: "Link", icon: Link, key: "Ctrl K", run: insertLink },
  ],
  [
    { label: "Heading 1", icon: Heading1, run: (s) => setHeading(s, 1) },
    { label: "Heading 2", icon: Heading2, run: (s) => setHeading(s, 2) },
    { label: "Heading 3", icon: Heading3, run: (s) => setHeading(s, 3) },
  ],
  [
    { label: "Bulleted list", icon: List, run: (s) => toggleLines(s, "bullet") },
    { label: "Numbered list", icon: ListOrdered, run: (s) => toggleLines(s, "ordered") },
    { label: "Task list", icon: ListTodo, run: (s) => toggleLines(s, "task") },
    { label: "Quote", icon: TextQuote, run: (s) => toggleLines(s, "quote") },
  ],
  [
    { label: "Code block", icon: SquareCode, run: (s) => insertBlock(s, BLOCKS.code) },
    { label: "Math block", icon: SquareSigma, run: (s) => insertBlock(s, BLOCKS.math) },
    { label: "Table", icon: Table, run: (s) => insertBlock(s, BLOCKS.table) },
    { label: "Mermaid diagram", icon: Workflow, run: (s) => insertBlock(s, BLOCKS.mermaid) },
    { label: "Note (alert)", icon: MessageSquareWarning, run: (s) => insertBlock(s, BLOCKS.note) },
    { label: "Horizontal rule", icon: SeparatorHorizontal, run: (s) => insertBlock(s, BLOCKS.rule) },
  ],
];

// The file extension of an image MIME type.
function imageExtension(type: string): string {
  const sub = type.replace(/^image\//, "").replace(/\+xml$/, "");
  return sub === "jpeg" ? "jpg" : sub;
}

// The file name of a pasted image: `pasted-YYYYMMDD-HHMMSS.<ext>`.
function pastedName(type: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `pasted-${date}-${time}.${imageExtension(type)}`;
}

function ToolButton({ action, onRun }: { action: Action; onRun: (run: Command) => void }) {
  const Icon = action.icon;
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      title={action.key ? `${action.label} (${action.key})` : action.label}
      aria-label={action.label}
      // The editor keeps the focus and the selection.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onRun(action.run)}
    >
      <Icon />
    </Button>
  );
}

// The Markdown source of the shown snapshot in write mode: a header to save
// it and to make a new snapshot, a strip of buttons to format text and to
// insert blocks, and the editor. Ctrl V pastes an image from the clipboard
// into `images/` of the snapshot.
export function WritePane({
  snapshot,
  value,
  onChange,
  dirty,
  onSave,
  onNewSnapshot,
  width,
  onPasteImage,
  onPickImage,
  readClipboardImage,
  onError,
}: Props) {
  const [view, setView] = useState<EditorView | null>(null);
  const handlers = useRef({ onPasteImage, readClipboardImage, onError });
  handlers.current = { onPasteImage, readClipboardImage, onError };

  const run = (command: Command) => {
    if (!view) return;
    view.dispatch(command(view.state));
    view.focus();
  };

  const pickImage = async () => {
    try {
      const path = await onPickImage();
      if (path && view) run((s) => insertImage(s, path));
    } catch (e) {
      onError(String(e));
    }
  };

  // The extensions keep their identity, so that the editor keeps its state.
  const extensions = useMemo(() => {
    const bind = (command: Command) => (v: EditorView) => {
      v.dispatch(command(v.state));
      return true;
    };
    return [
      Prec.high(
        keymap.of([
          { key: "Mod-b", run: bind((s) => toggleWrap(s, "**")) },
          { key: "Mod-i", run: bind((s) => toggleWrap(s, "*")) },
          { key: "Mod-k", run: bind(insertLink) },
        ])
      ),
      EditorView.domEventHandlers({
        // An image file in the paste event is pasted as an image. A paste
        // event without text and without a file (WebKitGTK) reads the image
        // of the clipboard from the system.
        paste(event, v) {
          const data = event.clipboardData;
          const items = Array.from(data?.items ?? []);
          const file = items.find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
          const hasText = (data?.types ?? []).some((t) => t.startsWith("text/"));
          if (!file && hasText) return false;
          event.preventDefault();
          const image: Promise<{ bytes: Uint8Array; type: string } | null> = file
            ? file.arrayBuffer().then((b) => ({ bytes: new Uint8Array(b), type: file.type }))
            : handlers.current.readClipboardImage().then((b) => (b ? { bytes: b, type: "image/png" } : null));
          image
            .then(async (img) => {
              if (!img) return;
              const path = await handlers.current.onPasteImage(img.bytes, pastedName(img.type));
              v.dispatch(insertImage(v.state, path));
            })
            .catch((e) => handlers.current.onError(`The image was not pasted: ${e}`));
          return true;
        },
      }),
    ];
  }, []);

  return (
    <div
      className="flex min-h-0 min-w-60 shrink-0 flex-col border-r"
      style={width != null ? { width } : { width: "50%" }}
    >
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b bg-card/40 px-3">
        <span className="truncate text-xs text-muted-foreground">
          Snapshot {snapshot} · document.md
          <span className={cn("ml-2", dirty ? "text-primary" : "invisible")}>● unsaved</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            className="text-[13px]"
            onClick={onNewSnapshot}
            title={`Copy snapshot ${snapshot} without its annotations to a new snapshot`}
          >
            <CopyPlus />
            New snapshot
          </Button>
          <Button
            variant={dirty ? "default" : "outline"}
            size="xs"
            className="text-[13px]"
            disabled={!dirty}
            onClick={onSave}
            title="Save document.md (Ctrl S)"
          >
            <Save />
            Save
          </Button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-y-0.5 border-b bg-card/20 px-1.5 py-1" role="toolbar" aria-label="Format">
        {GROUPS.map((group, g) => (
          <div key={g} className="flex items-center">
            {g > 0 && <div className="mx-1.5 h-4 w-px bg-border" />}
            {group.map((a) => (
              <ToolButton key={a.label} action={a} onRun={run} />
            ))}
            {g === GROUPS.length - 1 && (
              <Button
                variant="ghost"
                size="icon-xs"
                title="Image: copy an image file into images/ (Ctrl V pastes an image)"
                aria-label="Image"
                onMouseDown={(e) => e.preventDefault()}
                onClick={pickImage}
              >
                <ImagePlus />
              </Button>
            )}
          </div>
        ))}
      </div>
      <MarkdownEditor
        value={value}
        onChange={onChange}
        onSubmit={onSave}
        size="large"
        extensions={extensions}
        onView={setView}
      />
    </div>
  );
}
