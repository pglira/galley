import { useMemo, useRef, useState } from "react";
import { Prec, type EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  Blocks,
  Bold,
  ChevronDown,
  Code,
  Footprints,
  Info,
  Lightbulb,
  ListCollapse,
  MessageSquareWarning,
  OctagonAlert,
  TriangleAlert,
  CopyPlus,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link,
  List,
  LocateFixed,
  ListOrdered,
  ListTodo,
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
import { usePreferences } from "@/lib/preferences";
import { imageFiles, pastedName } from "@/lib/pasteImage";
import {
  alertBlock,
  BLOCKS,
  insertBlock,
  insertFootnote,
  insertImage,
  insertLink,
  setHeading,
  toggleLines,
  toggleWrap,
  type AlertKind,
} from "@/lib/mdCommands";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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
  // Reads the local files on the clipboard, for a paste event without them.
  readClipboardFiles: () => Promise<string[]>;
  // Copies an image file into the snapshot; returns its path relative to the
  // snapshot.
  onImportImage: (source: string) => Promise<string>;
  // Asks for an image file and copies it into the snapshot; returns its path
  // relative to the snapshot, or null if no file was selected.
  onPickImage: () => Promise<string | null>;
  onError: (message: string) => void;
  // Receives the line of the cursor (from 0) after each move of the cursor.
  onCursorLine: (line: number) => void;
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
    { label: "Horizontal rule", icon: SeparatorHorizontal, run: (s) => insertBlock(s, BLOCKS.rule) },
  ],
];

const ALERTS: { kind: AlertKind; label: string; icon: React.ComponentType }[] = [
  { kind: "NOTE", label: "Note", icon: Info },
  { kind: "TIP", label: "Tip", icon: Lightbulb },
  { kind: "IMPORTANT", label: "Important", icon: MessageSquareWarning },
  { kind: "WARNING", label: "Warning", icon: TriangleAlert },
  { kind: "CAUTION", label: "Caution", icon: OctagonAlert },
];

// The blocks of the menu "Special blocks" after the alerts.
const SPECIAL: Action[] = [
  { label: "Mermaid diagram", icon: Workflow, run: (s) => insertBlock(s, BLOCKS.mermaid) },
  { label: "Definition list", icon: ListCollapse, run: (s) => insertBlock(s, BLOCKS.definition) },
  { label: "Footnote", icon: Footprints, run: insertFootnote },
];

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
  readClipboardFiles,
  onImportImage,
  onError,
  onCursorLine,
}: Props) {
  const { followCursor, setFollowCursor } = usePreferences();
  const [view, setView] = useState<EditorView | null>(null);
  const handlers = useRef({ onPasteImage, readClipboardImage, readClipboardFiles, onImportImage, onError, onCursorLine });
  handlers.current = { onPasteImage, readClipboardImage, readClipboardFiles, onImportImage, onError, onCursorLine };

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
      EditorView.updateListener.of((u) => {
        if (!u.selectionSet && !u.docChanged) return;
        handlers.current.onCursorLine(u.state.doc.lineAt(u.state.selection.main.head).number - 1);
      }),
      EditorView.domEventHandlers({
        // The sources of an image, in this order: an image file in the paste
        // event; image files as file URIs or paths in the paste event; if the
        // paste event has no plain text, the image files and then the image on
        // the clipboard of the system (WebKitGTK gives neither to the paste
        // event, and a browser adds HTML to a copied image).
        paste(event, v) {
          const data = event.clipboardData;
          const items = Array.from(data?.items ?? []);
          const file = items.find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
          const files = imageFiles(data?.getData("text/uri-list") || data?.getData("text/plain") || "");
          const plain = (data?.getData("text/plain") ?? "").trim();
          if (!file && files.length === 0 && plain) return false;
          event.preventDefault();
          const h = handlers.current;
          const paths: Promise<string[]> = file
            ? file.arrayBuffer().then(async (b) => [await h.onPasteImage(new Uint8Array(b), pastedName(file.type))])
            : files.length > 0
            ? Promise.all(files.map((f) => h.onImportImage(f)))
            : h.readClipboardFiles().then(async (list) => {
                const images = imageFiles(list.join("\n"));
                if (images.length > 0) return Promise.all(images.map((f) => h.onImportImage(f)));
                const b = await h.readClipboardImage();
                if (!b) throw new Error("the clipboard has no image");
                return [await h.onPasteImage(b, pastedName("image/png"))];
              });
          paths
            .then((list) => list.forEach((path) => v.dispatch(insertImage(v.state, path))))
            .catch((e) => h.onError(`The image was not pasted: ${e instanceof Error ? e.message : e}`));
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
            className={cn("text-[13px]", !followCursor && "text-muted-foreground")}
            aria-pressed={followCursor}
            onClick={() => setFollowCursor(!followCursor)}
            title={
              followCursor
                ? "The document follows the cursor: click to stop"
                : "Let the document follow the cursor"
            }
          >
            <LocateFixed className={cn(followCursor && "text-primary")} />
            Follow cursor
          </Button>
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
            {g === GROUPS.length - 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="ml-0.5 gap-0.5 px-1.5 text-[13px]"
                    title="Insert a special block: an alert, a diagram, a definition list or a footnote"
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    <Blocks />
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-52"
                  // The editor keeps the focus after a choice.
                  onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    view?.focus();
                  }}
                >
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Alert</DropdownMenuLabel>
                  {ALERTS.map(({ kind, label, icon: Icon }) => (
                    <DropdownMenuItem key={kind} onSelect={() => run((s) => insertBlock(s, alertBlock(kind)))}>
                      <Icon />
                      {label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  {SPECIAL.map(({ label, icon: Icon, run: command }) => (
                    <DropdownMenuItem key={label} onSelect={() => run(command)}>
                      <Icon />
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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
        onView={(v) => {
          setView(v);
          onCursorLine(v.state.doc.lineAt(v.state.selection.main.head).number - 1);
        }}
      />
    </div>
  );
}
