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
//   > the memory limit of the cache
//
//   Context: Set the memory limit of the cache per node.
//
//   How much memory can the cache use on one node?
//
// The heading holds the number of the question. The text of the question is
// Markdown. The list items at the end of a question that start with "( )" are
// options of which the reviewer selects one; the items that start with "[ ]"
// are options of which the reviewer selects any number. Without options, the
// reviewer answers with text. The text before the first heading is ignored.
//
// A question can start with a quote: lines that start with ">", followed by
// an optional "Page:" line (PDF documents) and an optional "Context:" line, in
// any order. The quote is the text in the document that the question refers
// to; the context line holds the text around the quote, if the quote occurs
// more than once in the document.

export interface Question {
  // The number of the question, as its heading gives it.
  id: string;
  // The text of the question as Markdown, without the options.
  text: string;
  options: string[];
  // True if the reviewer can select more than one option.
  multiple: boolean;
  // The text in the document that the question refers to, or "".
  quote: string;
  // The text around the quote, if the quote is not unique in the document.
  context?: string;
  // The page of the quote in a PDF document, from 1.
  page?: number;
}

const HEADING = /^##\s+(\S+)\s*$/;
const OPTION = /^\s*[-*+]\s+(\(\s?[xX]?\s?\)|\[\s?[xX]?\s?\])\s+(.*\S)\s*$/;

const CONTEXT = /^Context:\s*/;
const PAGE = /^Page:\s*(\d+)\s*$/;

// Removes the quote, the page line and the context line from the start of
// the lines of a question.
function parseAnchor(lines: string[]): { quote: string; context?: string; page?: number; rest: string[] } {
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const quote: string[] = [];
  while (i < lines.length && lines[i].startsWith(">")) {
    quote.push(lines[i].replace(/^> ?/, ""));
    i++;
  }
  if (quote.length === 0) return { quote: "", rest: lines };
  let context: string | undefined;
  let page: number | undefined;
  for (;;) {
    let j = i;
    while (j < lines.length && !lines[j].trim()) j++;
    const p = j < lines.length ? PAGE.exec(lines[j]) : null;
    if (p && page === undefined) page = Number(p[1]);
    else if (j < lines.length && CONTEXT.test(lines[j]) && context === undefined) {
      context = lines[j].replace(CONTEXT, "").trim();
    } else break;
    i = j + 1;
  }
  return {
    quote: quote.join("\n").trim(),
    ...(context && { context }),
    ...(page && { page }),
    rest: lines.slice(i),
  };
}

function parseQuestion(id: string, all: string[]): Question {
  const { rest: lines, ...anchor } = parseAnchor(all);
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
  return { id, text: lines.slice(0, end).join("\n").trim(), options, multiple, ...anchor };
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
