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
      { id: "1", text: "Which cache do you prefer?", options: ["Redis", "Memcached"], multiple: false },
      { id: "2", text: "Which **statistics**?\n\n- a plain item", options: ["Hit rate", "Size"], multiple: true },
      { id: "3", text: "How much memory?", options: [], multiple: false },
    ]);
  });

  it("keeps headings in code blocks and drops repeated numbers", () => {
    const text = "## 1\n\nWhat?\n\n```md\n## 2\n```\n\n## 1\n\nAgain?\n";
    expect(parseQuestions(text)).toEqual([{ id: "1", text: "What?\n\n```md\n## 2\n```", options: [], multiple: false }]);
  });

  it("returns no questions for an empty file", () => {
    expect(parseQuestions("")).toEqual([]);
  });
});
