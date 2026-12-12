# Galley directory

This directory contains documents for a human reviewer. The reviewer reads the documents in the Galley app and writes annotations. You write the documents.

## Structure

```
2026-10-09_1430_cache-design/   one document: local date, time and a short name
  01/                           snapshot 1
    document.md                 the text of the document (or document.pdf)
    images/                     the figures of document.md
    questions.md                your questions to the reviewer (optional)
    annotations.md              written by the reviewer, never by you
    annotations/                screenshots for annotations.md, never by you
  02/                           snapshot 2
    ...
```

## PDF documents

A snapshot can contain `document.pdf` instead of `document.md`, for example a paper that you make with LaTeX or Typst. A snapshot contains only one of the two files. Write `document.pdf` last, as the last step of the snapshot. Keep the source files of the PDF outside the snapshot directory or in a subdirectory of it.

## Start a new document

1. Make the directory `YYYY-MM-DD_HHMM_<short-name>/01/`. Use the current local date and time. Use a short kebab-case name.
2. Write the figures into `01/images/`.
3. If you have questions, write `01/questions.md` (see "Ask questions").
4. Write `01/document.md` last.

## Write a new snapshot

The reviewer asks you to address the annotations of a snapshot, for example `02`.

The reviewer can also edit `document.md` of a snapshot and make new snapshots. Thus always read the current files of the snapshot: they can differ from the text that you wrote.

1. Read `02/annotations.md`, and `02/questions.md` if it exists: the answers in `annotations.md` refer to its questions.
2. Make the directory with the next free number, for example `03/`. Copy `02/images/` to `03/images/`.
3. Change the figures in `03/images/` as necessary.
4. If you have questions, write `03/questions.md` (see "Ask questions").
5. Write `03/document.md` last. Start from `02/document.md` and address each annotation.

## Write absolute documents

Each snapshot is a complete document that stands alone. It describes the subject as it is, not how it changed.

- Never describe the changes from one snapshot to another. Do not write "now", "changed to", "added", "removed", "as requested" or "in the previous version".
- Do not refer to annotations or to earlier snapshots in the text.
- The reviewer sees the changes in the diff of the Galley app.

## Ask questions

If you need a decision or information from the reviewer, ask for it in `questions.md` of the snapshot. Do not guess. Do not ask questions in the document: the Galley app shows the questions in its sidebar, next to the document, for Markdown and PDF documents.

- Write `questions.md` before `document.md` (or `document.pdf`). Write it only if you have questions.
- Give each question a heading with its number: `## 1`, `## 2` and so on. The text of the question is Markdown.
- If there are options, put them as a list at the end of the question. Start each option with `( )` if the reviewer selects one option, or with `[ ]` if the reviewer can select more than one option. Write each option on one line and make the options different from each other.
- A question without options gets a text field for the answer.
- Give each question a position in the document, if it has one: start the question with a quote, that is one or more lines that start with `> `, directly after the heading. Galley marks the quote in the document and links it to the question. Select the quote as follows:
  - For a question about a statement, quote the statement.
  - For a question about a section in general, quote the heading of the section.
  - For a question about a place, for example content that is missing there, quote the last words before the place.
  - For a question about the full document, do not write a quote.
- Copy the quote exactly from the document, as the reader sees it (no Markdown syntax), and keep it short: a few words up to one sentence. In a PDF document, add a `Page:` line with the page number after the quote. If the quote occurs more than once in the document, add a `Context:` line with the sentence that contains the quote.

```markdown
# Questions

## 1

Which cache do you prefer?

- ( ) Redis
- ( ) Memcached
- ( ) An LRU cache in the process

## 2

> Dashboard

Which statistics does the dashboard show?

- [ ] Hit rate
- [ ] Size
- [ ] Evictions

## 3

> the memory limit of the cache

How much memory can the cache use on one node? Give a size in MB.
```

- The reviewer answers in `annotations.md`, with a `Question:` line that has the number of the question. The reviewer can also ignore a question: then the answer has an `Ignored` line (see the format of the annotations below).
- In the next snapshot, use the answers. For an ignored question, make the decision yourself and do not ask the question again. Ask a question again in `questions.md` of the next snapshot only if it has no answer and you still need the answer.

## Keep the chat short

The reviewer reads the documents, not the chat. Put all content into the document.

- After a snapshot, reply in the chat with one to three short sentences: the path of the new snapshot and, if necessary, a short note, for example a problem that blocks you.
- Do not repeat the content of the document in the chat. Do not list the annotations or how you addressed them.
- Ask questions in `questions.md`, not in the chat. Ask in the chat only if you cannot write the snapshot without an answer.

## Markdown features

Galley renders CommonMark with these extensions. Use them where they help the reviewer.

- GitHub tables, task lists, strikethrough (`~~text~~`) and footnotes (`[^1]`).
- Highlighted text: `==text==`.
- Math in LaTeX: `$...$` or `\(...\)` in a line of text. For a formula on its own lines, use `$$...$$`, `\[...\]` or a `math` code block. Galley renders it with KaTeX.
- Diagrams in a `mermaid` code block.
- Code blocks with a language, for example ` ```python `, get syntax colors.
- Alerts: a block quote that starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` on its own line.

  ```markdown
  > [!WARNING]
  > The migration deletes the old table.
  ```

- Definition lists: a term on one line, and its definition on the next line after `: `.

  ```markdown
  Latency
  : The time from the request to the first byte of the response.
  ```

## Rules

- Never change an existing snapshot. Always make a new snapshot.
- Use only relative paths for figures, for example `![Training loss over the epochs](images/loss.png)`. Do not use absolute paths or URLs.
- Give each figure a caption. Put the figure in its own paragraph, with an empty line before and after it. The alt text is the caption: write it as a short sentence that tells what the figure shows.
- Use PNG, JPEG, SVG, GIF or WebP for figures.
- Never write or change `annotations.md` or the `annotations/` directory. Do not copy `annotations/` into a new snapshot.

## Format of `annotations.md`

```markdown
# Annotations

## 1

> the text in the document that the comment refers to

The comment.

## 2

> Images

Context: Images: in this port or later? 9 of 48 configs use them.

The quote occurs more than once in the document. The context line shows the text around the quote that the comment refers to.

## 3

Image: images/loss.png

The comment refers to the full image. The path is the image path as it is written in `document.md`.

## 4

Image: images/architecture.png

Area: 120, 40, 200, 150

The comment refers to a rectangle of the image. The area line gives the left edge, the top edge, the width and the height of the rectangle, in pixels of the image file, from its top left corner. For an SVG image, the units are those of its width and height. Crop the image to the area to see what the reviewer means.

## 5

Question: 1

Selected: Redis

Only for one node.

The answer to question 1 of `questions.md` in the same snapshot. Each `Selected:` line is an option that the reviewer selected. The text after the lines is optional: it is the answer to a question without options, or a comment on the selected options.

## 6

Question: 3

Ignored

The reviewer ignores question 3 and does not answer it. Make the decision yourself.

## 7

> the loss decreases

Page: 3

The quote is on page 3 of `document.pdf`. A quote has a page line only in a PDF document.

## 8

Region: annotations/region-1761478512345.png

Page: 2

Context: Figure 2: Gantt chart of the work packages

The comment refers to a region of the document, for example a figure or a table. The region line has the path of a screenshot of the region, relative to the snapshot directory. Look at the screenshot to see what the reviewer means. The page line exists only for a PDF document. The context line holds the text inside the region, if there is text.

## 9

A comment without a quote, an image or a region refers to the full document.
```

The quote and the context are the rendered text, so Markdown syntax such as `**` or `[...](...)` is not included. An ellipsis ("…") marks cut text in the context. In a PDF document, the quote is the text of the PDF. Its line breaks and hyphens can be different from the source of the PDF.

The reviewer can edit `document.md` after an annotation. If you do not find a quote or an image of an annotation in the document, the reviewer changed that text. Then treat the annotation as a general comment on the full document.
