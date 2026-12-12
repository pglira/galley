import { describe, it, expect } from "vitest";
import { parseQuestions } from "./questions";

describe("parseQuestions", () => {
  it("parses questions with one option, any options and text", () => {
    const text = [
      "# Questions",
      "",
      "Intro text.",
      "",
      "## 1",
      "",
      "Which cache do you prefer?",
      "",
      "- ( ) Redis",
      "- () Memcached",
      "",
      "## 2",
      "",
      "Which **statistics**?",
      "",
      "- a plain item",
      "",
      "- [ ] Hit rate",
      "* [x] Size",
      "",
      "## 3",
      "",
      "How much memory?",
      "",
    ].join("\n");
    expect(parseQuestions(text)).toEqual([
      { id: "1", text: "Which cache do you prefer?", options: ["Redis", "Memcached"], multiple: false, quote: "" },
      { id: "2", text: "Which **statistics**?\n\n- a plain item", options: ["Hit rate", "Size"], multiple: true, quote: "" },
      { id: "3", text: "How much memory?", options: [], multiple: false, quote: "" },
    ]);
  });

  it("keeps headings in code blocks and drops repeated numbers", () => {
    const text = "## 1\n\nWhat?\n\n```md\n## 2\n```\n\n## 1\n\nAgain?\n";
    expect(parseQuestions(text)).toEqual([{ id: "1", text: "What?\n\n```md\n## 2\n```", options: [], multiple: false, quote: "" }]);
  });

  it("parses the quote, the page and the context of a question", () => {
    const text = [
      "## 1",
      "",
      "> the memory",
      "> limit",
      "",
      "Context: Set the memory limit per node.",
      "Page: 2",
      "",
      "How much memory?",
      "",
      "## 2",
      "",
      "> only a quote",
      "",
      "Why?",
      "",
      "- ( ) A",
      "- ( ) B",
    ].join("\n");
    expect(parseQuestions(text)).toEqual([
      {
        id: "1",
        text: "How much memory?",
        options: [],
        multiple: false,
        quote: "the memory\nlimit",
        context: "Set the memory limit per node.",
        page: 2,
      },
      { id: "2", text: "Why?", options: ["A", "B"], multiple: false, quote: "only a quote" },
    ]);
  });

  it("keeps a block quote after the text as text of the question", () => {
    expect(parseQuestions("## 1\n\nWhat about this?\n\n> a quote\n")).toEqual([
      { id: "1", text: "What about this?\n\n> a quote", options: [], multiple: false, quote: "" },
    ]);
  });

  it("returns no questions for an empty file", () => {
    expect(parseQuestions("")).toEqual([]);
  });
});
