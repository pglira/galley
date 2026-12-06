import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatArea, type Annotation, type ImageArea } from "@/lib/annotations";

// An annotation in edit. `index` is null for a new annotation.
export interface Draft {
  index: number | null;
  quote: string;
  context?: string;
  page?: number;
  image?: string;
  // The annotated rectangle of the image, in pixels of the image.
  area?: ImageArea;
  // The path of the screenshot of a region, relative to the snapshot.
  region?: string;
  // The screenshot of a new region, which is written on save.
  png?: Uint8Array;
  checked?: boolean;
  answer?: boolean;
  comment: string;
}

interface Props {
  enabled: boolean;
  annotations: Annotation[];
  active: number | null;
  onActivate: (index: number) => void;
  draft: Draft | null;
  onDraft: (draft: Draft | null) => void;
  onSave: (draft: Draft) => void;
  onDelete: (index: number) => void;
  // The URL of an image path of the document.
  imageUrl: (path: string) => string;
  // The indexes of the annotations whose quote or image is not in the document.
  detached?: Set<number>;
  // The annotation that waits for a text selection to attach to, or null.
  attaching?: number | null;
  // Starts or stops the wait for a text selection for an annotation.
  onAttaching?: (index: number | null) => void;
  // Removes the quote or the image of an annotation and keeps its comment.
  onMakeGeneral?: (index: number) => void;
}

// The note and the actions of an annotation whose quote or image is not in
// the document.
function Detached({
  index,
  quote,
  attaching,
  onAttaching,
  onMakeGeneral,
}: {
  index: number;
  quote: boolean;
  attaching: boolean;
  onAttaching?: (index: number | null) => void;
  onMakeGeneral?: (index: number) => void;
}) {
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div className="mb-1.5 border border-destructive/40 bg-destructive/10 p-1.5 text-xs" onClick={stop}>
      <p className="mb-1 flex items-center gap-1 text-destructive">
        <Unlink className="size-3 shrink-0" />
        {attaching
          ? "Select the new text in the document (Esc cancels)."
          : quote
          ? "The quoted text is not in the document."
          : "The image is not in the document."}
      </p>
      <div className="flex flex-wrap gap-1">
        {quote && onAttaching && (
          <Button
            size="xs"
            variant={attaching ? "default" : "outline"}
            title="Select text in the document to replace the quote"
            onClick={() => onAttaching(attaching ? null : index)}
          >
            {attaching ? "Cancel" : "Attach to selection"}
          </Button>
        )}
        {onMakeGeneral && !attaching && (
          <Button
            size="xs"
            variant="outline"
            title="Remove the quote or the image and keep the comment for the full document"
            onClick={() => onMakeGeneral(index)}
          >
            Make general
          </Button>
        )}
      </div>
    </div>
  );
}

function Quote({ text, page }: { text: string; page?: number }) {
  return (
    <div className="mb-1.5 border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
      {page && <p className="mb-0.5 font-medium not-italic">Page {page}</p>}
      <blockquote className="line-clamp-4 whitespace-pre-line italic">{text}</blockquote>
    </div>
  );
}

function RegionRef({ url, page, text }: { url: string; page?: number; text?: string }) {
  return (
    <div className="mb-1.5 border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
      <img src={url} alt="" className="mb-1 max-h-40 max-w-full border object-contain" />
      {page && <p className="mb-0.5 font-medium">Page {page}</p>}
      {text && <p className="line-clamp-2 italic">{text}</p>}
    </div>
  );
}

// The URL of the screenshot of a draft: the new PNG, else the saved file.
function useRegionUrl(draft: Draft, imageUrl: (path: string) => string): string {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!draft.png) return setBlobUrl(null);
    const url = URL.createObjectURL(new Blob([draft.png], { type: "image/png" }));
    setBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [draft.png]);
  if (draft.png) return blobUrl ?? "";
  return draft.region ? imageUrl(draft.region) : "";
}

// The image of an annotation. An annotated area shows as a rectangle on the
// image.
function ImageRef({ path, url, area }: { path: string; url: string; area?: ImageArea }) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  if (area)
    return (
      <div className="mb-1.5 border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
        <div className="relative mb-1 inline-block max-w-full align-top">
          <img
            src={url}
            alt=""
            className="block max-h-32 max-w-full border object-contain"
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
          {natural && natural.w > 0 && natural.h > 0 && (
            <div
              className="pointer-events-none absolute border-2 border-primary bg-primary/15"
              style={{
                left: `${(100 * area.x) / natural.w}%`,
                top: `${(100 * area.y) / natural.h}%`,
                width: `${(100 * area.width) / natural.w}%`,
                height: `${(100 * area.height) / natural.h}%`,
              }}
            />
          )}
        </div>
        <p className="truncate" title={path}>
          {path} · Area {formatArea(area)}
        </p>
      </div>
    );
  return (
    <div className="mb-1.5 flex items-center gap-2 border-l-2 border-primary/60 pl-2">
      <img src={url} alt="" className="h-10 max-w-16 object-contain" />
      <span className="truncate text-xs text-muted-foreground" title={path}>
        {path}
      </span>
    </div>
  );
}

function ChoiceRef({ text, question, checked }: { text: string; question?: string; checked: boolean }) {
  return (
    <div className="mb-1.5 border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
      {question && <p className="line-clamp-2 italic">{question}</p>}
      <p className="flex items-start gap-1.5">
        <input type="checkbox" checked={checked} readOnly tabIndex={-1} className="checkbox pointer-events-none mt-0.5" />
        <span className="line-clamp-3">{text}</span>
      </p>
    </div>
  );
}

function QuestionRef({ question }: { question: string }) {
  return (
    <div className="mb-1.5 border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
      <p className="line-clamp-3 italic">{question}</p>
    </div>
  );
}

function Editor({
  draft,
  onDraft,
  onSave,
  imageUrl,
}: Pick<Props, "onDraft" | "onSave" | "imageUrl"> & { draft: Draft }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Focus the comment as soon as it is visible. A hidden sidebar shows only
  // after the editor mounts, and a hidden element cannot take the focus.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.offsetParent !== null) {
      el.focus();
      return;
    }
    const observer = new ResizeObserver(() => {
      if (el.offsetParent === null) return;
      el.focus();
      observer.disconnect();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const regionUrl = useRegionUrl(draft, imageUrl);
  // A checkbox annotation can have no comment.
  const canSave = draft.checked !== undefined || !!draft.comment.trim();
  const save = () => canSave && onSave(draft);
  return (
    <div className="border border-primary/60 bg-card p-2">
      {draft.answer ? (
        <QuestionRef question={draft.quote} />
      ) : draft.checked !== undefined ? (
        <ChoiceRef text={draft.quote} question={draft.context} checked={draft.checked} />
      ) : draft.region ? (
        <RegionRef url={regionUrl} page={draft.page} text={draft.context} />
      ) : draft.image ? (
        <ImageRef path={draft.image} url={imageUrl(draft.image)} area={draft.area} />
      ) : draft.quote ? (
        <Quote text={draft.quote} page={draft.page} />
      ) : (
        <p className="mb-1.5 text-xs text-muted-foreground">General comment</p>
      )}
      <textarea
        ref={ref}
        className="min-h-20 w-full resize-y border bg-background p-1.5 text-sm outline-none focus:border-ring"
        placeholder={draft.answer ? "Answer" : "Comment"}
        value={draft.comment}
        onChange={(e) => onDraft({ ...draft, comment: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
          if (e.key === "Escape") onDraft(null);
        }}
      />
      <div className="mt-1.5 flex justify-end gap-1">
        <Button size="xs" variant="ghost" onClick={() => onDraft(null)}>
          Cancel
        </Button>
        <Button size="xs" disabled={!canSave} onClick={save} title="Save (Ctrl+Enter)">
          Save
        </Button>
      </div>
    </div>
  );
}

export function AnnotationsPanel({
  enabled,
  annotations,
  active,
  onActivate,
  draft,
  onDraft,
  onSave,
  onDelete,
  imageUrl,
  detached,
  attaching = null,
  onAttaching,
  onMakeGeneral,
}: Props) {
  const activeRef = useRef<HTMLDivElement>(null);
  useEffect(() => activeRef.current?.scrollIntoView({ block: "nearest" }), [active]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b px-3">
        <span className="text-xs font-semibold tracking-wide uppercase">Annotations</span>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={!enabled}
          title="Add a general comment (Ctrl Shift M)"
          onClick={() => onDraft({ index: null, quote: "", comment: "" })}
        >
          <Plus />
        </Button>
      </div>
      {/* The editor of a new annotation stays at the top, above the list, so
          that it is visible without a scroll to the end of a long list. */}
      {draft && draft.index === null && (
        <div className="max-h-[60%] shrink-0 overflow-auto border-b p-2">
          <Editor draft={draft} onDraft={onDraft} onSave={onSave} imageUrl={imageUrl} />
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {enabled && annotations.length === 0 && !draft && (
          <p className="p-1 text-xs text-muted-foreground">Select text in the document to annotate it (Ctrl M). Comment on a screenshot of a region with Ctrl and a drag. Open an image to comment on it. Click a checkbox or fill a text field to answer a question.</p>
        )}
        {annotations.map((a, i) =>
          draft?.index === i ? (
            <Editor key={i} draft={draft} onDraft={onDraft} onSave={onSave} imageUrl={imageUrl} />
          ) : (
            <div
              key={i}
              ref={i === active ? activeRef : undefined}
              className={cn(
                "group cursor-pointer border p-2 hover:bg-muted/50",
                i === active && "border-primary/60 bg-muted/50"
              )}
              onClick={() => onActivate(i)}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold text-primary">{i + 1}</span>
                <div className="flex opacity-0 group-hover:opacity-100">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Edit"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDraft({ index: i, quote: a.quote, context: a.context, page: a.page, image: a.image, area: a.area, region: a.region, checked: a.checked, answer: a.answer, comment: a.comment });
                    }}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(i);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {detached?.has(i) && (
                <Detached
                  index={i}
                  quote={!a.image}
                  attaching={attaching === i}
                  onAttaching={onAttaching}
                  onMakeGeneral={onMakeGeneral}
                />
              )}
              {a.answer ? (
                <QuestionRef question={a.quote} />
              ) : a.checked !== undefined ? (
                <ChoiceRef text={a.quote} question={a.context} checked={a.checked} />
              ) : a.region ? (
                <RegionRef url={imageUrl(a.region)} page={a.page} text={a.context} />
              ) : a.image ? (
                <ImageRef path={a.image} url={imageUrl(a.image)} area={a.area} />
              ) : (
                a.quote && <Quote text={a.quote} page={a.page} />
              )}
              {a.comment && <p className="text-sm whitespace-pre-wrap">{a.comment}</p>}
            </div>
          )
        )}
      </div>
    </div>
  );
}
