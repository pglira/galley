import { describe, expect, it } from "vitest";
import { blockForLine, parseSourceMap, scrollForBlock } from "@/lib/cursorSync";

describe("parseSourceMap", () => {
  it("parses start and end", () => {
    expect(parseSourceMap("2,5")).toEqual({ start: 2, end: 5 });
    expect(parseSourceMap(null)).toBeNull();
    expect(parseSourceMap("x")).toBeNull();
  });
});

describe("blockForLine", () => {
  // A heading, a list with two items, a paragraph.
  const ranges = [
    { start: 0, end: 1 },
    { start: 2, end: 4 },
    { start: 2, end: 3 },
    { start: 3, end: 4 },
    null,
    { start: 5, end: 7 },
  ];

  it("takes the smallest block with the line", () => {
    expect(blockForLine(ranges, 0)).toBe(0);
    expect(blockForLine(ranges, 3)).toBe(3);
    expect(blockForLine(ranges, 6)).toBe(5);
  });

  it("takes the block before an empty line", () => {
    expect(blockForLine(ranges, 1)).toBe(0);
    expect(blockForLine(ranges, 4)).toBe(3);
    expect(blockForLine(ranges, 9)).toBe(5);
  });

  it("returns -1 without a block", () => {
    expect(blockForLine([], 3)).toBe(-1);
    expect(blockForLine([{ start: 4, end: 5 }], 1)).toBe(-1);
  });
});

describe("scrollForBlock", () => {
  it("keeps a block in the middle band", () => {
    expect(scrollForBlock(100, 900, 300, 400)).toBeNull();
  });

  it("scrolls a block outside the band to a third of the height", () => {
    expect(scrollForBlock(100, 900, 1200, 1300)).toBe(100 + 1200 - 300);
    expect(scrollForBlock(500, 900, -50, 20)).toBe(500 - 50 - 300);
    expect(scrollForBlock(0, 900, 50, 100)).toBe(0);
  });
});
