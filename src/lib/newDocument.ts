// The directory name of a new document: `YYYY-MM-DD_HHMM_<short-name>`.

const MAX_NAME = 40;

// A short kebab-case name from a title: lowercase ASCII letters and digits,
// with `-` between the words. Accents lose their marks, and "ß" becomes
// "ss". An empty result is "document".
export function shortName(title: string): string {
  const name = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cut = name.length > MAX_NAME ? name.slice(0, MAX_NAME).replace(/-[^-]*$/, "") || name.slice(0, MAX_NAME) : name;
  return cut || "document";
}

// The directory name of a new document with `title`, at the local time `now`.
export function documentName(title: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return `${date}_${p(now.getHours())}${p(now.getMinutes())}_${shortName(title)}`;
}
