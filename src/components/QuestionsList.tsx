import { memo, useEffect, useMemo, useRef, useState } from "react";
import { EyeOff, LocateFixed, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { renderMarkdown } from "@/lib/markdown";
import { openUrl } from "@/lib/tauri";
import type { Annotation } from "@/lib/annotations";
import type { Question } from "@/lib/questions";

interface Props {
  questions: Question[];
  // The answers of the reviewer: annotations with a question number.
  answers: Annotation[];
  enabled: boolean;
  // Sets the answer to a question, or removes it for null.
  onAnswer: (id: string, answer: Annotation | null) => void;
  // The highlighted question, or null.
  active?: string | null;
  // Highlights a question and shows its quote in the document.
  onActivate?: (id: string) => void;
  // The numbers of the questions whose quote is not in the document.
  lost?: Set<string>;
}

// The text of a question as Markdown. Web links open in the browser.
const QuestionText = memo(function QuestionText({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return (
    <div
      className="chat-markdown"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        const href = a?.getAttribute("href") ?? "";
        if (a) e.preventDefault();
        if (/^https?:\/\//i.test(href)) openUrl(href).catch(() => {});
      }}
    />
  );
});

// The state of an answer, as the label of a question shows it.
function status(answer: Annotation | undefined): "open" | "answered" | "ignored" {
  if (!answer) return "open";
  return answer.ignored ? "ignored" : "answered";
}

function QuestionCard({
  question,
  answer,
  enabled,
  onAnswer,
  active,
  onActivate,
  lost,
}: {
  question: Question;
  answer: Annotation | undefined;
  enabled: boolean;
  onAnswer: Props["onAnswer"];
  active: boolean;
  onActivate?: (id: string) => void;
  // True if the quote of the question is not in the document.
  lost: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) cardRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const saved = answer?.ignored ? "" : (answer?.comment ?? "");
  const [text, setText] = useState(saved);
  // The text field follows the saved answer, except while the reviewer types.
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(saved);
  }, [saved]);
  const ignored = !!answer?.ignored;
  const selected = ignored ? [] : (answer?.selected ?? []);
  const state = status(answer);

  // Saves the selection and the text. No selection and no text removes the answer.
  const commit = (sel: string[], comment: string) => {
    const c = comment.trim();
    if (sel.length === 0 && !c) return onAnswer(question.id, null);
    onAnswer(question.id, { quote: "", question: question.id, ...(sel.length > 0 && { selected: sel }), comment: c });
  };
  const toggle = (option: string) => {
    const next = question.multiple
      ? selected.includes(option)
        ? selected.filter((o) => o !== option)
        : question.options.filter((o) => o === option || selected.includes(o))
      : selected.includes(option)
      ? []
      : [option];
    commit(next, text);
  };
  const disabled = !enabled || ignored;

  return (
    <div
      ref={cardRef}
      className={cn(
        "border p-2",
        state === "open" && "border-primary/60",
        active && "border-question bg-muted/50",
        ignored && "opacity-70"
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-question">Question {question.id}</span>
        <div className="flex items-center gap-1">
          {question.quote && !lost && (
            <Button
              variant="ghost"
              size="icon-xs"
              title="Show the position of the question in the document"
              onClick={() => onActivate?.(question.id)}
            >
              <LocateFixed />
            </Button>
          )}
          <span
            className={cn(
              "text-[10px] tracking-wide uppercase",
              state === "open" ? "text-primary" : "text-muted-foreground"
            )}
          >
            {state}
          </span>
          {ignored ? (
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={!enabled}
              title="Answer the question"
              onClick={() => onAnswer(question.id, null)}
            >
              <Undo2 />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={!enabled}
              title="Ignore the question: the agent does not get an answer and does not ask it again"
              onClick={() => {
                setText("");
                onAnswer(question.id, { quote: "", question: question.id, ignored: true, comment: "" });
              }}
            >
              <EyeOff />
            </Button>
          )}
        </div>
      </div>
      {question.quote && lost && (
        <p className="mb-1 text-[11px] text-muted-foreground" title={question.quote}>
          Position not found in the document.
        </p>
      )}
      <div className={cn("mb-1.5", ignored && "line-through decoration-muted-foreground/60")}>
        <QuestionText text={question.text} />
      </div>
      {question.options.length > 0 && (
        <div className="mb-1.5 space-y-1" role={question.multiple ? "group" : "radiogroup"}>
          {question.options.map((option) => (
            <label key={option} className={cn("flex items-start gap-1.5 text-sm", !disabled && "cursor-pointer")}>
              <input
                type={question.multiple ? "checkbox" : "radio"}
                className={cn(question.multiple ? "checkbox" : "radio", "mt-[3px]")}
                checked={selected.includes(option)}
                disabled={disabled}
                onChange={() => toggle(option)}
                // A click on the selected option of a radio group clears it.
                onClick={() => !question.multiple && selected.includes(option) && toggle(option)}
              />
              <span>{option}</span>
            </label>
          ))}
          {question.multiple && <p className="text-[11px] text-muted-foreground">Select any number of options.</p>}
        </div>
      )}
      {!ignored && (
        <textarea
          ref={ref}
          className="min-h-14 w-full resize-y border bg-background p-1.5 text-sm outline-none focus:border-ring"
          placeholder={question.options.length > 0 ? "Comment (optional)" : "Answer"}
          value={text}
          disabled={!enabled}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text.trim() !== saved && commit(selected, text)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
            if (e.key === "Escape") {
              setText(saved);
              e.currentTarget.blur();
            }
          }}
        />
      )}
    </div>
  );
}

// An answer to a question that is not in `questions.md`.
function OrphanAnswer({ answer, enabled, onAnswer }: { answer: Annotation; enabled: boolean; onAnswer: Props["onAnswer"] }) {
  return (
    <div className="border border-destructive/40 p-2 text-xs">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold text-destructive">Question {answer.question} is not in questions.md</span>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={!enabled}
          title="Delete the answer"
          onClick={() => onAnswer(answer.question!, null)}
        >
          <Trash2 />
        </Button>
      </div>
      {answer.ignored && <p className="text-muted-foreground">Ignored</p>}
      {answer.selected?.map((o) => (
        <p key={o}>Selected: {o}</p>
      ))}
      {answer.comment && <p className="text-sm whitespace-pre-wrap">{answer.comment}</p>}
    </div>
  );
}

// The questions of the agent to the reviewer, with the fields for the answers.
export function QuestionsList({ questions, answers, enabled, onAnswer, active = null, onActivate, lost }: Props) {
  const ids = new Set(questions.map((q) => q.id));
  const orphans = answers.filter((a) => !ids.has(a.question!));
  if (questions.length === 0 && orphans.length === 0) return null;
  const open = questions.filter((q) => !answers.some((a) => a.question === q.id)).length;
  return (
    <section className="space-y-2">
      <p className="px-0.5 text-xs text-muted-foreground">
        {open === 0 ? "All questions are answered or ignored." : `${open} of ${questions.length} questions open.`}
      </p>
      {questions.map((q) => (
        <QuestionCard
          key={q.id}
          question={q}
          answer={answers.find((a) => a.question === q.id)}
          enabled={enabled}
          onAnswer={onAnswer}
          active={q.id === active}
          onActivate={onActivate}
          lost={!!lost?.has(q.id)}
        />
      ))}
      {orphans.map((a) => (
        <OrphanAnswer key={a.question} answer={a} enabled={enabled} onAnswer={onAnswer} />
      ))}
    </section>
  );
}
