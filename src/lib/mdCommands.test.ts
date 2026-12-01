import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { alertBlock, BLOCKS, insertBlock, insertFootnote, insertImage, insertLink, setHeading, toggleLines, toggleWrap } from "@/lib/mdCommands";

// A state with the text `doc`; "|" marks a cursor, "[" and "]" a selection.
function make(doc: string): EditorState {
  const a = doc.indexOf("[");
  if (a >= 0) {
    const text = doc.replace("[", "").replace("]", "");
    const b = doc.indexOf("]") - 1;
    return EditorState.create({ doc: text, selection: EditorSelection.range(a, b) });
  }
  const c = doc.indexOf("|");
  return EditorState.create({ doc: doc.replace("|", ""), selection: EditorSelection.cursor(c) });
}

// The text after `spec`, with the selection marked as in `make`.
function apply(state: EditorState, spec: TransactionSpec): string {
  const s = state.update(spec).state;
  const r = s.selection.main;
  const text = s.doc.toString();
  if (r.empty) return text.slice(0, r.from) + "|" + text.slice(r.from);
  return text.slice(0, r.from) + "[" + text.slice(r.from, r.to) + "]" + text.slice(r.to);
}

describe("toggleWrap", () => {
  it("wraps and unwraps a selection", () => {
    const s = make("a [word] b");
    expect(apply(s, toggleWrap(s, "**"))).toBe("a **[word]** b");
    const t = make("a **[word]** b");
    expect(apply(t, toggleWrap(t, "**"))).toBe("a [word] b");
    const u = make("a [**word**] b");
    expect(apply(u, toggleWrap(u, "**"))).toBe("a [word] b");
  });

  it("inserts a placeholder at a cursor", () => {
    const s = make("a | b");
    expect(apply(s, toggleWrap(s, "`", "code"))).toBe("a `[code]` b");
  });
});

describe("insertLink", () => {
  it("selects the URL of a link from a selection", () => {
    const s = make("see [docs] now");
    expect(apply(s, insertLink(s))).toBe("see [docs]([url]) now");
  });
});

describe("setHeading", () => {
  it("sets, changes and removes a heading", () => {
    const s = make("Title|");
    expect(apply(s, setHeading(s, 2))).toBe("## Title|");
    const t = make("## Title|");
    expect(apply(t, setHeading(t, 1))).toBe("# Title|");
    const u = make("# Title|");
    expect(apply(u, setHeading(u, 1))).toBe("Title|");
  });
});

describe("toggleLines", () => {
  it("numbers the selected lines and skips empty lines", () => {
    const s = make("[one\n\ntwo]");
    expect(apply(s, toggleLines(s, "ordered"))).toBe("[1. one\n\n2. two]");
  });

  it("removes the marker if all lines have it", () => {
    const s = make("[- one\n- two]");
    expect(apply(s, toggleLines(s, "bullet"))).toBe("[one\ntwo]");
  });

  it("changes the kind of a list", () => {
    const s = make("[- one\n1. two]");
    expect(apply(s, toggleLines(s, "task"))).toBe("[- [ ] one\n- [ ] two]");
  });

  it("does not take a task item for a bullet item", () => {
    const s = EditorState.create({ doc: "- [ ] one", selection: EditorSelection.cursor(9) });
    expect(apply(s, toggleLines(s, "bullet"))).toBe("- one|");
  });

  it("quotes a line", () => {
    const s = make("text|");
    expect(apply(s, toggleLines(s, "quote"))).toBe("> text|");
  });
});

describe("insertBlock", () => {
  it("inserts a block after the line of the cursor, with empty lines", () => {
    const s = make("Intro|\nNext");
    expect(apply(s, insertBlock(s, BLOCKS.code))).toBe("Intro\n\n```\n[code]\n```\n\nNext");
  });

  it("puts the selected lines into the block", () => {
    const s = make("a\n\n[x = 1]\n");
    expect(apply(s, insertBlock(s, BLOCKS.math))).toBe("a\n\n$$\n[x = 1]\n$$\n");
  });

  it("quotes each line of an alert", () => {
    const s = make("[one\ntwo]");
    expect(apply(s, insertBlock(s, alertBlock("NOTE")))).toBe("> [!NOTE]\n> [one\n> two]\n");
  });

  it("inserts a footnote with the next number", () => {
    const s = EditorState.create({ doc: "A[^1] b.\n\n[^1]: One.\n", selection: EditorSelection.cursor(7) });
    expect(apply(s, insertFootnote(s))).toBe("A[^1] b[^2].\n\n[^1]: One.\n\n[^2]: [Footnote text]\n");
  });

  it("inserts an image with a selected caption", () => {
    const s = make("|");
    expect(apply(s, insertImage(s, "images/a.png"))).toBe("![[Caption]](images/a.png)\n");
  });
});
