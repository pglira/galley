// Markdown commands of the editor of write mode. Each command takes an
// editor state and returns the transaction that applies it, so that it works
// on a view (`view.dispatch`) and on a plain state in tests.
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";

// Puts `mark` around each selection, or removes it if the selection already
// has it inside or around it. An empty selection inserts the mark around
// `placeholder` and selects the placeholder.
export function toggleWrap(state: EditorState, mark: string, placeholder = "text"): TransactionSpec {
  const n = mark.length;
  return state.changeByRange((r) => {
    const text = state.sliceDoc(r.from, r.to);
    if (text.length >= 2 * n && text.startsWith(mark) && text.endsWith(mark)) {
      const inner = text.slice(n, text.length - n);
      return { changes: { from: r.from, to: r.to, insert: inner }, range: EditorSelection.range(r.from, r.from + inner.length) };
    }
    if (state.sliceDoc(r.from - n, r.from) === mark && state.sliceDoc(r.to, r.to + n) === mark) {
      return {
        changes: [
          { from: r.from - n, to: r.from },
          { from: r.to, to: r.to + n },
        ],
        range: EditorSelection.range(r.from - n, r.to - n),
      };
    }
    const inner = text || placeholder;
    return {
      changes: { from: r.from, to: r.to, insert: mark + inner + mark },
      range: EditorSelection.range(r.from + n, r.from + n + inner.length),
    };
  });
}

// Makes a link of the selection and selects the URL. An empty selection
// inserts a link with a placeholder text and selects the text.
export function insertLink(state: EditorState): TransactionSpec {
  return state.changeByRange((r) => {
    const text = state.sliceDoc(r.from, r.to);
    const label = text || "text";
    const insert = `[${label}](url)`;
    const range = text
      ? EditorSelection.range(r.from + label.length + 3, r.from + label.length + 6)
      : EditorSelection.range(r.from + 1, r.from + 1 + label.length);
    return { changes: { from: r.from, to: r.to, insert }, range };
  });
}

// The line numbers of the main selection. A selection that ends at the start
// of a line does not include that line.
function selectedLines(state: EditorState): number[] {
  const r = state.selection.main;
  const first = state.doc.lineAt(r.from).number;
  let last = state.doc.lineAt(r.to).number;
  if (last > first && state.doc.line(last).from === r.to) last--;
  const out: number[] = [];
  for (let n = first; n <= last; n++) out.push(n);
  return out;
}

// Rewrites each selected line with `edit`, and selects the same lines.
function rewriteLines(state: EditorState, edit: (text: string, i: number) => string): TransactionSpec {
  const lines = selectedLines(state).map((n) => state.doc.line(n));
  const changes = lines.map((l, i) => ({ from: l.from, to: l.to, insert: edit(l.text, i) }));
  const first = lines[0];
  const last = lines[lines.length - 1];
  const delta = changes.reduce((d, c) => d + c.insert.length - (c.to - c.from), 0);
  const single = lines.length === 1 && state.selection.main.empty;
  // A single line with a cursor keeps the cursor at the end of the line.
  const range = single
    ? EditorSelection.cursor(last.to + delta)
    : EditorSelection.range(first.from, last.to + delta);
  return { changes, selection: range };
}

const HEADING = /^#{1,6}\s+/;

// Makes the selected lines headings of `level`. Lines that are headings of
// `level` already become plain text.
export function setHeading(state: EditorState, level: number): TransactionSpec {
  const prefix = `${"#".repeat(level)} `;
  const all = selectedLines(state).every((n) => state.doc.line(n).text.startsWith(prefix));
  return rewriteLines(state, (text) => {
    const plain = text.replace(HEADING, "");
    return all ? plain : prefix + plain;
  });
}

export type LineKind = "bullet" | "ordered" | "task" | "quote";

const MARKERS: Record<LineKind, RegExp> = {
  task: /^(\s*)[-*+]\s+\[[ xX]\]\s+/,
  bullet: /^(\s*)[-*+]\s+(?!\[[ xX]\]\s)/,
  ordered: /^(\s*)\d+[.)]\s+/,
  quote: /^(\s*)>\s?/,
};
// A list marker of any kind.
const LIST_MARKER = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/;

// Makes the selected lines items of a list of `kind`, or a block quote. If
// all non-empty lines have the marker already, removes it. A list marker of
// another kind changes to `kind`.
export function toggleLines(state: EditorState, kind: LineKind): TransactionSpec {
  const lines = selectedLines(state).map((n) => state.doc.line(n).text);
  const used = lines.filter((t) => t.trim() !== "" || lines.length === 1);
  const all = used.every((t) => MARKERS[kind].test(t));
  let item = 0;
  return rewriteLines(state, (text) => {
    if (all) return text.replace(MARKERS[kind], "$1");
    if (text.trim() === "" && lines.length > 1) return text;
    if (kind === "quote") return `> ${text}`;
    const m = text.match(LIST_MARKER);
    const indent = m ? m[1] : (text.match(/^\s*/)?.[0] ?? "");
    const rest = m ? text.slice(m[0].length) : text.slice(indent.length);
    item++;
    const marker = kind === "bullet" ? "- " : kind === "task" ? "- [ ] " : `${item}. `;
    return indent + marker + rest;
  });
}

// A block of Markdown with a slot: the text of the slot is the selected text
// or a placeholder, and the slot is selected after the insertion.
export interface Block {
  // Builds the block around the text of the slot.
  build: (slot: string) => { text: string; slotStart: number; slotEnd: number };
  placeholder: string;
}

// A block whose slot sits between `before` and `after`.
export function simpleBlock(before: string, after: string, placeholder: string): Block {
  return {
    placeholder,
    build: (slot) => ({ text: before + slot + after, slotStart: before.length, slotEnd: before.length + slot.length }),
  };
}

// A block quote with a first line, for example an alert: each line of the
// slot gets the quote marker.
export function quoteBlock(first: string, placeholder: string): Block {
  return {
    placeholder,
    build: (slot) => {
      const head = `> ${first}\n> `;
      const body = slot.split("\n").join("\n> ");
      return { text: head + body, slotStart: head.length, slotEnd: head.length + body.length };
    },
  };
}

export type AlertKind = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";

// A GitHub alert of `kind`.
export function alertBlock(kind: AlertKind): Block {
  return quoteBlock(`[!${kind}]`, "Text");
}

export const BLOCKS = {
  code: simpleBlock("```\n", "\n```", "code"),
  math: simpleBlock("$$\n", "\n$$", "E = mc^2"),
  mermaid: simpleBlock("```mermaid\n", "\n```", "flowchart LR\n  A --> B"),
  table: simpleBlock("| ", " | Column 2 |\n| --- | --- |\n| Cell | Cell |", "Column 1"),
  rule: simpleBlock("---", "", ""),
  definition: simpleBlock("", "\n: Definition", "Term"),
};

// Inserts a footnote reference `[^n]` at the cursor, with the next free
// number, and its definition at the end of the document. Selects the text of
// the definition.
export function insertFootnote(state: EditorState): TransactionSpec {
  const doc = state.doc.toString();
  const used = Array.from(doc.matchAll(/\[\^(\d+)\]/g), (m) => Number(m[1]));
  const n = used.length ? Math.max(...used) + 1 : 1;
  const r = state.selection.main;
  const ref = `[^${n}]`;
  const tail = doc.endsWith("\n\n") ? "" : doc.endsWith("\n") ? "\n" : "\n\n";
  const def = `${tail}[^${n}]: `;
  const text = "Footnote text";
  // The end of the document moves by the length of the reference, unless the
  // selection is replaced.
  const end = doc.length + ref.length - (r.to - r.from);
  return {
    changes: [
      { from: r.from, to: r.to, insert: ref },
      { from: doc.length, insert: def + text + "\n" },
    ],
    selection: EditorSelection.range(end + def.length, end + def.length + text.length),
  };
}

// Inserts `block` as a paragraph of its own, with an empty line before and
// after it. A selection becomes the text of the slot and its lines are
// replaced; a cursor in a line with text inserts the block after that line.
export function insertBlock(state: EditorState, block: Block): TransactionSpec {
  const r = state.selection.main;
  const doc = state.doc;
  let from: number;
  let to: number;
  let slot: string;
  if (r.empty) {
    const line = doc.lineAt(r.from);
    from = to = line.text.trim() ? line.to : r.from;
    slot = block.placeholder;
  } else {
    from = doc.lineAt(r.from).from;
    to = doc.lineAt(r.to).to;
    slot = doc.sliceString(r.from, r.to);
  }
  const { text, slotStart, slotEnd } = block.build(slot);
  const before = doc.sliceString(Math.max(0, from - 2), from);
  const after = doc.sliceString(to, to + 2);
  const lead = from === 0 ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  // At the end of the document, one line break ends the block.
  const atEnd = doc.sliceString(to).trim() === "";
  const trail = atEnd
    ? after.startsWith("\n") ? "" : "\n"
    : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const start = from + lead.length;
  return {
    changes: { from, to, insert: lead + text + trail },
    selection: EditorSelection.range(start + slotStart, start + slotEnd),
  };
}

// Inserts an image with the relative path `path`. The alt text is the
// caption; it is selected for a change.
export function insertImage(state: EditorState, path: string): TransactionSpec {
  return insertBlock(state, {
    placeholder: "Caption",
    build: (slot) => {
      const caption = slot.includes("\n") ? "Caption" : slot;
      return { text: `![${caption}](${path})`, slotStart: 2, slotEnd: 2 + caption.length };
    },
  });
}
