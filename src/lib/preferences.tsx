import * as React from "react";
import { tauri } from "@/lib/tauri";
import { DOC_FONT_DEFAULT, EDITOR_FONT_DEFAULT, docFont, editorFont } from "@/lib/fonts";
import { PDF_DEFAULTS, normalizePdfOptions, type PdfOptions } from "@/lib/pdfOptions";

export interface Preferences {
  copyAsMarkdown: boolean;
  // Scale of the document text, 1 = 100 %.
  zoom: number;
  // Maximum width of the paper in CSS pixels.
  paperWidth: number;
  sidebarLeftWidth: number;
  sidebarRightWidth: number;
  // Height of the table of contents below the document tree, in CSS pixels.
  contentsHeight: number;
  // The id of the font of the rendered document (`src/lib/fonts.ts`).
  docFont: string;
  // The id of the font of the editor of write mode (`src/lib/fonts.ts`).
  editorFont: string;
  // The font size of the editor of write mode, in CSS pixels.
  editorFontSize: number;
  // True if the preview of write mode follows the cursor of the editor.
  followCursor: boolean;
  // True if Ctrl + wheel and the pinch of a trackpad change the text size.
  wheelZoom: boolean;
  // The options of the PDF export.
  pdf: PdfOptions;
  // The model of the chat with `claude`; empty for the default model.
  chatModel: string;
  // Height of the agent output below the annotations, in CSS pixels.
  chatHeight: number;
}

const STORAGE_KEY = "galley:preferences";

const DEFAULTS: Preferences = {
  copyAsMarkdown: true,
  zoom: 1.0,
  paperWidth: 860,
  sidebarLeftWidth: 256,
  sidebarRightWidth: 300,
  contentsHeight: 300,
  docFont: DOC_FONT_DEFAULT,
  editorFont: EDITOR_FONT_DEFAULT,
  editorFontSize: 14,
  followCursor: true,
  wheelZoom: true,
  pdf: PDF_DEFAULTS,
  chatModel: "",
  chatHeight: 360,
};

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
const ZOOM_STEP = 0.1;

export const PAPER_WIDTH_MIN = 480;
export const PAPER_WIDTH_MAX = 2400;
export const PAPER_WIDTH_DEFAULT = 860;

export const EDITOR_FONT_SIZE_MIN = 10;
export const EDITOR_FONT_SIZE_MAX = 24;
export const EDITOR_FONT_SIZE_DEFAULT = 14;

function clampEditorFontSize(size: number): number {
  return Math.round(Math.min(EDITOR_FONT_SIZE_MAX, Math.max(EDITOR_FONT_SIZE_MIN, size)));
}

export const SIDEBAR_LEFT_MIN = 180;
export const SIDEBAR_LEFT_DEFAULT = 256;
export const SIDEBAR_RIGHT_MIN = 220;
// A sidebar can take all of the window except this width, which stays for the
// document.
export const DOCUMENT_MIN_WIDTH = 320;
export const SIDEBAR_RIGHT_DEFAULT = 300;
export const CHAT_HEIGHT_MIN = 120;
export const CHAT_HEIGHT_MAX = 2000;
export const CHAT_HEIGHT_DEFAULT = 360;
export const CONTENTS_HEIGHT_MIN = 60;
export const CONTENTS_HEIGHT_DEFAULT = 300;

interface Ctx extends Preferences {
  setCopyAsMarkdown: (v: boolean) => void;
  setDocFont: (id: string) => void;
  setEditorFont: (id: string) => void;
  setEditorFontSize: (size: number) => void;
  setFollowCursor: (v: boolean) => void;
  setWheelZoom: (v: boolean) => void;
  setPdf: (options: PdfOptions) => void;
  setChatModel: (model: string) => void;
  setChatHeight: (height: number) => void;
  resetChatHeight: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  setPaperWidth: (width: number) => void;
  setSidebarWidth: (side: "left" | "right", width: number) => void;
  resetSidebarWidth: (side: "left" | "right") => void;
  setContentsHeight: (height: number) => void;
  resetContentsHeight: () => void;
}

const PreferencesContext = React.createContext<Ctx | null>(null);

function load(): Preferences {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const stored = JSON.parse(raw);
    return { ...DEFAULTS, ...stored, pdf: normalizePdfOptions(stored.pdf) };
  } catch {
    return DEFAULTS;
  }
}

function persist(prefs: Preferences) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
}

let backendTimer: ReturnType<typeof setTimeout> | null = null;
function persistToBackend(prefs: Preferences) {
  if (backendTimer) clearTimeout(backendTimer);
  backendTimer = setTimeout(() => {
    tauri.savePreferences({
      zoom: prefs.zoom,
      paper_width: prefs.paperWidth,
      sidebar_left_width: prefs.sidebarLeftWidth,
      sidebar_right_width: prefs.sidebarRightWidth,
      contents_height: prefs.contentsHeight,
      copy_as_markdown: prefs.copyAsMarkdown,
      doc_font: prefs.docFont,
      editor_font: prefs.editorFont,
      editor_font_size: prefs.editorFontSize,
      follow_cursor: prefs.followCursor,
      wheel_zoom: prefs.wheelZoom,
      pdf: prefs.pdf,
      chat_model: prefs.chatModel,
      chat_height: prefs.chatHeight,
    }).catch(() => {});
  }, 300);
}

function clampZoom(z: number): number {
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 10) / 10;
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = React.useState<Preferences>(load);

  // On mount, reconcile with Rust backend (authoritative source).
  React.useEffect(() => {
    tauri.loadPreferences().then((backend) => {
      setPrefs((prev) => {
        const next = { ...prev };
        if (backend.zoom != null) next.zoom = clampZoom(backend.zoom);
        if (backend.paper_width != null) next.paperWidth = backend.paper_width;
        if (backend.sidebar_left_width != null) next.sidebarLeftWidth = backend.sidebar_left_width;
        if (backend.sidebar_right_width != null) next.sidebarRightWidth = backend.sidebar_right_width;
        if (backend.contents_height != null) next.contentsHeight = backend.contents_height;
        if (backend.copy_as_markdown != null) next.copyAsMarkdown = backend.copy_as_markdown;
        if (backend.doc_font != null) next.docFont = backend.doc_font;
        if (backend.editor_font != null) next.editorFont = backend.editor_font;
        if (backend.editor_font_size != null) next.editorFontSize = clampEditorFontSize(backend.editor_font_size);
        if (backend.follow_cursor != null) next.followCursor = backend.follow_cursor;
        if (backend.wheel_zoom != null) next.wheelZoom = backend.wheel_zoom;
        if (backend.pdf != null) next.pdf = normalizePdfOptions(backend.pdf);
        if (backend.chat_model != null) next.chatModel = backend.chat_model;
        if (backend.chat_height != null) next.chatHeight = backend.chat_height;
        persist(next);
        return next;
      });
    }).catch(() => {});
  }, []);

  const update = React.useCallback((fn: (prev: Preferences) => Preferences) => {
    setPrefs((prev) => {
      const next = fn(prev);
      persist(next);
      persistToBackend(next);
      return next;
    });
  }, []);

  const setCopyAsMarkdown = React.useCallback(
    (v: boolean) => update((p) => ({ ...p, copyAsMarkdown: v })),
    [update],
  );

  const setDocFont = React.useCallback(
    (id: string) => update((p) => ({ ...p, docFont: id })),
    [update],
  );

  const setEditorFont = React.useCallback(
    (id: string) => update((p) => ({ ...p, editorFont: id })),
    [update],
  );

  const setEditorFontSize = React.useCallback(
    (size: number) => update((p) => ({ ...p, editorFontSize: clampEditorFontSize(size) })),
    [update],
  );

  const setFollowCursor = React.useCallback(
    (v: boolean) => update((p) => ({ ...p, followCursor: v })),
    [update],
  );

  const setWheelZoom = React.useCallback(
    (v: boolean) => update((p) => ({ ...p, wheelZoom: v })),
    [update],
  );

  const setPdf = React.useCallback(
    (options: PdfOptions) => update((p) => ({ ...p, pdf: normalizePdfOptions(options) })),
    [update],
  );

  const setChatModel = React.useCallback(
    (model: string) => update((p) => ({ ...p, chatModel: model })),
    [update],
  );

  const setChatHeight = React.useCallback(
    (height: number) =>
      update((p) => ({ ...p, chatHeight: Math.round(Math.min(CHAT_HEIGHT_MAX, Math.max(CHAT_HEIGHT_MIN, height))) })),
    [update],
  );

  const resetChatHeight = React.useCallback(
    () => update((p) => ({ ...p, chatHeight: CHAT_HEIGHT_DEFAULT })),
    [update],
  );

  // The document font applies through CSS variables on the root element, so
  // that the viewer and the PDF export use it.
  React.useEffect(() => {
    const font = docFont(prefs.docFont);
    const style = document.documentElement.style;
    style.setProperty("--font-doc", font.family);
    style.setProperty("--doc-font-scale", String(font.scale));
  }, [prefs.docFont]);

  // The editor font of write mode applies through CSS variables on the root
  // element (`src/components/MarkdownEditor.tsx`).
  React.useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--font-editor", editorFont(prefs.editorFont).family);
    style.setProperty("--editor-font-size", `${prefs.editorFontSize}px`);
  }, [prefs.editorFont, prefs.editorFontSize]);

  const zoomIn = React.useCallback(
    () => update((p) => ({ ...p, zoom: clampZoom(p.zoom + ZOOM_STEP) })),
    [update],
  );

  const zoomOut = React.useCallback(
    () => update((p) => ({ ...p, zoom: clampZoom(p.zoom - ZOOM_STEP) })),
    [update],
  );

  const zoomReset = React.useCallback(
    () => update((p) => ({ ...p, zoom: 1.0 })),
    [update],
  );

  const setPaperWidth = React.useCallback(
    (width: number) =>
      update((p) => ({
        ...p,
        paperWidth: Math.round(Math.min(PAPER_WIDTH_MAX, Math.max(PAPER_WIDTH_MIN, width))),
      })),
    [update],
  );

  const setSidebarWidth = React.useCallback(
    (side: "left" | "right", width: number) => {
      const min = side === "left" ? SIDEBAR_LEFT_MIN : SIDEBAR_RIGHT_MIN;
      const max = Math.max(min, window.innerWidth - DOCUMENT_MIN_WIDTH);
      const clamped = Math.round(Math.min(max, Math.max(min, width)));
      const key = side === "left" ? "sidebarLeftWidth" : "sidebarRightWidth";
      update((p) => ({ ...p, [key]: clamped }));
    },
    [update],
  );

  const resetSidebarWidth = React.useCallback(
    (side: "left" | "right") => {
      const key = side === "left" ? "sidebarLeftWidth" : "sidebarRightWidth";
      const def = side === "left" ? SIDEBAR_LEFT_DEFAULT : SIDEBAR_RIGHT_DEFAULT;
      update((p) => ({ ...p, [key]: def }));
    },
    [update],
  );

  // The maximum height depends on the height of the sidebar; the layout limits it.
  const setContentsHeight = React.useCallback(
    (height: number) => update((p) => ({ ...p, contentsHeight: Math.round(Math.max(CONTENTS_HEIGHT_MIN, height)) })),
    [update],
  );

  const resetContentsHeight = React.useCallback(
    () => update((p) => ({ ...p, contentsHeight: CONTENTS_HEIGHT_DEFAULT })),
    [update],
  );

  const value = React.useMemo(
    () => ({
      ...prefs,
      setCopyAsMarkdown,
      setDocFont,
      setEditorFont,
      setEditorFontSize,
      setFollowCursor,
      setWheelZoom,
      setPdf,
      setChatModel,
      setChatHeight,
      resetChatHeight,
      zoomIn,
      zoomOut,
      zoomReset,
      setPaperWidth,
      setSidebarWidth,
      resetSidebarWidth,
      setContentsHeight,
      resetContentsHeight,
    }),
    [
      prefs,
      setCopyAsMarkdown,
      setDocFont,
      setEditorFont,
      setEditorFontSize,
      setFollowCursor,
      setWheelZoom,
      setPdf,
      setChatModel,
      setChatHeight,
      resetChatHeight,
      zoomIn,
      zoomOut,
      zoomReset,
      setPaperWidth,
      setSidebarWidth,
      resetSidebarWidth,
      setContentsHeight,
      resetContentsHeight,
    ],
  );

  return (
    <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
  );
}

export function usePreferences(): Ctx {
  const ctx = React.useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used within PreferencesProvider");
  return ctx;
}
