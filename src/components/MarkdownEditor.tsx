import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { search } from "@codemirror/search";
import { EditorView, keymap } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  // Called on Ctrl Enter (Cmd Enter on macOS).
  onSubmit?: () => void;
  // "large" has the font size of the editor setting (`--editor-font-size`)
  // and no border, for an editor that fills a pane.
  size?: "small" | "large";
  // More extensions, for example key bindings. They must keep their identity
  // across renders.
  extensions?: Extension[];
  // Receives the view of the editor once it exists.
  onView?: (view: EditorView) => void;
}

// Colors of the Markdown syntax. They use the color tokens of the app, so
// the editor follows the dark chrome.
const highlight = HighlightStyle.define([
  { tag: t.heading, color: "var(--primary)", fontWeight: "600" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--primary)", textDecoration: "underline" },
  { tag: t.monospace, color: "oklch(0.8 0.1 75)" },
  { tag: t.quote, color: "var(--muted-foreground)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: "var(--primary)" },
  { tag: t.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
]);

const theme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "var(--background)",
      color: "var(--foreground)",
      fontSize: "0.75rem",
    },
    "&.cm-focused": { outline: "none" },
    // The monospace font of the editor setting (`--font-editor`).
    ".cm-scroller": { fontFamily: "var(--font-editor, var(--font-mono))", lineHeight: "1.625" },
    ".cm-content": { padding: "0.5rem", caretColor: "var(--foreground)" },
    ".cm-line": { padding: "0" },
    ".cm-cursor": { borderLeftColor: "var(--foreground)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "color-mix(in oklch, var(--primary) 35%, transparent)",
    },
  },
  { dark: true },
);

// The search panel (Ctrl F) in the look of the app: flat, square, the app
// font, the inputs and the checkboxes of the app.
const searchTheme = EditorView.theme({
  ".cm-panels": {
    backgroundColor: "var(--card)",
    color: "var(--foreground)",
    fontFamily: "var(--font-sans)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": {
    position: "relative",
    padding: "0.375rem 2rem 0.375rem 0.5rem",
    fontSize: "13px",
    lineHeight: "1.75rem",
  },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
    margin: "0 0.375rem 0 0",
    verticalAlign: "middle",
    fontFamily: "inherit",
    fontSize: "13px",
  },
  ".cm-textfield": {
    height: "1.625rem",
    width: "14rem",
    padding: "0 0.5rem",
    border: "1px solid var(--input)",
    borderRadius: "0",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    outline: "none",
  },
  ".cm-textfield:focus": { borderColor: "var(--ring)" },
  ".cm-textfield::placeholder": { color: "var(--muted-foreground)" },
  ".cm-button": {
    height: "1.625rem",
    padding: "0 0.625rem",
    border: "1px solid var(--border)",
    borderRadius: "0",
    backgroundImage: "none",
    backgroundColor: "transparent",
    color: "var(--foreground)",
    cursor: "pointer",
  },
  ".cm-button:hover": { backgroundColor: "var(--accent)" },
  ".cm-button:active": { backgroundImage: "none", backgroundColor: "var(--accent)" },
  ".cm-panel.cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.375rem",
    color: "var(--muted-foreground)",
    cursor: "pointer",
  },
  ".cm-panel.cm-search input[type=checkbox]": {
    appearance: "none",
    display: "inline-grid",
    placeContent: "center",
    width: "14px",
    height: "14px",
    margin: "0",
    border: "1px solid var(--muted-foreground)",
    backgroundColor: "transparent",
  },
  ".cm-panel.cm-search input[type=checkbox]:checked": {
    borderColor: "var(--primary)",
    backgroundColor: "var(--primary)",
  },
  ".cm-panel.cm-search input[type=checkbox]:checked::after": {
    content: '""',
    width: "8px",
    height: "4px",
    borderLeft: "2px solid var(--primary-foreground)",
    borderBottom: "2px solid var(--primary-foreground)",
    transform: "translateY(-1px) rotate(-45deg)",
  },
  ".cm-panel.cm-search [name=close]": {
    position: "absolute",
    top: "0.375rem",
    right: "0.375rem",
    width: "1.625rem",
    height: "1.625rem",
    padding: "0",
    border: "none",
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
    fontSize: "1.125rem",
    lineHeight: "1",
    cursor: "pointer",
  },
  ".cm-panel.cm-search [name=close]:hover": { backgroundColor: "var(--accent)", color: "var(--foreground)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in oklch, var(--primary) 25%, transparent)" },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklch, var(--primary) 55%, transparent)",
  },
});

// The texts of the search panel, with capital letters as in the rest of the app.
const phrases = EditorState.phrases.of({
  Find: "Find",
  Replace: "Replace",
  next: "Next",
  previous: "Previous",
  all: "All",
  "match case": "Match case",
  regexp: "Regular expression",
  "by word": "Whole word",
  replace: "Replace",
  "replace all": "Replace all",
  close: "Close",
});

const largeTheme = EditorView.theme({
  "&": { fontSize: "var(--editor-font-size, 14px)" },
  ".cm-content": { padding: "0.75rem 1rem" },
});

// A plain text editor for Markdown with syntax colors (CodeMirror).
export function MarkdownEditor({ value, onChange, disabled, onSubmit, size = "small", extensions: extra, onView }: Props) {
  // The keymap reads the latest callback through a ref, so the extensions
  // stay the same across renders.
  const submit = useRef(onSubmit);
  submit.current = onSubmit;

  const extensions = useMemo(
    () => [
      markdown(),
      syntaxHighlighting(highlight),
      // An earlier theme has precedence over a later theme.
      ...(size === "large" ? [largeTheme] : []),
      theme,
      searchTheme,
      phrases,
      // The search panel shows at the top of the editor.
      search({ top: true }),
      EditorView.lineWrapping,
      Prec.highest(
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              submit.current?.();
              return true;
            },
          },
        ]),
      ),
      ...(extra ?? []),
    ],
    [size, extra],
  );

  return (
    <CodeMirror
      className={cn("min-h-0 flex-1 overflow-hidden", size === "small" && "border focus-within:border-ring")}
      height="100%"
      theme="none"
      value={value}
      onChange={onChange}
      editable={!disabled}
      extensions={extensions}
      onCreateEditor={onView}
      basicSetup={{
        lineNumbers: false,
        foldGutter: false,
        highlightActiveLine: false,
        highlightActiveLineGutter: false,
        autocompletion: false,
        bracketMatching: false,
        closeBrackets: false,
        searchKeymap: true,
      }}
    />
  );
}
