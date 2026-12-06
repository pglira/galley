// The questions of the agent to the reviewer, stored as Markdown in
// `questions.md` of a snapshot:
//
//   # Questions
//
//   ## 1
//
//   Which cache do you prefer?
//
//   - ( ) Redis
//   - ( ) Memcached
//
//   ## 2
//
//   Which statistics does the dashboard show?
//
//   - [ ] Hit rate
//   - [ ] Size
//
//   ## 3
//
//   How much memory can the cache use on one node?
//
// The heading holds the number of the question. The text of the question is
// Markdown. The list items at the end of a question that start with "( )" are
// options of which the reviewer selects one; the items that start with "[ ]"
// are options of which the reviewer selects any number. Without options, the
// reviewer answers with text. The text before the first heading is ignored.

export interface Question {
  // The number of the question, as its heading gives it.
  id: string;
  // The text of the question as Markdown, without the options.
  text: string;
  options: string[];
  // True if the reviewer can select more than one option.
  multiple: boolean;
}

const HEADING = /^##\s+(\S+)\s*$/;
const OPTION = /^\s*[-*+]\s+(\(\s?[xX]?\s?\)|\[\s?[xX]?\s?\])\s+(.*\S)\s*$/;

function parseQuestion(id: string, lines: string[]): Question {
  let end = lines.length;
  const options: string[] = [];
  let multiple = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    const m = OPTION.exec(lines[i]);
    if (!m) break;
    if (options.length === 0) multiple = m[1].startsWith("[");
    options.unshift(m[2]);
    end = i;
  }
  return { id, text: lines.slice(0, end).join("\n").trim(), options, multiple };
}

export function parseQuestions(text: string): Question[] {
  const out: Question[] = [];
  let current: { id: string; lines: string[] } | null = null;
  const flush = () => {
    if (current && !out.some((q) => q.id === current!.id)) out.push(parseQuestion(current.id, current.lines));
  };
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    // A heading inside a code block is text of the question.
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f && (fence === null || f[1].startsWith(fence))) fence = fence === null ? f[1] : null;
    const h = fence === null ? HEADING.exec(line) : null;
    if (h) {
      flush();
      current = { id: h[1], lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return out;
}
