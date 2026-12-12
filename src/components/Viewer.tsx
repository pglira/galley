import * as React from "react";
import { renderMarkdown } from "@/lib/markdown";
import { enhance } from "@/lib/enhance";
import { exportPdf } from "@/lib/print";
import type { PdfOptions } from "@/lib/pdfOptions";
import { handleCopyAsMarkdown } from "@/lib/copyAsMarkdown";
import { useTheme } from "@/lib/theme";
import { usePreferences } from "@/lib/preferences";
import { isRelativePath, resolveRelative } from "@/lib/paths";
import { assetUrl, openUrl } from "@/lib/tauri";
import { diffHtml, REMOVED_SELECTOR } from "@/lib/diff";
import { extendToMath, fragmentText, MATH, MATH_HIDDEN, MATH_INVISIBLE } from "@/lib/math";
import { QUESTION_SELECTOR, wrapQuestion, type QuestionMark } from "@/lib/questionMarks";
import { buildIndex, countQuote, findQuote, quoteContext, unwrapAll, wrapRange, type TextIndex } from "@/lib/textRange";
import type { Annotation } from "@/lib/annotations";
import { headingTarget, KEY_TARGETS, navAction, scrollDistance, SPACE_TARGETS } from "@/lib/navigation";
import { textInRect, trackRegion } from "@/lib/region";
import { DiffGutter } from "@/components/DiffGutter";
import { blockForLine, parseSourceMap, scrollForBlock } from "@/lib/cursorSync";

// The text of the document in a snapshot.
export interface Content {
  source: string;
  // The bytes of a PDF document. The source of a PDF document is empty.
  pdf?: Uint8Array;
  filePath: string;
  // The load generation of the content. Its images load with this version.
  version: number;
}

export interface TextSelection {
  quote: string;
  // The text around the quote, if the quote is not unique in the document.
  context?: string;
  // The page of the quote in a PDF document, starting at 1.
  page?: number;
  rect: DOMRect;
  // True for a selection of only removed text of the diff. It has no quote:
  // the removed text is not part of the snapshot that the annotations are for.
  removed?: boolean;
  // True if Alt was down at the end of the selection: the draft opens at once.
  annotate?: boolean;
}

// A region that the user draws on the document with Ctrl and a drag.
export interface RegionSelection {
  // The rectangle in viewport coordinates.
  rect: DOMRect;
  // The text inside the rectangle.
  context: string;
  // The page of a PDF document under the center of the rectangle.
  page?: number;
}

// An image of the shown document.
export interface DocImage {
  src: string;
  alt: string;
  // The image path as it is written in the document.
  path: string;
  // True for an image that shows only as removed text of the diff.
  removed: boolean;
}

export interface ViewerHandle {
  // Exports the document as it shows (with the diff, if on) as a PDF on white
  // paper. Returns the path of the saved file, or null.
  exportPdf: (name: string, options: PdfOptions) => Promise<string | null>;
}

interface Props {
  content: Content;
  // The reference document of the diff, or null for no diff.
  compare: Content | null;
  // Content hash of each image, keyed by its asset URL.
  imageHashes: Record<string, string>;
  annotations: Annotation[];
  activeAnnotation: number | null;
  onSelection: (sel: TextSelection | null) => void;
  onAnnotationClick: (index: number) => void;
  // The questions of the agent with a quote in the document.
  questionMarks?: QuestionMark[];
  activeQuestion?: string | null;
  onQuestionClick?: (id: string) => void;
  // Receives the numbers of the questions whose quote is not in the
  // document, after each change of the marks.
  onQuestionsDetached?: (ids: string[]) => void;
  // Receives all images of the shown document and the index of the clicked one.
  onImageClick: (images: DocImage[], index: number) => void;
  // Receives a region that the user draws with Ctrl and a drag.
  onRegion: (region: RegionSelection) => void;
  // True if the navigation keys move in the document.
  keyNavigation: boolean;
  articleRef?: React.RefObject<HTMLElement | null>;
  handleRef?: React.Ref<ViewerHandle>;
  onRendered?: () => void;
  // Receives the indexes of the annotations whose quote or image is not in
  // the document, after each change of the marks.
  onDetached?: (indexes: number[]) => void;
  // A line of the Markdown source (from 0): the block of the line shows a
  // mark, and the document scrolls to it if it is not in the middle of the
  // view. Null for no line.
  syncLine?: number | null;
}

const CURSOR_BLOCK = "galley-cursor-block";

const ANNOTATION_SELECTOR = "mark.galley-annotation";
// A formula with a part of the quote of an annotation.
const MATH_MARK = "galley-annotated-math";
const IMAGE_MARK = "galley-annotated-image";
function docImages(root: HTMLElement): { el: HTMLImageElement; image: DocImage }[] {
  return Array.from(root.querySelectorAll("img")).map((el) => ({
    el,
    image: {
      src: el.currentSrc || el.src,
      alt: el.alt,
      path: el.getAttribute("data-src") ?? "",
      removed: el.closest(REMOVED_SELECTOR) != null,
    },
  }));
}

const NO_QUESTIONS: QuestionMark[] = [];

const scrollMemory = new Map<string, number>();

// Text that is the same in the plain and in the diff view of a document, and
// before and after `enhance`.
const ANCHOR_SKIP = `${REMOVED_SELECTOR}, pre, svg, button, .mermaid-block, ${MATH_INVISIBLE}`;

// A character of the newer document and its distance from the top of the
// scroller. The character is an index into the anchor text of the article.
interface ScrollAnchor {
  pos: number;
  offset: number;
}

function charRect(index: TextIndex, i: number): DOMRect {
  const range = document.createRange();
  range.setStart(index.nodes[i], index.offsets[i]);
  range.setEnd(index.nodes[i], index.offsets[i] + 1);
  return range.getBoundingClientRect();
}

// Returns the first character of the anchor text that shows at or below the
// top of the scroller, or null if the scroller is at the top.
function captureAnchor(scroller: HTMLElement, root: HTMLElement): ScrollAnchor | null {
  if (scroller.scrollTop === 0) return null;
  const index = buildIndex(root, { dropWhitespace: true, skip: ANCHOR_SKIP });
  const top = scroller.getBoundingClientRect().top;
  let lo = 0;
  let hi = index.nodes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (charRect(index, mid).bottom > top) hi = mid;
    else lo = mid + 1;
  }
  if (lo === index.nodes.length) return null;
  return { pos: lo, offset: charRect(index, lo).top - top };
}

// Scrolls so that the character of `anchor` is at its distance from the top.
function restoreAnchor(scroller: HTMLElement, root: HTMLElement, anchor: ScrollAnchor) {
  const index = buildIndex(root, { dropWhitespace: true, skip: ANCHOR_SKIP });
  if (anchor.pos >= index.nodes.length) return;
  const top = scroller.getBoundingClientRect().top;
  scroller.scrollTop += charRect(index, anchor.pos).top - top - anchor.offset;
}

function imageResolver(content: Content) {
  return (src: string) => (isRelativePath(src) ? assetUrl(resolveRelative(content.filePath, src), content.version) : src);
}

export function Viewer({
  content,
  compare,
  imageHashes,
  annotations,
  activeAnnotation,
  onSelection,
  onAnnotationClick,
  questionMarks = NO_QUESTIONS,
  activeQuestion = null,
  onQuestionClick,
  onQuestionsDetached,
  onImageClick,
  onRegion,
  keyNavigation,
  articleRef,
  handleRef,
  onRendered,
  onDetached,
  syncLine = null,
}: Props) {
  const internalRef = React.useRef<HTMLElement>(null);
  const ref = (articleRef ?? internalRef) as React.RefObject<HTMLElement | null>;
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const { paper, resolved } = useTheme();
  const { copyAsMarkdown, zoom, paperWidth, docFont } = usePreferences();
  const [renderNonce, setRenderNonce] = React.useState(0);

  // Keep callbacks fresh without making them effect dependencies.
  const callbacks = React.useRef({
    onRendered,
    onSelection,
    onAnnotationClick,
    onQuestionClick,
    onQuestionsDetached,
    onImageClick,
    onRegion,
    onDetached,
  });
  React.useEffect(() => {
    callbacks.current = {
      onRendered,
      onSelection,
      onAnnotationClick,
      onQuestionClick,
      onQuestionsDetached,
      onImageClick,
      onRegion,
      onDetached,
    };
  }, [onRendered, onSelection, onAnnotationClick, onQuestionClick, onQuestionsDetached, onImageClick, onRegion, onDetached]);

  const html = React.useMemo(() => {
    const current = renderMarkdown(content.source, imageResolver(content));
    if (!compare) return current;
    const old = renderMarkdown(compare.source, imageResolver(compare));
    const imageKey = (img: Element) =>
      `${img.getAttribute("data-src") ?? ""}#${imageHashes[img.getAttribute("src") ?? ""] ?? ""}`;
    return diffHtml(current, old, imageKey);
  }, [content, compare, imageHashes]);

  // New HTML for the same document (diff on or off, a reload) keeps the text
  // at the top of the scroller in its place. The anchor is read from the DOM
  // before React replaces the HTML, and applied after the new HTML and again
  // after `enhance`, which changes the height of code blocks and diagrams.
  // A new zoom or paper width keeps the text at the top in its place too; it
  // changes only the layout, so the anchor applies once after the new layout.
  const layout = `${zoom} ${paperWidth}`;
  const shown = React.useRef({ html, filePath: content.filePath, layout });
  const anchor = React.useRef<ScrollAnchor | null>(null);
  // True while `enhance` runs on the shown HTML.
  const enhancing = React.useRef(false);
  if (content.filePath === shown.current.filePath && (html !== shown.current.html || layout !== shown.current.layout)) {
    // An anchor that waits for `enhance` already holds the right position.
    if (scrollerRef.current && ref.current && !(enhancing.current && anchor.current)) {
      anchor.current = captureAnchor(scrollerRef.current, ref.current);
    }
  }
  React.useLayoutEffect(() => {
    if (content.filePath !== shown.current.filePath) anchor.current = null;
    const layoutOnly = html === shown.current.html;
    shown.current = { html, filePath: content.filePath, layout };
    if (anchor.current && scrollerRef.current && ref.current) {
      restoreAnchor(scrollerRef.current, ref.current, anchor.current);
    }
    if (layoutOnly && !enhancing.current) anchor.current = null;
    // `ref` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, layout]);

  // Highlight code and render diagrams after each new HTML. A new paper tone
  // or document font restores the plain HTML first, so that code and
  // diagrams get the colors of the new tone and the new font.
  const renderedStyle = React.useRef(`${resolved} ${docFont}`);
  React.useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (renderedStyle.current !== `${resolved} ${docFont}`) {
      renderedStyle.current = `${resolved} ${docFont}`;
      root.innerHTML = html;
    }
    let cancelled = false;
    enhancing.current = true;
    enhance(root, resolved, () => cancelled).then((done) => {
      if (!done) return;
      enhancing.current = false;
      if (anchor.current && scrollerRef.current) {
        restoreAnchor(scrollerRef.current, root, anchor.current);
        anchor.current = null;
      }
      setRenderNonce((n) => n + 1);
      callbacks.current.onRendered?.();
    });
    return () => {
      cancelled = true;
      enhancing.current = false;
    };
    // `ref` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, resolved, docFont]);

  // Mark the quotes of the annotations and of the questions.
  React.useEffect(() => {
    const root = ref.current;
    if (!root) return;
    unwrapAll(root, QUESTION_SELECTOR);
    unwrapAll(root, ANNOTATION_SELECTOR);
    root.querySelectorAll(`.${MATH_MARK}`).forEach((el) => {
      el.classList.remove(MATH_MARK, "active");
      el.removeAttribute("data-annotation");
    });
    const images = docImages(root).filter((d) => !d.image.removed);
    images.forEach(({ el }) => el.classList.remove(IMAGE_MARK, "active"));
    const detached: number[] = [];
    annotations.forEach((a, i) => {
      if (a.image) {
        // The first image with the path carries the mark.
        const el = images.find((d) => d.image.path === a.image)?.el;
        if (!el) return void detached.push(i);
        el.classList.add(IMAGE_MARK);
        if (i === activeAnnotation) el.classList.add("active");
        return;
      }
      if (!a.quote) return;
      const index = buildIndex(root, { dropWhitespace: true, skip: `${REMOVED_SELECTOR}, svg, ${MATH_HIDDEN}` });
      const range = findQuote(index, a.quote, a.context);
      if (!range) return void detached.push(i);
      const marks = wrapRange(index, range[0], range[1], () => {
        const m = document.createElement("mark");
        m.className = i === activeAnnotation ? "galley-annotation active" : "galley-annotation";
        m.dataset.annotation = String(i);
        return m;
      });
      // A mark in the hidden TeX source of a formula shows on the formula.
      for (const m of marks) {
        const formula = m.closest(MATH_INVISIBLE)?.closest(MATH);
        if (!formula || formula.hasAttribute("data-annotation")) continue;
        formula.classList.add(MATH_MARK);
        if (i === activeAnnotation) formula.classList.add("active");
        formula.setAttribute("data-annotation", String(i));
      }
    });
    callbacks.current.onDetached?.(detached);
    const lost: string[] = [];
    for (const q of questionMarks) {
      const index = buildIndex(root, { dropWhitespace: true, skip: `${REMOVED_SELECTOR}, svg, ${MATH_HIDDEN}` });
      const range = findQuote(index, q.quote, q.context);
      if (!range) lost.push(q.id);
      else wrapQuestion(index, range[0], range[1], q, q.id === activeQuestion);
    }
    callbacks.current.onQuestionsDetached?.(lost);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderNonce, annotations, activeAnnotation, questionMarks, activeQuestion]);

  // Mark the block of the source line `syncLine` with a bar in the margin of
  // the paper, and scroll to the block if it is not in the middle of the view.
  const cursorBarRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const root = ref.current;
    const scroller = scrollerRef.current;
    const bar = cursorBarRef.current;
    if (!root || !scroller || !bar) return;
    root.querySelectorAll(`.${CURSOR_BLOCK}`).forEach((el) => el.classList.remove(CURSOR_BLOCK));
    bar.hidden = true;
    if (syncLine == null) return;
    const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-source-map]"));
    const i = blockForLine(blocks.map((b) => parseSourceMap(b.getAttribute("data-source-map"))), syncLine);
    if (i < 0) return;
    const block = blocks[i];
    block.classList.add(CURSOR_BLOCK);
    const place = () => {
      const paper = bar.parentElement;
      if (!paper) return;
      const base = paper.getBoundingClientRect().top;
      const rect = block.getBoundingClientRect();
      bar.style.top = `${rect.top - base}px`;
      bar.style.height = `${rect.height}px`;
      bar.hidden = false;
    };
    place();
    const view = scroller.getBoundingClientRect();
    const rect = block.getBoundingClientRect();
    const next = scrollForBlock(scroller.scrollTop, scroller.clientHeight, rect.top - view.top, rect.bottom - view.top);
    if (next != null && Math.abs(next - scroller.scrollTop) > 1) scroller.scrollTop = next;
    // Images and diagrams that load later move the block.
    const observer = new ResizeObserver(place);
    observer.observe(root);
    return () => observer.disconnect();
    // `ref` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncLine, renderNonce, html]);

  // Report text selections and clicks on annotation marks.
  React.useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const onMouseUp = (e: MouseEvent) => {
      // Read the selection after the browser updates it.
      setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) return callbacks.current.onSelection(null);
        const range = sel.getRangeAt(0);
        if (!root.contains(range.commonAncestorContainer)) return callbacks.current.onSelection(null);
        const onlyRemoved = () =>
          callbacks.current.onSelection({ quote: "", removed: true, rect: range.getBoundingClientRect() });
        const ancestor = range.commonAncestorContainer;
        const ancestorEl = ancestor instanceof Element ? ancestor : ancestor.parentElement;
        if (ancestorEl?.closest(REMOVED_SELECTOR)) return onlyRemoved();
        // A formula counts as its TeX source, as a whole.
        extendToMath(range);
        const frag = range.cloneContents();
        const removed = frag.querySelectorAll(REMOVED_SELECTOR);
        const asText = removed.length > 0 || frag.querySelector(MATH) != null;
        const raw = asText ? fragmentText(frag, REMOVED_SELECTOR) : sel.toString();
        const quote = raw.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
        if (!quote) return removed.length > 0 ? onlyRemoved() : callbacks.current.onSelection(null);
        const skip = `${REMOVED_SELECTOR}, svg, ${MATH_HIDDEN}`;
        const index = buildIndex(root, { dropWhitespace: true, skip });
        const context = countQuote(index, quote) > 1 ? quoteContext(range, skip) : "";
        callbacks.current.onSelection({
          quote,
          ...(context && { context }),
          rect: range.getBoundingClientRect(),
          ...(e.altKey && { annotate: true }),
        });
      }, 0);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.tagName === "IMG" && !window.getSelection()?.toString()) {
        e.preventDefault();
        const images = docImages(root);
        const index = images.findIndex((d) => d.el === target);
        callbacks.current.onImageClick(images.map((d) => d.image), index);
        return;
      }
      // Links never navigate the webview. Anchors scroll, web and mail links
      // open outside Galley, and all other links do nothing.
      const link = target.closest?.("a[href]") as HTMLAnchorElement | null;
      if (link) {
        e.preventDefault();
        const href = link.getAttribute("href") ?? "";
        if (href.startsWith("#")) {
          const id = decodeURIComponent(href.slice(1));
          root.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start" });
        } else if (/^(https?|mailto):/i.test(href)) {
          openUrl(href).catch(() => {});
        }
        return;
      }
      // The innermost mark gets the click: an annotation on the quote of a
      // question, or a question on the quote of an annotation.
      const mark = (e.target as Element).closest?.(
        `${ANNOTATION_SELECTOR}, .${MATH_MARK}, ${QUESTION_SELECTOR}`
      ) as HTMLElement | null;
      if (mark?.dataset.question) callbacks.current.onQuestionClick?.(mark.dataset.question);
      else if (mark?.dataset.annotation) callbacks.current.onAnnotationClick(Number(mark.dataset.annotation));
    };
    root.addEventListener("mouseup", onMouseUp);
    root.addEventListener("click", onClick);
    // Ctrl and a drag draw a region in the visible part of the document.
    const scroller = scrollerRef.current!;
    const untrackRegion = trackRegion(
      root,
      () => scroller.getBoundingClientRect(),
      (rect) => callbacks.current.onRegion({ rect, context: textInRect(root, rect, `${REMOVED_SELECTOR}, ${MATH_INVISIBLE}`) })
    );
    return () => {
      untrackRegion();
      root.removeEventListener("mouseup", onMouseUp);
      root.removeEventListener("click", onClick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Move in the document with the navigation keys.
  React.useEffect(() => {
    if (!keyNavigation) return;
    const onKey = (e: KeyboardEvent) => {
      const action = navAction(e);
      const scroller = scrollerRef.current;
      const root = ref.current;
      if (!action || e.defaultPrevented || !scroller || !root) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(KEY_TARGETS)) return;
      if (e.key === " " && target?.closest(SPACE_TARGETS)) return;
      e.preventDefault();
      if (action === "top") {
        scroller.scrollTop = 0;
      } else if (action === "bottom") {
        scroller.scrollTop = scroller.scrollHeight;
      } else if (action === "nextHeading" || action === "prevHeading") {
        const viewTop = scroller.getBoundingClientRect().top;
        const headings = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6")).filter(
          (h) => !h.closest(REMOVED_SELECTOR)
        );
        const tops = headings.map((h) => h.getBoundingClientRect().top - viewTop);
        const i = headingTarget(tops, action === "nextHeading" ? 1 : -1);
        if (i >= 0) scroller.scrollTop += tops[i];
      } else {
        const lineHeight = parseFloat(getComputedStyle(root).lineHeight) || 24;
        scroller.scrollTop += scrollDistance(action, scroller.clientHeight, lineHeight);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // `ref` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyNavigation]);

  React.useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = scrollMemory.get(content.filePath) ?? 0;
    const onScroll = () => scrollMemory.set(content.filePath, el.scrollTop);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [content.filePath]);

  // Intercept copy events to write original markdown source to clipboard.
  React.useEffect(() => {
    const root = ref.current;
    if (!root || !copyAsMarkdown || compare) return;
    const onCopy = (e: ClipboardEvent) => handleCopyAsMarkdown(e, root as HTMLElement, content.source);
    root.addEventListener("copy", onCopy);
    return () => root.removeEventListener("copy", onCopy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content.source, copyAsMarkdown, compare]);

  React.useImperativeHandle(handleRef, () => ({ exportPdf: (name, options) => exportPdf(html, name, options) }), [html]);

  // A stable object, so that React sets innerHTML only when the HTML changes.
  // Otherwise each re-render would remove the highlighting and the marks.
  const dangerousHtml = React.useMemo(() => ({ __html: html }), [html]);

  return (
    <div className="flex h-full w-full">
      <div ref={scrollerRef} className="h-full min-w-0 flex-1 overflow-auto px-6">
        <div
          className={`paper paper-${resolved}`}
          style={
            { "--paper": paper, "--doc-zoom": zoom, "--paper-width": `${paperWidth}px` } as React.CSSProperties
          }
        >
          <article ref={ref} className="markdown-body" dangerouslySetInnerHTML={dangerousHtml} />
          <div ref={cursorBarRef} className="galley-cursor-bar" hidden />
        </div>
      </div>
      {compare && <DiffGutter scrollerRef={scrollerRef} rootRef={ref} nonce={renderNonce} />}
    </div>
  );
}
