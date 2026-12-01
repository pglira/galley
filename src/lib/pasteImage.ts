// Helpers for an image that the editor of write mode pastes.

// The file extension of an image MIME type.
function imageExtension(type: string): string {
  const sub = type.replace(/^image\//, "").replace(/\+xml$/, "");
  return sub === "jpeg" ? "jpg" : sub;
}

const IMAGE_FILE = /\.(png|jpe?g|gif|svg|webp)$/i;

// The local image files of a list of file URIs or absolute paths, one per
// line; empty if a line is not a local image file.
export function imageFiles(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (lines.length === 0) return [];
  const paths = lines.map((l) => {
    if (l.startsWith("/")) return IMAGE_FILE.test(l) ? l : null;
    if (!l.startsWith("file://")) return null;
    try {
      const path = decodeURIComponent(new URL(l).pathname);
      return IMAGE_FILE.test(path) ? path : null;
    } catch {
      return null;
    }
  });
  return paths.every((p) => p != null) ? (paths as string[]) : [];
}

// The file name of a pasted image: `pasted-YYYYMMDD-HHMMSS.<ext>`.
export function pastedName(type: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `pasted-${date}-${time}.${imageExtension(type)}`;
}
