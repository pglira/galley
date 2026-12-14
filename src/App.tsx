import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ask, open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MessageSquarePlus } from "lucide-react";
import { ThemeProvider } from "@/lib/theme";
import { PreferencesProvider, usePreferences } from "@/lib/preferences";
import { ResizeHandle } from "@/components/ResizeHandle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { DocumentTree, documentLabel, type Selection } from "@/components/DocumentTree";
import { Toolbar } from "@/components/Toolbar";
import { PdfViewer } from "@/components/PdfViewer";
import { Viewer, type Content, type DocImage, type RegionSelection, type TextSelection, type ViewerHandle } from "@/components/Viewer";
import { DocSearch } from "@/components/DocSearch";
import { AnnotationsPanel, type Draft } from "@/components/AnnotationsPanel";
import { ImageViewer, type ImageNote } from "@/components/ImageViewer";
import { StartScreen } from "@/components/StartScreen";
import { RulesEditor } from "@/components/RulesEditor";
import { PdfExportDialog } from "@/components/PdfExportDialog";
import type { PdfOptions } from "@/lib/pdfOptions";
import { SearchBox, SearchResults } from "@/components/SearchPanel";
import { TableOfContents } from "@/components/TableOfContents";
import { TabBar } from "@/components/TabBar";
import { ChatPanel } from "@/components/ChatPanel";
import { NewDocumentDialog } from "@/components/NewDocumentDialog";
import { WritePane } from "@/components/WritePane";
import { UnsavedDialog } from "@/components/UnsavedDialog";
import { useChats } from "@/lib/useChats";
import { NEW_TASK, newNames } from "@/lib/chat";
import { documentName } from "@/lib/newDocument";
import { tauri, assetUrl, type Galley, type Document, type SearchHit, type Snapshot } from "@/lib/tauri";
import { parseAnnotations, serializeAnnotations, type Annotation, type ImageArea } from "@/lib/annotations";
import { parseQuestions, type Question } from "@/lib/questions";
import type { QuestionMark } from "@/lib/questionMarks";
import { buildPrompt, copyText } from "@/lib/prompt";
import { renderMarkdown } from "@/lib/markdown";
import { dirLabels, isRelativePath, resolveRelative } from "@/lib/paths";
import { cn } from "@/lib/utils";
import { nextPaint, regionImageName } from "@/lib/region";

const POLL_MS = 2000;
// The delay from the last change in the editor to the update of the preview.
const PREVIEW_MS = 250;
const EDITOR_MIN = 240;

// The text of the editor in write mode, for the document `filePath`. `base`
// is the text of the file on disk that the editor starts from.
interface Edit {
  filePath: string;
  base: string;
  text: string;
}

function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return `${dir}${sep}${name}`;
}

const isPdf = (s: Snapshot) => s.document.endsWith(".pdf");

// Loads the document of a snapshot: the text of a Markdown document, or the
// bytes of a PDF document.
async function loadContent(root: string, snapshot: Snapshot, version: number): Promise<Content> {
  const filePath = joinPath(snapshot.path, snapshot.document);
  if (isPdf(snapshot)) return { source: "", pdf: await tauri.readBinary(root, filePath), filePath, version };
  return { source: await tauri.readFile(root, filePath), filePath, version };
}

// Absolute paths of the local images of the content of a snapshot.
function imagePaths(content: Content): string[] {
  const out: string[] = [];
  renderMarkdown(content.source, (src) => {
    if (isRelativePath(src)) out.push(resolveRelative(content.filePath, src));
    return src;
  });
  return out;
}

interface GalleyViewProps {
  // The galley as `open_dir` returns it. Its `path` identifies the galley.
  initial: Galley;
  // The name of the galley, as its tab shows it.
  name: string;
  // Only the galley of the shown tab polls its directory and handles keys.
  shown: boolean;
  onOpenDir: () => void;
  // Reports if a chat of the galley runs a turn.
  onBusy: (busy: boolean) => void;
  // Reports if the editor of write mode has unsaved changes.
  onDirty: (dirty: boolean) => void;
}

// The tree, the document and the annotations of one galley directory.
function GalleyView({ initial, name, shown, onOpenDir, onBusy, onDirty }: GalleyViewProps) {
  const root = initial.path;
  const [galley, setGalley] = useState<Galley>(initial);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [diffOn, setDiffOn] = useState(false);
  // The diff of PDF documents shows the reference pages next to the pages.
  const [sideBySide, setSideBySide] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [compareContent, setCompareContent] = useState<Content | null>(null);
  const [imageHashes, setImageHashes] = useState<Record<string, string>>({});
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  // The questions of `questions.md` and the answers of the reviewer to them.
  // The answers are part of `annotations.md`, after the annotations.
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Annotation[]>([]);
  const [active, setActive] = useState<number | null>(null);
  // The question whose card and mark are highlighted, or null.
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);
  // The numbers of the questions whose quote is not in the document.
  const [lostQuestions, setLostQuestions] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  // The visibility of the document tree (left) and of the annotations panel (right).
  const [sidebars, setSidebars] = useState({ left: true, right: true });
  const [textSel, setTextSel] = useState<TextSelection | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findLine, setFindLine] = useState<number | null>(null);
  const [allQuery, setAllQuery] = useState("");
  const allInputRef = useRef<HTMLInputElement>(null);
  const [contentNonce, setContentNonce] = useState(0);
  // Increments on each manual reload; the snapshot files load again.
  const [reloadNonce, setReloadNonce] = useState(0);
  const [gallery, setGallery] = useState<{ images: DocImage[]; index: number } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  const viewerRef = useRef<ViewerHandle>(null);
  const exportPdfRef = useRef<(() => void) | null>(null);
  const copyPromptRef = useRef<(() => void) | null>(null);
  const annotateRef = useRef<(() => void) | null>(null);
  const addGeneralRef = useRef<(() => void) | null>(null);
  const sendPromptRef = useRef<(() => void) | null>(null);
  const toggleChatRef = useRef<(() => void) | null>(null);
  const toggleDiffRef = useRef<(() => void) | null>(null);
  const galleyJson = useRef(JSON.stringify(initial));
  const {
    sidebarLeftWidth,
    sidebarRightWidth,
    setSidebarWidth,
    resetSidebarWidth,
    pdf,
    setPdf,
    chatModel,
    setChatModel,
    chatHeight,
    setChatHeight,
    resetChatHeight,
    followCursor,
  } = usePreferences();
  const [chatOpen, setChatOpenState] = useState(false);
  // The output of the agent is part of the right sidebar, which shows with it.
  const setChatOpen = useCallback((open: boolean) => {
    setChatOpenState(open);
    if (open) setSidebars((s) => (s.right ? s : { ...s, right: true }));
  }, []);
  // The chat panel shows the chat of the selected document, or of a new task.
  const [chatTarget, setChatTarget] = useState<"doc" | "new">("doc");
  const [newDocOpen, setNewDocOpen] = useState(false);
  // Write mode shows the Markdown source in an editor next to the preview.
  const [writeMode, setWriteMode] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null);
  const editRef = useRef(edit);
  editRef.current = edit;
  const dirty = edit != null && edit.text !== edit.base;
  // The text that the preview shows, some time after the last change.
  const [preview, setPreview] = useState<{ filePath: string; text: string } | null>(null);
  const [editorWidth, setEditorWidth] = useState<number | null>(null);
  // The line of the cursor of the editor (from 0), which the preview follows.
  const [cursorLine, setCursorLine] = useState<number | null>(null);
  // The action that waits for a decision about the unsaved changes.
  const [pending, setPending] = useState<(() => void) | null>(null);
  const saveRef = useRef<(() => void) | null>(null);
  // The annotations whose quote or image is not in the shown document.
  const [detached, setDetached] = useState<Set<number>>(new Set());
  // The annotation that the next text selection attaches to.
  const [attaching, setAttaching] = useState<number | null>(null);
  const attachingRef = useRef(attaching);
  attachingRef.current = attaching;
  const toggleModeRef = useRef<(() => void) | null>(null);

  const doc: Document | null = galley?.documents.find((r) => r.name === selection?.document) ?? null;
  const snapshot = doc?.snapshots.find((s) => s.name === selection?.snapshot) ?? null;
  // The diff compares documents of the same kind: Markdown or PDF.
  const references = useMemo(
    () =>
      snapshot
        ? (doc?.snapshots ?? []).filter((s) => s.name !== snapshot.name && isPdf(s) === isPdf(snapshot)).map((s) => s.name)
        : [],
    [doc, snapshot]
  );

  const applyGalley = useCallback((g: Galley) => {
    const json = JSON.stringify(g);
    if (json === galleyJson.current) return;
    galleyJson.current = json;
    setGalley(g);
  }, []);

  // The end of a turn scans the directory at once, also in a hidden tab, so
  // that new documents and snapshots show.
  const chats = useChats(root, () => {
    tauri.scanDir(root).then(applyGalley).catch(() => {});
  });
  const chatKey = chatTarget === "new" || !doc ? NEW_TASK : doc.name;
  const busyDocs = useMemo(
    () => new Set(Object.entries(chats.chats).filter(([, c]) => c.busy).map(([k]) => k)),
    [chats.chats]
  );
  const anyBusy = busyDocs.size > 0;
  useEffect(() => onBusy(anyBusy), [anyBusy, onBusy]);
  useEffect(() => () => onBusy(false), [onBusy]);

  useEffect(() => {
    if (chatOpen) chats.load(chatKey);
  }, [chatOpen, chatKey, chats.chats[chatKey]?.session]); // eslint-disable-line react-hooks/exhaustive-deps

  // The documents when the chat of the new task sends its first message. A
  // new document after that gets the chat and shows.
  const newTaskKnown = useRef<string[] | null>(null);
  useEffect(() => {
    const known = newTaskKnown.current;
    if (!known || !chats.chats[NEW_TASK]) return;
    const fresh = newNames(known, galley.documents.map((d) => d.name)).find((n) => !chats.chats[n]);
    const d = galley.documents.find((x) => x.name === fresh);
    if (!d || d.snapshots.length === 0) return;
    newTaskKnown.current = null;
    chats.bind(d.name);
    setSelection({ document: d.name, snapshot: d.snapshots[d.snapshots.length - 1].name });
    setChatTarget("doc");
  }, [galley, chats.chats]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new snapshot of the shown document shows at once if the chat of the
  // document sent a message.
  const snapshotCounts = useRef<Record<string, number>>({});
  useEffect(() => {
    const counts = snapshotCounts.current;
    for (const d of galley.documents) {
      const before = counts[d.name];
      counts[d.name] = d.snapshots.length;
      if (before === undefined || d.snapshots.length <= before) continue;
      // Unsaved changes keep the snapshot.
      const e = editRef.current;
      if (d.name === selection?.document && chats.chats[d.name]?.follow && !(e && e.text !== e.base)) {
        setSelection({ document: d.name, snapshot: d.snapshots[d.snapshots.length - 1].name });
      }
    }
  }, [galley]); // eslint-disable-line react-hooks/exhaustive-deps

  // Starts the agent with the initial prompt of a new document, in a new
  // session, and shows its output.
  const startNewDocument = (prompt: string) => {
    if (chats.chats[NEW_TASK]?.busy) return;
    if (dirty) setPending(() => () => runNewDocument(prompt));
    else runNewDocument(prompt);
  };

  const runNewDocument = (prompt: string) => {
    chats.reset(NEW_TASK);
    newTaskKnown.current = null;
    sendChat(NEW_TASK, prompt);
    setSelection(null);
    setChatTarget("new");
    setChatOpen(true);
  };

  // Makes a document with the first snapshot and the heading `title`, shows
  // it and starts write mode.
  const createDocument = (title: string) =>
    guard(async () => {
      try {
        const name = documentName(title);
        await tauri.createDocument(root, name, title);
        applyGalley(await tauri.scanDir(root));
        setSelection({ document: name, snapshot: "01" });
        setChatTarget("doc");
        setWriteMode(true);
      } catch (e) {
        setError(String(e));
      }
    });

  const sendChat = (key: string, text: string) => {
    if (key === NEW_TASK && !chats.chats[NEW_TASK]) newTaskKnown.current = galley.documents.map((d) => d.name);
    chats.send(key, text, chatModel);
  };

  // Poll the directory while the tab shows, and scan it at once when the tab
  // shows again. Polling works on all file systems, also on network mounts
  // and container volumes that do not report file events.
  useEffect(() => {
    if (!shown) return;
    const scan = () => tauri.scanDir(root).then(applyGalley).catch(() => {});
    scan();
    const id = setInterval(scan, POLL_MS);
    return () => clearInterval(id);
  }, [shown, root, applyGalley]);

  // Keep the selection valid: default to the last snapshot of the newest
  // document. The new task has no selection: its document has no snapshot yet.
  useEffect(() => {
    if (chatTarget === "new") return;
    const r = galley.documents.find((x) => x.name === selection?.document) ?? galley.documents[0];
    if (!r) {
      if (selection) setSelection(null);
      return;
    }
    const s = r.snapshots.find((x) => x.name === selection?.snapshot) ?? r.snapshots[r.snapshots.length - 1];
    if (r.name !== selection?.document || s.name !== selection?.snapshot) {
      setSelection({ document: r.name, snapshot: s.name });
    }
  }, [galley, selection, chatTarget]);

  // Load the content of the selected snapshot, and reload it when it changes.
  useEffect(() => {
    if (!snapshot) {
      setContent(null);
      return;
    }
    // Ignore responses that arrive after the selection changes.
    let cancelled = false;
    loadContent(root, snapshot, reloadNonce)
      .then((c) => !cancelled && setContent(c))
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [snapshot?.path, snapshot?.document, snapshot?.document_modified, reloadNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // The editor follows the document on disk while it has no unsaved changes.
  // A change on disk under unsaved changes keeps the changes; a save
  // replaces the file.
  useEffect(() => {
    if (!content || content.pdf) {
      setEdit(null);
      return;
    }
    const e = editRef.current;
    const src = content.source;
    if (!e || e.filePath !== content.filePath || e.text === e.base) {
      setEdit({ filePath: content.filePath, base: src, text: src });
    } else if (src !== e.base) {
      setEdit({ ...e, base: src });
      setNotice("document.md changed on disk. Save replaces it with the text of the editor.");
    }
  }, [content]);

  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // The annotations of the previous snapshot never apply to a new selection.
  useEffect(() => {
    setAnnotations([]);
    setAnswers([]);
    setQuestions([]);
  }, [snapshot?.path]);

  // A new list of annotations or a PDF document ends the wait for a selection.
  useEffect(() => {
    setAttaching(null);
    if (content?.pdf) setDetached(new Set());
  }, [annotations, content?.pdf]);

  const onQuestionsDetached = useCallback((ids: string[]) => {
    setLostQuestions((prev) => (prev.size === ids.length && ids.every((i) => prev.has(i)) ? prev : new Set(ids)));
  }, []);

  // The questions with a quote, as the viewers mark them.
  const questionMarks = useMemo<QuestionMark[]>(
    () =>
      questions
        .filter((q) => q.quote)
        .map((q) => {
          const answer = answers.find((a) => a.question === q.id);
          return {
            id: q.id,
            quote: q.quote,
            ...(q.context && { context: q.context }),
            ...(q.page && { page: q.page }),
            state: !answer ? "open" : answer.ignored ? "ignored" : "answered",
          };
        }),
    [questions, answers]
  );

  const onDetached = useCallback((indexes: number[]) => {
    setDetached((prev) =>
      prev.size === indexes.length && indexes.every((i) => prev.has(i)) ? prev : new Set(indexes)
    );
  }, []);

  // Load the annotations of the selected snapshot.
  useEffect(() => {
    if (!snapshot) {
      setAnnotations([]);
      setAnswers([]);
      return;
    }
    let cancelled = false;
    tauri
      .readAnnotations(root, snapshot.path)
      .then((text) => {
        if (cancelled) return;
        const list = parseAnnotations(text);
        setAnnotations(list.filter((a) => !a.question));
        setAnswers(list.filter((a) => a.question));
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [snapshot?.path, snapshot?.annotations_modified, reloadNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the questions of the selected snapshot.
  useEffect(() => {
    if (!snapshot || snapshot.questions_modified == null) {
      setQuestions([]);
      return;
    }
    let cancelled = false;
    tauri
      .readFile(root, joinPath(snapshot.path, "questions.md"))
      .then((text) => !cancelled && setQuestions(parseQuestions(text)))
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [snapshot?.path, snapshot?.questions_modified, reloadNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new snapshot starts with no draft, and diffs against its predecessor.
  useEffect(() => {
    setDraft(null);
    setActive(null);
    setActiveQuestion(null);
    setLostQuestions(new Set());
    setTextSel(null);
    if (!doc || !snapshot) return;
    const idx = doc.snapshots.findIndex((s) => s.name === snapshot.name);
    const prev = [doc.snapshots[idx - 1], doc.snapshots[idx + 1]].find((s) => s && isPdf(s) === isPdf(snapshot));
    setReference(prev?.name ?? null);
  }, [doc?.name, snapshot?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the content of the reference snapshot of the diff.
  const refSnapshot = doc?.snapshots.find((s) => s.name === reference) ?? null;
  useEffect(() => {
    if (!diffOn || !refSnapshot) {
      setCompareContent(null);
      return;
    }
    let cancelled = false;
    loadContent(root, refSnapshot, reloadNonce)
      .then((c) => !cancelled && setCompareContent(c))
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [diffOn, refSnapshot?.path, refSnapshot?.document_modified, reloadNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hash the images of both documents, so the diff detects changed images.
  useEffect(() => {
    if (!content || !compareContent) return;
    const urls = [content, compareContent].flatMap((d) => imagePaths(d).map((p) => ({ p, url: assetUrl(p, d.version) })));
    if (urls.length === 0) return;
    let cancelled = false;
    tauri
      .hashFiles(root, urls.map((u) => u.p))
      .then((hashes) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        urls.forEach((u, i) => {
          const h = hashes[i];
          if (h) map[u.url] = h;
        });
        setImageHashes(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [content, compareContent]);

  // Writes the annotations and the answers to `annotations.md`.
  const saveAll = useCallback(
    async (list: Annotation[], answerList: Annotation[]) => {
      if (!snapshot) return;
      setAnnotations(list);
      setAnswers(answerList);
      try {
        await tauri.writeAnnotations(root, snapshot.path, serializeAnnotations([...list, ...answerList]));
      } catch (e) {
        setError(String(e));
      }
    },
    [root, snapshot]
  );
  const saveAnnotations = (list: Annotation[]) => saveAll(list, answers);

  // Sets the answer to the question `id`, or removes it for null. The
  // answers keep the order of the questions.
  const onAnswer = (id: string, answer: Annotation | null) => {
    const others = answers.filter((a) => a.question !== id);
    const list = answer ? [...others, answer] : others;
    const order = (a: Annotation) => {
      const i = questions.findIndex((q) => q.id === a.question);
      return i < 0 ? questions.length : i;
    };
    saveAll(annotations, list.sort((a, b) => order(a) - order(b)));
  };

  const onSaveDraft = async (d: Draft) => {
    // A new region writes its screenshot first, so that the annotation never
    // refers to a missing file.
    if (d.png && d.region && snapshot) {
      try {
        await tauri.writeRegionImage(root, snapshot.path, d.region.replace(/^.*\//, ""), d.png);
      } catch (e) {
        setError(String(e));
        return;
      }
    }
    const entry: Annotation = { quote: d.quote, comment: d.comment.trim() };
    if (d.context) entry.context = d.context;
    if (d.page) entry.page = d.page;
    if (d.region) entry.region = d.region;
    if (d.image) entry.image = d.image;
    if (d.image && d.area) entry.area = d.area;
    const list = d.index == null ? [...annotations, entry] : annotations.map((a, i) => (i === d.index ? entry : a));
    saveAnnotations(list);
    setActive(d.index ?? list.length - 1);
    setDraft(null);
  };

  const onDelete = (index: number) => {
    saveAnnotations(annotations.filter((_, i) => i !== index));
    setActive(null);
  };

  // Takes a screenshot of a region without the marks of the annotations and
  // opens a draft for it.
  const onRegion = async (sel: RegionSelection) => {
    if (!snapshot) return;
    setTextSel(null);
    document.body.classList.add("galley-capture");
    try {
      await nextPaint();
      const { x, y, width, height } = sel.rect;
      const png = await tauri.captureRegion({ x, y, width, height });
      setDraft({
        index: null,
        quote: "",
        region: `annotations/${regionImageName()}`,
        png,
        ...(sel.page && { page: sel.page }),
        ...(sel.context && { context: sel.context }),
        comment: "",
      });
    } catch (e) {
      setError(`Screenshot failed: ${e}`);
    } finally {
      document.body.classList.remove("galley-capture");
    }
  };

  // Write mode applies only to a Markdown document.
  const writeOn = writeMode && content != null && !content.pdf && edit != null && edit.filePath === content.filePath;

  useEffect(() => {
    if (!writeOn || !edit) return;
    const next = { filePath: edit.filePath, text: edit.text };
    const id = setTimeout(() => setPreview(next), PREVIEW_MS);
    return () => clearTimeout(id);
  }, [writeOn, edit?.filePath, edit?.text]); // eslint-disable-line react-hooks/exhaustive-deps

  // The content that the viewer shows: in write mode, the text of the editor.
  const shownContent = useMemo(() => {
    if (!content || !writeOn || !preview || preview.filePath !== content.filePath || preview.text === content.source) {
      return content;
    }
    return { ...content, source: preview.text };
  }, [content, writeOn, preview]);

  // Writes the text of the editor to document.md. Returns false on an error.
  const save = useCallback(async (): Promise<boolean> => {
    const e = editRef.current;
    if (!snapshot || !e || e.text === e.base) return true;
    if (e.filePath !== joinPath(snapshot.path, snapshot.document)) return false;
    try {
      await tauri.writeDocument(root, snapshot.path, e.text);
      setEdit((cur) => (cur && cur.filePath === e.filePath ? { ...cur, base: e.text } : cur));
      tauri.scanDir(root).then(applyGalley).catch(() => {});
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    }
  }, [root, snapshot, applyGalley]);
  saveRef.current = writeOn ? () => void save() : null;

  // Runs `action` at once, or after a decision about the unsaved changes.
  const guard = (action: () => void) => {
    if (dirty) setPending(() => action);
    else action();
  };

  const onPendingSave = async () => {
    const action = pending;
    setPending(null);
    if (action && (await save())) action();
  };

  const onPendingDiscard = () => {
    const action = pending;
    setPending(null);
    setEdit((e) => (e ? { ...e, text: e.base } : e));
    action?.();
  };

  const setWrite = (write: boolean) => (write ? setWriteMode(true) : guard(() => setWriteMode(false)));
  toggleModeRef.current = content && !content.pdf ? () => setWrite(!writeMode) : null;

  // Copies a snapshot without its annotations to the next number and shows it.
  const onNewSnapshot = (d: Document, from: Snapshot) =>
    guard(async () => {
      try {
        const name = await tauri.newSnapshot(root, from.path);
        applyGalley(await tauri.scanDir(root));
        setSelection({ document: d.name, snapshot: name });
        setChatTarget("doc");
        setNotice(`Made snapshot ${name} from snapshot ${from.name}.`);
      } catch (e) {
        setError(String(e));
      }
    });

  const activate = (index: number) => {
    setActive(index);
    const image = annotations[index]?.image;
    const region = annotations[index]?.region;
    const page = annotations[index]?.page;
    const target = region
      ? page
        ? articleRef.current?.querySelector(`.pdf-page[data-page="${page}"]`)
        : null
      : image
      ? Array.from(articleRef.current?.querySelectorAll("img.galley-annotated-image") ?? []).find(
          (el) => el.getAttribute("data-src") === image
        )
      : articleRef.current?.querySelector(
          `mark.galley-annotation[data-annotation="${index}"], .galley-annotated-math[data-annotation="${index}"]`
        );
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  // Highlights the question `id` and scrolls the document to its quote.
  const activateQuestion = (id: string) => {
    setActiveQuestion(id);
    articleRef.current
      ?.querySelector(`mark.galley-question[data-question="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  // The annotations of the image that the image viewer shows.
  const shownImage = gallery ? gallery.images[gallery.index] : null;
  const imageNotes: ImageNote[] = shownImage
    ? annotations.flatMap((a, i) =>
        a.image && a.image === shownImage.path ? [{ number: i + 1, comment: a.comment, ...(a.area && { area: a.area }) }] : []
      )
    : [];
  const commentOnImage =
    snapshot && shownImage && shownImage.path && !shownImage.removed
      ? (comment: string, area?: ImageArea) => {
          const list = [...annotations, { quote: "", image: shownImage.path, ...(area && { area }), comment }];
          saveAnnotations(list);
          setActive(list.length - 1);
        }
      : null;

  // The URL of an image path of the shown document.
  const imageUrl = (path: string) =>
    content && isRelativePath(path) ? assetUrl(resolveRelative(content.filePath, path), content.version) : path;

  const onDeleteDocument = async (r: Document) => {
    try {
      await tauri.deleteDocument(root, r.path);
      applyGalley(await tauri.scanDir(root));
    } catch (e) {
      setError(String(e));
    }
  };

  const onDeleteSnapshots = async (r: Document, names: string[]) => {
    try {
      await tauri.deleteSnapshots(root, r.path, names);
      applyGalley(await tauri.scanDir(root));
    } catch (e) {
      setError(String(e));
    }
  };

  // Shows a search hit: selects its snapshot and, for a hit in the document,
  // finds the query in the document.
  const onOpenHit = (hit: SearchHit) =>
    guard(() => {
      setSelection({ document: hit.document, snapshot: hit.snapshot });
      setChatTarget("doc");
      if (hit.file === "document.md") {
        setFindQuery(allQuery.trim());
        setFindLine(hit.line - 1);
        setSearchOpen(true);
      }
    });

  // Loads the directory, the selected snapshot, its annotations, its images
  // and the reference of the diff again.
  const reload = useCallback(() => {
    setReloadNonce((n) => n + 1);
    tauri.scanDir(root).then(applyGalley).catch((e) => setError(String(e)));
  }, [root, applyGalley]);

  const onInitRules = async () => {
    try {
      await tauri.initRules(root);
      applyGalley(await tauri.scanDir(root));
    } catch (e) {
      setError(String(e));
    }
  };

  // Hide the "Annotate" button when the document scrolls.
  useEffect(() => {
    if (!textSel) return;
    const hide = () => setTextSel(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [textSel]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, [notice]);

  // Keyboard shortcuts of the galley in the shown tab.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      // The editor of write mode keeps its own keys for search, the next
      // occurrence and the focus of Tab.
      const inEditor = e.target instanceof Element && e.target.closest(".cm-editor") != null;
      if (inEditor && meta && !e.shiftKey && (k === "f" || k === "d" || k === "m")) return;
      if (e.key === "Escape" && attachingRef.current != null) {
        e.preventDefault();
        setAttaching(null);
      } else if (meta && !e.shiftKey && k === "s") {
        e.preventDefault();
        saveRef.current?.();
      } else if (meta && !e.shiftKey && k === "e") {
        e.preventDefault();
        toggleModeRef.current?.();
      } else if (e.key === "F5") {
        e.preventDefault();
        reload();
      } else if (meta && e.code === "Digit1") {
        // The physical key, so that the shortcut works on every keyboard layout.
        e.preventDefault();
        setSidebars((s) => ({ ...s, left: !s.left }));
      } else if (meta && e.code === "Digit2") {
        e.preventDefault();
        setSidebars((s) => ({ ...s, right: !s.right }));
      } else if (meta && k === "d") {
        e.preventDefault();
        toggleDiffRef.current?.();
      } else if (meta && e.shiftKey && k === "f") {
        e.preventDefault();
        setSidebars((s) => ({ ...s, left: true }));
        // The search field is focusable only after the tree shows again.
        requestAnimationFrame(() => {
          allInputRef.current?.focus();
          allInputRef.current?.select();
        });
      } else if (meta && k === "f") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (meta && e.shiftKey && k === "m") {
        e.preventDefault();
        addGeneralRef.current?.();
      } else if (meta && k === "m") {
        e.preventDefault();
        annotateRef.current?.();
      } else if (meta && e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        sendPromptRef.current?.();
      } else if (meta && k === "j") {
        e.preventDefault();
        toggleChatRef.current?.();
      } else if (meta && e.shiftKey && k === "c") {
        e.preventDefault();
        copyPromptRef.current?.();
      } else if (meta && k === "p") {
        e.preventDefault();
        exportPdfRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, reload]);

  const compare = diffOn && compareContent && !!content?.pdf === !!compareContent.pdf ? compareContent : null;
  const title = doc && snapshot
    ? `${documentLabel(doc.name).title} · Snapshot ${snapshot.name}${compare ? ` · changes since snapshot ${reference}` : ""}`
    : galley.path;

  // The PDF title is also the default file name, for example
  // "2026-10-09_1430_cache-design_04" or "..._04_changes-since-03".
  const runExportPdf = (options: PdfOptions) => {
    setPdfOpen(false);
    setPdf(options);
    if (!doc || !snapshot) return;
    const name = `${doc.name}_${snapshot.name}${compare ? `_changes-since-${reference}` : ""}`;
    viewerRef.current
      ?.exportPdf(name, options)
      .then((path) => path && setNotice(`Saved ${path}`))
      .catch((e) => setError(String(e)));
  };
  // Opens the options of the PDF export; the export starts from there.
  // A PDF document is a PDF file already.
  const exportPdf = doc && snapshot && content && !content.pdf ? () => setPdfOpen(true) : null;
  exportPdfRef.current = exportPdf;

  const [copied, setCopied] = useState(false);
  // True if the snapshot has annotations or answers for the agent.
  const hasFeedback = annotations.length + answers.length > 0;
  // Copy the prompt for the agent. Does nothing without annotations or answers.
  const copyPrompt = useCallback(async () => {
    if (!doc || !snapshot || !hasFeedback) return;
    await copyText(buildPrompt(doc.name, snapshot.name, doc.snapshots.map((s) => s.name)));
    setCopied(true);
  }, [doc, snapshot, hasFeedback]);
  copyPromptRef.current = copyPrompt;

  // Sends the prompt for the annotations to the chat of the document.
  const sendPrompt = () => {
    if (!doc || !snapshot || !hasFeedback || chats.chats[doc.name]?.busy) return;
    setChatOpen(true);
    setChatTarget("doc");
    sendChat(doc.name, buildPrompt(doc.name, snapshot.name, doc.snapshots.map((s) => s.name)));
  };
  sendPromptRef.current = chats.available ? sendPrompt : null;
  // Shows the output of the agent, or hides it if it shows.
  const toggleChat = () => setChatOpen(!(chatOpen && sidebars.right));
  toggleChatRef.current = toggleChat;
  // The diff needs another snapshot of the document as its reference.
  toggleDiffRef.current = references.length > 0 ? () => setDiffOn(!diffOn) : null;

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);

  // The annotations panel shows while a draft is open.
  useEffect(() => {
    if (draft) setSidebars((s) => (s.right ? s : { ...s, right: true }));
  }, [draft]);

  // Opens a draft for the selected text.
  const annotateSelection = () => {
    if (!textSel || textSel.removed) return;
    setDraft({ index: null, quote: textSel.quote, context: textSel.context, page: textSel.page, comment: "" });
    setTextSel(null);
    window.getSelection()?.removeAllRanges();
  };
  annotateRef.current = annotateSelection;

  // Replaces the quote of the annotation `index` with a text selection.
  const attachTo = (index: number, sel: TextSelection) => {
    const a = annotations[index];
    if (!a) return;
    const { context: _context, image: _image, area: _area, page: _page, ...rest } = a;
    const entry: Annotation = { ...rest, quote: sel.quote, ...(sel.context && { context: sel.context }) };
    saveAnnotations(annotations.map((x, i) => (i === index ? entry : x)));
    setActive(index);
  };

  // Removes the quote or the image of the annotation `index`; the comment
  // then refers to the full document.
  const makeGeneral = (index: number) => {
    const a = annotations[index];
    if (!a) return;
    saveAnnotations(annotations.map((x, i) => (i === index ? { quote: "", comment: a.comment } : x)));
    setActive(index);
  };

  // A selection with Alt opens its draft at once. While an annotation waits
  // for a selection, the selection attaches to it.
  const onTextSelection = (sel: TextSelection | null) => {
    if (attaching != null) {
      if (!sel || sel.removed) return;
      attachTo(attaching, sel);
      setAttaching(null);
      window.getSelection()?.removeAllRanges();
      return;
    }
    if (!sel?.annotate || sel.removed) return setTextSel(sel);
    setDraft({ index: null, quote: sel.quote, context: sel.context, page: sel.page, comment: "" });
    setTextSel(null);
    window.getSelection()?.removeAllRanges();
  };

  // Opens a draft for a general comment.
  addGeneralRef.current = () => {
    if (snapshot) setDraft({ index: null, quote: "", comment: "" });
  };

  return (
    <div className="flex h-full flex-col">
      {/* The toolbar spans the full width, above both sidebars. */}
      <Toolbar
        title={title}
        mode={content && !content.pdf ? { write: writeOn, onChange: setWrite } : null}
        references={references}
        diffOn={diffOn}
        onDiffOn={setDiffOn}
        reference={reference}
        onReference={setReference}
        sideBySide={content?.pdf && compare ? { on: sideBySide, onChange: setSideBySide } : null}
        canCopyPrompt={hasFeedback}
        copied={copied}
        onCopyPrompt={copyPrompt}
        sendPrompt={
          chats.available
            ? { enabled: hasFeedback && !(doc && chats.chats[doc.name]?.busy), run: sendPrompt }
            : null
        }
        chatOpen={chatOpen && sidebars.right}
        onChatOpen={toggleChat}
        onFind={() => setSearchOpen(true)}
        onReload={snapshot ? reload : null}
        onExportPdf={exportPdf}
        sidebars={sidebars}
        onSidebars={setSidebars}
      />
      {error && (
        <div className="flex items-center justify-between border-b bg-destructive/10 px-3 py-1 text-xs text-destructive">
          <span className="truncate">{error}</span>
          <button className="ml-2 underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1 text-xs">
          <span className="truncate">{notice}</span>
          <button className="ml-2 underline" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {/* A hidden sidebar stays mounted and keeps its state. */}
        <div
          className={cn("flex h-full min-h-0 shrink-0", !sidebars.left && "hidden")}
          style={{ width: sidebarLeftWidth }}
        >
          <DocumentTree
            galley={galley}
            name={name}
            selection={selection}
            onSelect={(s) => {
              if (s.document === selection?.document && s.snapshot === selection?.snapshot) return setChatTarget("doc");
              guard(() => {
                setSelection(s);
                setChatTarget("doc");
              });
            }}
            busy={busyDocs}
            onNewDocument={() => setNewDocOpen(true)}
            newDocument={
              chats.chats[NEW_TASK]
                ? {
                    busy: chats.chats[NEW_TASK].busy,
                    selected: chatKey === NEW_TASK,
                    onSelect: () =>
                      guard(() => {
                        setSelection(null);
                        setChatTarget("new");
                        setChatOpen(true);
                      }),
                  }
                : null
            }
            onOpenDir={onOpenDir}
            onInitRules={onInitRules}
            onEditRules={() => setRulesOpen(true)}
            onDeleteDocument={onDeleteDocument}
            onDeleteSnapshots={onDeleteSnapshots}
            onNewSnapshot={onNewSnapshot}
            onCopyPath={(s) =>
              copyText(s.path)
                .then(() => setNotice(`Copied ${s.path}`))
                .catch((e) => setError(String(e)))
            }
            onOpenFolder={(s) => tauri.openInFileManager(root, s.path).catch((e) => setError(String(e)))}
            search={<SearchBox query={allQuery} onQueryChange={setAllQuery} inputRef={allInputRef} />}
            results={
              allQuery.trim() ? <SearchResults query={allQuery} galley={galley} onOpenHit={onOpenHit} /> : null
            }
            contents={content ? <TableOfContents articleRef={articleRef} contentNonce={contentNonce} /> : null}
          />
        </div>
        {sidebars.left && (
          <ResizeHandle
            side="left"
            onResize={(w) => setSidebarWidth("left", w)}
            onReset={() => resetSidebarWidth("left")}
          />
        )}
        <main className="relative flex min-w-0 flex-1">
          {content?.pdf ? (
            <PdfViewer
              content={content}
              compare={compare}
              sideBySide={sideBySide && compare != null}
              annotations={annotations}
              activeAnnotation={active}
              onSelection={onTextSelection}
              onAnnotationClick={activate}
              questionMarks={questionMarks}
              activeQuestion={activeQuestion}
              onQuestionClick={setActiveQuestion}
              onQuestionsDetached={onQuestionsDetached}
              onRegion={onRegion}
              keyNavigation={shown && !gallery && !rulesOpen}
              articleRef={articleRef}
              onRendered={() => setContentNonce((n) => n + 1)}
              onError={setError}
            />
          ) : content && shownContent ? (
            <>
              {writeOn && edit && snapshot && (
                <>
                  <WritePane
                    snapshot={snapshot.name}
                    value={edit.text}
                    onChange={(text) => setEdit((e) => (e ? { ...e, text } : e))}
                    dirty={dirty}
                    onSave={() => void save()}
                    onNewSnapshot={() => doc && onNewSnapshot(doc, snapshot)}
                    width={editorWidth}
                    onPasteImage={(bytes, name) => tauri.writeImage(root, snapshot.path, name, bytes)}
                    onPickImage={async () => {
                      const picked = await openDialog({
                        title: "Insert an image",
                        multiple: false,
                        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "svg", "webp"] }],
                      });
                      return typeof picked === "string" ? tauri.importImage(root, snapshot.path, picked) : null;
                    }}
                    readClipboardImage={tauri.clipboardImage}
                    readClipboardFiles={tauri.clipboardFiles}
                    onImportImage={(source) => tauri.importImage(root, snapshot.path, source)}
                    onError={setError}
                    onCursorLine={setCursorLine}
                  />
                  <ResizeHandle
                    side="left"
                    onResize={(w) => setEditorWidth(Math.max(EDITOR_MIN, w))}
                    onReset={() => setEditorWidth(null)}
                  />
                </>
              )}
              <div className="flex h-full min-w-0 flex-1">
                <Viewer
                  content={shownContent}
                  compare={compare}
                  imageHashes={imageHashes}
                  annotations={annotations}
                  activeAnnotation={active}
                  onSelection={onTextSelection}
                  onAnnotationClick={activate}
                  questionMarks={questionMarks}
                  activeQuestion={activeQuestion}
                  onQuestionClick={setActiveQuestion}
                  onQuestionsDetached={onQuestionsDetached}
                  onImageClick={(images, index) => setGallery({ images, index })}
                  onRegion={onRegion}
                  keyNavigation={shown && !gallery && !rulesOpen}
                  articleRef={articleRef}
                  handleRef={viewerRef}
                  onRendered={() => setContentNonce((n) => n + 1)}
                  onDetached={onDetached}
                  syncLine={writeOn && followCursor && !compare ? cursorLine : null}
                />
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              {chatTarget === "new" ? "The new document has no snapshot yet." : "No document selected."}
            </div>
          )}
          <DocSearch
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            query={findQuery}
            onQueryChange={(q) => {
              setFindQuery(q);
              setFindLine(null);
            }}
            targetLine={findLine}
            containerRef={articleRef}
            contentNonce={contentNonce}
            skip={content?.pdf ? ".pdf-old-page" : ".katex-tex"}
          />
        </main>
        {sidebars.right && (
          <ResizeHandle
            side="right"
            onResize={(w) => setSidebarWidth("right", w)}
            onReset={() => resetSidebarWidth("right")}
          />
        )}
        {/* The right sidebar: the annotations, and below them the output of
            the agent when it is on. */}
        <aside
          className={cn("flex min-h-0 shrink-0 flex-col border-l bg-card/30", !sidebars.right && "hidden")}
          style={{ width: sidebarRightWidth }}
        >
          <div className="min-h-0 flex-1">
            <AnnotationsPanel
              enabled={snapshot != null}
              annotations={annotations}
              questions={questions}
              answers={answers}
              onAnswer={onAnswer}
              activeQuestion={activeQuestion}
              onActivateQuestion={activateQuestion}
              lostQuestions={lostQuestions}
              active={active}
              onActivate={activate}
              draft={draft}
              onDraft={setDraft}
              onSave={onSaveDraft}
              onDelete={onDelete}
              imageUrl={imageUrl}
              detached={content?.pdf ? undefined : detached}
              attaching={attaching}
              onAttaching={setAttaching}
              onMakeGeneral={makeGeneral}
            />
          </div>
          {chatOpen && <ResizeHandle side="top" onResize={setChatHeight} onReset={resetChatHeight} />}
          {/* The annotations keep at least 6rem of the height. */}
          <div
            className={cn("flex min-h-0 shrink-0 flex-col border-t", !chatOpen && "hidden")}
            style={{ height: chatHeight, maxHeight: "calc(100% - 6rem)" }}
          >
            <ChatPanel
              title={chatKey === NEW_TASK ? "New document" : documentLabel(chatKey).title}
              newTask={chatKey === NEW_TASK}
              chat={chats.chats[chatKey]}
              available={chats.available}
              model={chatModel}
              onModel={setChatModel}
              onStop={() => chats.stop(chatKey)}
              onNewSession={() => {
                if (chatKey === NEW_TASK) newTaskKnown.current = null;
                chats.reset(chatKey);
              }}
            />
          </div>
        </aside>
      </div>
      {textSel?.removed && (
        <div
          className="fixed z-50 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
          style={{ top: textSel.rect.bottom + 6, left: textSel.rect.left }}
        >
          Removed text is not in this snapshot. Annotate the new text or add a general comment.
        </div>
      )}
      {textSel && !textSel.removed && (
        <Button
          size="xs"
          className="fixed z-50 shadow-md"
          style={{ top: textSel.rect.bottom + 6, left: textSel.rect.left }}
          onMouseDown={(e) => e.preventDefault()}
          title="Annotate (Ctrl M, or Alt and a drag)"
          onClick={annotateSelection}
        >
          <MessageSquarePlus />
          Annotate
        </Button>
      )}
      {gallery && (
        <ImageViewer
          images={gallery.images}
          index={gallery.index}
          onIndex={(index) => setGallery({ ...gallery, index })}
          notes={imageNotes}
          onComment={commentOnImage}
          onClose={() => setGallery(null)}
        />
      )}
      <RulesEditor
        root={root}
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        onSaved={() => setNotice("Saved GALLEY.md")}
        onError={setError}
      />
      <NewDocumentDialog
        open={newDocOpen}
        onClose={() => setNewDocOpen(false)}
        model={chatModel}
        onModel={setChatModel}
        onStart={startNewDocument}
        onCreate={createDocument}
        agentUnavailable={
          !chats.available
            ? "Galley does not find Claude Code (the claude command)."
            : chats.chats[NEW_TASK]?.busy
            ? "The agent writes a new document at the moment."
            : null
        }
      />
      <UnsavedDialog
        open={pending != null}
        snapshot={snapshot?.name ?? ""}
        onSave={onPendingSave}
        onDiscard={onPendingDiscard}
        onCancel={() => setPending(null)}
      />
      <PdfExportDialog open={pdfOpen} options={pdf} onClose={() => setPdfOpen(false)} onExport={runExportPdf} />
    </div>
  );
}

interface Tab {
  id: number;
  // The galley as `open_dir` returns it, or null for the start screen.
  galley: Galley | null;
}

interface Tabs {
  list: Tab[];
  active: number;
}

let nextTabId = 1;
const makeTab = (galley: Galley | null = null): Tab => ({ id: nextTabId++, galley });

// True if a dialog shows, for example the editor of GALLEY.md or the image
// viewer. The tab does not change while a dialog shows.
const dialogShows = () => document.querySelector('[role="dialog"]') != null;

// The window: one tab for each open galley directory. A tab without a galley
// shows the start screen.
function AppShell() {
  const [tabs, setTabs] = useState<Tabs>(() => {
    const t = makeTab();
    return { list: [t], active: t.id };
  });
  const [recent, setRecent] = useState<string[]>([]);
  // The names that the user gives to tabs, by galley path.
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // The ids of the tabs with a chat that runs a turn.
  const [busyTabs, setBusyTabs] = useState<Set<number>>(new Set());
  const setTabBusy = useCallback((id: number, busy: boolean) => {
    setBusyTabs((prev) => {
      if (prev.has(id) === busy) return prev;
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const busyCallbacks = useRef(new Map<number, (busy: boolean) => void>());
  const onBusyOf = (id: number) => {
    let f = busyCallbacks.current.get(id);
    if (!f) {
      f = (busy: boolean) => setTabBusy(id, busy);
      busyCallbacks.current.set(id, f);
    }
    return f;
  };
  // The ids of the tabs with unsaved changes in write mode.
  const dirtyTabs = useRef(new Set<number>());
  const dirtyCallbacks = useRef(new Map<number, (dirty: boolean) => void>());
  const onDirtyOf = (id: number) => {
    let f = dirtyCallbacks.current.get(id);
    if (!f) {
      f = (dirty: boolean) => {
        if (dirty) dirtyTabs.current.add(id);
        else dirtyTabs.current.delete(id);
      };
      dirtyCallbacks.current.set(id, f);
    }
    return f;
  };
  const { zoomIn, zoomOut, zoomReset, wheelZoom } = usePreferences();

  // The window closes with unsaved changes only after a question.
  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (dirtyTabs.current.size === 0) return;
      event.preventDefault();
      const close = await ask("A document has changes that are not saved. Close Galley and discard them?", {
        title: "Unsaved changes",
        kind: "warning",
        okLabel: "Discard",
        cancelLabel: "Cancel",
      });
      if (close) getCurrentWindow().destroy();
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  // Opens a galley directory in the shown tab if that tab has the start
  // screen, else in a new tab. A galley that is open already only shows its
  // tab.
  const openDir = useCallback(async (path: string) => {
    try {
      const g = await tauri.openDir(path);
      setTabs(({ list, active }) => {
        const current = list.find((t) => t.id === active);
        const empty = current && !current.galley ? current : null;
        const open = list.find((t) => t.galley?.path === g.path);
        if (open) return { list: list.filter((t) => t !== empty), active: open.id };
        if (empty) return { list: list.map((t) => (t === empty ? { ...t, galley: g } : t)), active };
        const t = makeTab(g);
        return { list: [...list, t], active: t.id };
      });
      setError(null);
      tauri.getRecentDirs().then(setRecent).catch(() => {});
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const pickDir = useCallback(async () => {
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked === "string") openDir(picked);
  }, [openDir]);

  // Asks for a directory for a new galley, creates it if necessary, writes
  // GALLEY.md into it and opens it. The folder picker has a button to create
  // a new folder.
  const createDir = useCallback(async () => {
    const picked = await openDialog({ title: "Create a galley directory", directory: true, multiple: false });
    if (typeof picked !== "string") return;
    try {
      await tauri.createDir(picked);
      openDir(picked);
    } catch (e) {
      setError(String(e));
    }
  }, [openDir]);

  // Open the directory from the command line. Without a directory, the start
  // screen shows.
  useEffect(() => {
    tauri.getInitialDir().then((d) => {
      if (d) openDir(d);
    });
    tauri.getRecentDirs().then(setRecent).catch(() => {});
    tauri.getTabNames().then(setNames).catch(() => {});
  }, [openDir]);

  const renameTab = (path: string, name: string) =>
    tauri
      .setTabName(path, name)
      .then(setNames)
      .catch((e) => setError(String(e)));

  // Shows the tab with the start screen, and adds it if necessary.
  const newTab = useCallback(() => {
    setTabs(({ list }) => {
      const empty = list.find((t) => !t.galley);
      if (empty) return { list, active: empty.id };
      const t = makeTab();
      return { list: [...list, t], active: t.id };
    });
  }, []);

  // Closes a tab and its galley. The tab to the right shows next. Without
  // tabs, a tab with the start screen shows.
  const closeTab = useCallback(
    async (id: number) => {
      const tab = tabs.list.find((t) => t.id === id);
      if (!tab) return;
      if (dirtyTabs.current.has(id)) {
        const close = await ask("A document in this tab has changes that are not saved. Close the tab and discard them?", {
          title: "Unsaved changes",
          kind: "warning",
          okLabel: "Discard",
          cancelLabel: "Cancel",
        });
        if (!close) return;
        dirtyTabs.current.delete(id);
      }
      if (tab.galley) tauri.closeDir(tab.galley.path).catch(() => {});
      setTabs(({ list, active }) => {
        const i = list.findIndex((t) => t.id === id);
        if (i < 0) return { list, active };
        const rest = list.filter((t) => t.id !== id);
        if (rest.length === 0) {
          const t = makeTab();
          return { list: [t], active: t.id };
        }
        return { list: rest, active: id === active ? rest[Math.min(i, rest.length - 1)].id : active };
      });
    },
    [tabs]
  );

  // Shows the next tab (`step` 1) or the previous tab (`step` -1).
  const cycleTab = useCallback((step: number) => {
    setTabs(({ list, active }) => {
      const i = list.findIndex((t) => t.id === active);
      return { list, active: list[(i + step + list.length) % list.length].id };
    });
  }, []);

  // Keyboard shortcuts of the window. GalleyView has the shortcuts of a galley.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (meta && k === "o") {
        e.preventDefault();
        pickDir();
      } else if (meta && k === "t") {
        e.preventDefault();
        if (!dialogShows()) newTab();
      } else if (meta && k === "w") {
        e.preventDefault();
        if (!dialogShows()) closeTab(tabs.active);
      } else if (meta && (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp")) {
        e.preventDefault();
        if (!dialogShows()) cycleTab(e.key === "PageUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1);
      } else if (meta && (e.key === "=" || e.key === "+" || e.code === "NumpadAdd")) {
        e.preventDefault();
        zoomIn();
      } else if (meta && (e.key === "-" || e.code === "NumpadSubtract")) {
        e.preventDefault();
        zoomOut();
      } else if (meta && (k === "0" || e.code === "Numpad0")) {
        e.preventDefault();
        zoomReset();
      }
    };
    // Ctrl + mouse wheel changes the text size, as in a browser. The pinch of a
    // trackpad sends the same event. With the setting off, the event does
    // nothing.
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
      e.preventDefault();
      if (!wheelZoom) return;
      if (e.deltaY < 0) zoomIn();
      else zoomOut();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
    };
  }, [pickDir, newTab, closeTab, cycleTab, tabs.active, zoomIn, zoomOut, zoomReset, wheelZoom]);

  // The tab bar shows when a galley is open or when there are two tabs.
  const showBar = tabs.list.length > 1 || tabs.list.some((t) => t.galley);

  // A tab shows the name that the user gives it, else the directory name.
  // Equal directory names get their parent directories.
  const paths = tabs.list.flatMap((t) => (t.galley ? [t.galley.path] : []));
  const autoLabels = dirLabels(paths);
  const label = (t: Tab) =>
    t.galley ? (names[t.galley.path] ?? autoLabels[paths.indexOf(t.galley.path)]) : "New tab";

  return (
    <div className="flex h-full flex-col">
      {showBar && (
        <TabBar
          tabs={tabs.list.map((t) => ({
            id: t.id,
            label: label(t),
            path: t.galley?.path ?? null,
            busy: busyTabs.has(t.id),
          }))}
          active={tabs.active}
          onActivate={(id) => setTabs(({ list }) => ({ list, active: id }))}
          onClose={closeTab}
          onNew={newTab}
          onRename={renameTab}
        />
      )}
      {error && (
        <div className="flex items-center justify-between border-b bg-destructive/10 px-3 py-1 text-xs text-destructive">
          <span className="truncate">{error}</span>
          <button className="ml-2 underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {/* All tabs stay in the document, so that each keeps its scroll
          positions and drafts. Only the active tab is visible. */}
      <div className="relative min-h-0 flex-1">
        {tabs.list.map((t) => (
          <div key={t.id} className={cn("absolute inset-0", t.id !== tabs.active && "invisible")}>
            {t.galley ? (
              <GalleyView
                initial={t.galley}
                name={label(t)}
                shown={t.id === tabs.active}
                onOpenDir={pickDir}
                onBusy={onBusyOf(t.id)}
                onDirty={onDirtyOf(t.id)}
              />
            ) : (
              <StartScreen
                recent={recent}
                names={names}
                onOpen={pickDir}
                onCreate={createDir}
                onOpenRecent={openDir}
                onRemoveRecent={(path) =>
                  tauri
                    .removeRecentDir(path)
                    .then(setRecent)
                    .catch((e) => setError(String(e)))
                }
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <PreferencesProvider>
        <TooltipProvider delayDuration={300}>
          <AppShell />
        </TooltipProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}
