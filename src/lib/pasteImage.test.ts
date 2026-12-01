import { describe, expect, it } from "vitest";
import { imageFiles, pastedName } from "@/lib/pasteImage";

describe("imageFiles", () => {
  it("returns the local image files of file URIs", () => {
    expect(imageFiles("file:///home/a/My%20Plot.PNG\r\nfile:///tmp/b.svg\n")).toEqual(["/home/a/My Plot.PNG", "/tmp/b.svg"]);
  });

  it("accepts absolute paths", () => {
    expect(imageFiles("/tmp/a.png\n/tmp/b.jpg")).toEqual(["/tmp/a.png", "/tmp/b.jpg"]);
  });

  it("returns nothing if a line is not a local image file", () => {
    expect(imageFiles("file:///tmp/a.png\nfile:///tmp/notes.txt")).toEqual([]);
    expect(imageFiles("/tmp/a.txt")).toEqual([]);
    expect(imageFiles("some text")).toEqual([]);
    expect(imageFiles("")).toEqual([]);
  });
});

describe("pastedName", () => {
  it("names a pasted image by date and time", () => {
    expect(pastedName("image/jpeg", new Date(2026, 0, 2, 3, 4, 5))).toBe("pasted-20260102-030405.jpg");
    expect(pastedName("image/svg+xml", new Date(2026, 0, 2, 3, 4, 5))).toBe("pasted-20260102-030405.svg");
  });
});
