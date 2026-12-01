// The block of the rendered document that shows a line of the Markdown
// source. Blocks carry `data-source-map="start,end"`: the source lines from
// `start` up to `end` (exclusive), counted from 0.

export interface SourceRange {
  start: number;
  end: number;
}

// Parses a `data-source-map` value, or returns null.
export function parseSourceMap(value: string | null): SourceRange | null {
  const m = value?.match(/^(\d+),(\d+)$/);
  return m ? { start: Number(m[1]), end: Number(m[2]) } : null;
}

// The index of the block for `line` in `ranges` (in document order): the
// smallest block that contains the line, and of equal blocks the last (the
// innermost). A line outside all blocks, for example an empty line, takes the
// last block that starts before it. Returns -1 if there is no such block.
export function blockForLine(ranges: (SourceRange | null)[], line: number): number {
  let best = -1;
  let bestSize = Infinity;
  ranges.forEach((r, i) => {
    if (!r || line < r.start || line >= r.end) return;
    const size = r.end - r.start;
    if (size <= bestSize) {
      best = i;
      bestSize = size;
    }
  });
  if (best >= 0) return best;
  let before = -1;
  let beforeEnd = -1;
  ranges.forEach((r, i) => {
    if (r && r.end <= line && r.end >= beforeEnd) {
      before = i;
      beforeEnd = r.end;
    }
  });
  return before;
}

// The new scroll position of a scroller so that a block shows, or null if the
// block shows in the middle band (from 20 % to 80 % of the height) already.
// The block then starts at a third of the height. `top` and `bottom` are the
// edges of the block relative to the top of the visible area.
export function scrollForBlock(scrollTop: number, height: number, top: number, bottom: number): number | null {
  const inBand = top >= height * 0.2 && Math.min(bottom, top + height * 0.5) <= height * 0.8;
  if (inBand) return null;
  return Math.max(0, scrollTop + top - height / 3);
}
