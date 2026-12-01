import { useEffect, useState } from "react";
import { Bot, ChevronDown, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CHAT_MODELS } from "@/lib/chat";
import { documentName } from "@/lib/newDocument";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  // The model of the agent; empty for the default model of `claude`.
  model: string;
  onModel: (model: string) => void;
  // Starts the agent with the initial prompt of the new document.
  onStart: (prompt: string) => void;
  // Makes the document with the first snapshot and the heading `title`, for
  // the user to write.
  onCreate: (title: string) => void;
  // Why the agent cannot write a new document, or null if it can.
  agentUnavailable: string | null;
}

type Mode = "manual" | "agent";

// A choice of the dialog: who writes the new document.
function ModeOption({
  selected,
  disabled,
  icon: Icon,
  title,
  text,
  onSelect,
}: {
  selected: boolean;
  disabled?: string | null;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={!!disabled}
      title={disabled ?? undefined}
      onClick={onSelect}
      className={cn(
        "flex flex-1 items-start gap-2.5 border p-3 text-left",
        selected ? "border-primary bg-primary/10" : "hover:bg-muted/50",
        disabled && "cursor-not-allowed opacity-50 hover:bg-transparent"
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", selected ? "text-primary" : "text-muted-foreground")} />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{disabled ?? text}</span>
      </span>
    </button>
  );
}

// A dialog for a new document. The user writes it (a title for the first
// snapshot) or the agent writes it (the initial prompt). Escape and a click
// outside close the dialog only if the text is empty.
export function NewDocumentDialog({ open, onClose, model, onModel, onStart, onCreate, agentUnavailable }: Props) {
  const [mode, setMode] = useState<Mode>("agent");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const manual = mode === "manual" || agentUnavailable != null;

  // Each new document starts with an empty prompt and title.
  useEffect(() => {
    if (!open) return;
    setText("");
    setTitle("");
  }, [open]);

  const start = () => {
    if (manual) {
      const t = title.trim();
      if (!t) return;
      onCreate(t);
      onClose();
      return;
    }
    const t = text.trim();
    if (!t) return;
    onStart(t);
    onClose();
  };
  const canStart = manual ? !!title.trim() : !!text.trim();

  const modelLabel = CHAT_MODELS.find((m) => m.id === model)?.label ?? model;

  const guard = (e: Event) => {
    if ((manual ? title : text).trim()) e.preventDefault();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex flex-col gap-4 sm:max-w-2xl"
        showCloseButton={false}
        onEscapeKeyDown={guard}
        onInteractOutside={guard}
      >
        <DialogHeader>
          <DialogTitle>New document</DialogTitle>
          <DialogDescription>Who writes the first snapshot?</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2" role="radiogroup" aria-label="Who writes the document">
          <ModeOption
            selected={manual}
            icon={PenLine}
            title="Write it myself"
            text="Galley makes snapshot 01 with a title and opens it in write mode."
            onSelect={() => setMode("manual")}
          />
          <ModeOption
            selected={!manual}
            disabled={agentUnavailable}
            icon={Bot}
            title="Agent writes it"
            text="Claude Code writes the document from a prompt, as GALLEY.md describes."
            onSelect={() => setMode("agent")}
          />
        </div>
        {manual ? (
          <div className="flex flex-col gap-1.5">
            <input
              autoFocus
              className="block w-full border bg-background px-2 py-1.5 text-[13px] outline-none focus:border-primary"
              placeholder="The title of the document"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  start();
                }
              }}
            />
            <p className="truncate text-xs text-muted-foreground">
              Directory: <span className="font-mono">{documentName(title)}/01/document.md</span>
            </p>
          </div>
        ) : (
          <textarea
            autoFocus
            className="block min-h-48 w-full resize-y border bg-background px-2 py-1.5 text-[13px] outline-none focus:border-primary"
            placeholder="The task for the agent"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                start();
              }
            }}
          />
        )}
        <DialogFooter className="sm:justify-between">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className={cn("font-normal", manual && "invisible")} title="Model of the agent">
                {modelLabel}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto min-w-36">
              <DropdownMenuRadioGroup value={model} onValueChange={onModel}>
                {CHAT_MODELS.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id}>
                    {m.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            {manual ? (
              <Button disabled={!canStart} onClick={start} title="Make the document (Enter)">
                Create
              </Button>
            ) : (
              <Button disabled={!canStart} onClick={start} title="Start the agent (Ctrl Enter)">
                Start
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
