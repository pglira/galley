// The annotations of a snapshot, stored as Markdown in `annotations.md`:
//
//   # Annotations
//
//   ## 1
//
//   > quoted text
//
//   Context: the sentence with the quoted text
//
//   The comment.
//
// An annotation of an image has an image line instead of the quote:
//
//   Image: images/loss.png
//
// The path is the image path as it is written in the document. An area line
// can follow, for an annotation of a rectangle of the image: left, top, width
// and height in pixels of the image, from its top left corner:
//
//   Area: 120, 40, 200, 150
//
// The answer to a question of `questions.md` has a question line with the
// number of the question instead of the quote. A selected line follows for
// each option that the reviewer selected, and the comment is the answer
// text:
//
//   Question: 2
//
//   Selected: Redis
//
// An ignored line after the question line marks a question that the
// reviewer does not answer:
//
//   Question: 3
//
//   Ignored
//
// A quote in a PDF document has a page line after the quote, with the number
// of the page (starting at 1) where the quote starts:
//
//   Page: 3
//
// An annotation of a rectangular region of the document has a region line
// instead of the quote, with the path of a screenshot of the region. The
// path is relative to the snapshot directory. A page line and a context line
// can follow: the page of a PDF document, and the text inside the region:
//
//   Region: annotations/region-1761478512345.png
//
//   Page: 4
//
//   Context: the text inside the region
//
// An annotation without a quote, an image or a region refers to the full
// document. The context line is optional: it locates a quote that occurs more
// than once in the document. A comment line that starts with ">", "Context:",
// "Page:", "Region:", "Image:", "Area:", "Question:" or "Selected:", that is
// "Ignored", or that looks like a "## N" heading, gets a Markdown escape
// ("\\"), so that it reads back as comment text.

// A rectangle of an image, in pixels of the image, from its top left corner.
export interface ImageArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Annotation {
  quote: string;
  // The text around the quote, if the quote is not unique in the document.
  context?: string;
  // The page of the quote in a PDF document, starting at 1.
  page?: number;
  // The path of the annotated image, as it is written in the document.
  image?: string;
  // The annotated rectangle of the image. Without it, the annotation refers
  // to the full image.
  area?: ImageArea;
  // The path of the screenshot of an annotated region, relative to the
  // snapshot directory. The context is the text inside the region.
  region?: string;
  // The number of the question in `questions.md` for an answer. The quote of
  // an answer is empty and the comment is the answer text.
  question?: string;
  // The options that the reviewer selected, for an answer.
  selected?: string[];
  // True for a question that the reviewer does not answer.
  ignored?: boolean;
  comment: string;
}

const HEADING = /^##\s+\d+\s*$/;
// A comment line that needs one more backslash, with any backslashes it has.
const ESCAPED = /^\\*(>|Context:|Page:|Region:|Image:|Area:|Question:|Selected:|Ignored\s*$|##\s+\d+\s*$)/;
const CONTEXT = /^Context:\s*/;
const PAGE = /^Page:\s*(\d+)\s*$/;
const REGION = /^Region:\s*/;
const IMAGE = /^Image:\s*/;
const AREA = /^Area:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/;
const QUESTION = /^Question:\s*(\S+)\s*$/;
const SELECTED = /^Selected:\s*/;
const IGNORED = /^Ignored\s*$/;

// The area as it is written in the area line: "x, y, width, height".
export function formatArea(a: ImageArea): string {
  return [a.x, a.y, a.width, a.height].map((n) => Math.round(n)).join(", ");
}

function escapeLine(line: string): string {
  return ESCAPED.test(line) ? `\\${line}` : line;
}

function unescapeLine(line: string): string {
  return line.startsWith("\\") && ESCAPED.test(line) ? line.slice(1) : line;
}

export function parseAnnotations(text: string): Annotation[] {
  const out: Annotation[] = [];
  let lines: string[] | null = null;
  const flush = () => {
    if (!lines) return;
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    const first = lines[i] ?? "";
    let image: string | undefined;
    let area: ImageArea | undefined;
    let question: string | undefined;
    const selected: string[] = [];
    let ignored = false;
    const quote: string[] = [];
    const q = QUESTION.exec(first);
    let region: string | undefined;
    if (REGION.test(first)) {
      region = first.replace(REGION, "").trim();
      i++;
    } else if (IMAGE.test(first)) {
      image = first.replace(IMAGE, "").trim();
      i++;
      let j = i;
      while (j < lines.length && !lines[j].trim()) j++;
      const r = j < lines.length ? AREA.exec(lines[j]) : null;
      if (r) {
        area = { x: Number(r[1]), y: Number(r[2]), width: Number(r[3]), height: Number(r[4]) };
        i = j + 1;
      }
    } else if (q) {
      question = q[1];
      i++;
      // The selected lines and the ignored line follow the question line.
      for (;;) {
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && SELECTED.test(lines[j])) selected.push(lines[j].replace(SELECTED, "").trim());
        else if (j < lines.length && IGNORED.test(lines[j])) ignored = true;
        else break;
        i = j + 1;
      }
    } else {
      while (i < lines.length && lines[i].startsWith(">")) {
        quote.push(lines[i].replace(/^> ?/, ""));
        i++;
      }
    }
    let context: string | undefined;
    let page: number | undefined;
    // The page line and the context line follow the quote, in any order.
    while (quote.length > 0 || region) {
      let j = i;
      while (j < lines.length && !lines[j].trim()) j++;
      const p = j < lines.length ? PAGE.exec(lines[j]) : null;
      if (p && page === undefined) {
        page = Number(p[1]);
      } else if (j < lines.length && CONTEXT.test(lines[j]) && context === undefined) {
        context = lines[j].replace(CONTEXT, "").trim();
      } else {
        break;
      }
      i = j + 1;
    }
    const a: Annotation = { quote: quote.join("\n").trim(), comment: lines.slice(i).map(unescapeLine).join("\n").trim() };
    if (context) a.context = context;
    if (page) a.page = page;
    if (image) a.image = image;
    if (area) a.area = area;
    if (region) a.region = region;
    if (question) a.question = question;
    if (selected.length > 0) a.selected = selected;
    if (ignored) a.ignored = true;
    out.push(a);
  };
  for (const line of text.split(/\r?\n/)) {
    if (HEADING.test(line)) {
      flush();
      lines = [];
    } else if (lines) {
      lines.push(line);
    }
  }
  flush();
  return out;
}

export function serializeAnnotations(list: Annotation[]): string {
  if (list.length === 0) return "";
  const sections = list.map((a, i) => {
    const parts = [`## ${i + 1}`];
    if (a.region) {
      parts.push(`Region: ${a.region}`);
      if (a.page) parts.push(`Page: ${a.page}`);
      const context = a.context?.replace(/\s+/g, " ").trim();
      if (context) parts.push(`Context: ${context}`);
    } else if (a.image) {
      parts.push(`Image: ${a.image}`);
      if (a.area) parts.push(`Area: ${formatArea(a.area)}`);
    } else if (a.question) {
      parts.push(`Question: ${a.question}`);
      for (const option of a.selected ?? []) parts.push(`Selected: ${option.replace(/\s+/g, " ").trim()}`);
      if (a.ignored) parts.push("Ignored");
    } else if (a.quote.trim()) {
      parts.push(
        a.quote
          .trim()
          .split("\n")
          .map((l) => (l.trim() ? `> ${l.trim()}` : ">"))
          .join("\n")
      );
      if (a.page) parts.push(`Page: ${a.page}`);
      const context = a.context?.replace(/\s+/g, " ").trim();
      if (context) parts.push(`Context: ${context}`);
    }
    const comment = a.comment.trim();
    if (comment) parts.push(comment.split("\n").map(escapeLine).join("\n"));
    return parts.join("\n\n");
  });
  return `# Annotations\n\n${sections.join("\n\n")}\n`;
}
