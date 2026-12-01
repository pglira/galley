import { describe, expect, it } from "vitest";
import { documentName, shortName } from "@/lib/newDocument";

describe("shortName", () => {
  it("makes a kebab-case name", () => {
    expect(shortName("  Cache Design: v2!  ")).toBe("cache-design-v2");
    expect(shortName("Größe der Kachel")).toBe("grosse-der-kachel");
    expect(shortName("???")).toBe("document");
  });

  it("cuts a long name at a word", () => {
    const name = shortName("one two three four five six seven eight nine ten eleven");
    expect(name.length).toBeLessThanOrEqual(40);
    expect(name.endsWith("-")).toBe(false);
    expect(name).toBe("one-two-three-four-five-six-seven-eight");
  });
});

describe("documentName", () => {
  it("starts with the local date and time", () => {
    expect(documentName("Tile cache", new Date(2026, 11, 1, 9, 5))).toBe("2026-12-01_0905_tile-cache");
  });
});
