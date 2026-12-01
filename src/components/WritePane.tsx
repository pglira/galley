import { CopyPlus, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { cn } from "@/lib/utils";

interface Props {
  // The name of the snapshot that the editor changes.
  snapshot: string;
  value: string;
  onChange: (value: string) => void;
  // True if the text has changes that are not saved.
  dirty: boolean;
  onSave: () => void;
  // Copies the snapshot to the next snapshot number.
  onNewSnapshot: () => void;
  // The width in pixels, or null for half of the space.
  width: number | null;
}

// The Markdown source of the shown snapshot in write mode, with a header to
// save it and to make a new snapshot.
export function WritePane({ snapshot, value, onChange, dirty, onSave, onNewSnapshot, width }: Props) {
  return (
    <div
      className="flex min-h-0 min-w-60 shrink-0 flex-col border-r"
      style={width != null ? { width } : { width: "50%" }}
    >
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b bg-card/40 px-3">
        <span className="truncate text-xs text-muted-foreground">
          Snapshot {snapshot} · document.md
          <span className={cn("ml-2", dirty ? "text-primary" : "invisible")}>● unsaved</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            className="text-[13px]"
            onClick={onNewSnapshot}
            title={`Copy snapshot ${snapshot} without its annotations to a new snapshot`}
          >
            <CopyPlus />
            New snapshot
          </Button>
          <Button
            variant={dirty ? "default" : "outline"}
            size="xs"
            className="text-[13px]"
            disabled={!dirty}
            onClick={onSave}
            title="Save document.md (Ctrl S)"
          >
            <Save />
            Save
          </Button>
        </div>
      </div>
      <MarkdownEditor value={value} onChange={onChange} onSubmit={onSave} size="large" />
    </div>
  );
}
