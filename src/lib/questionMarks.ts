import { wrapRange, type TextIndex } from "@/lib/textRange";

// The position of a question of the agent in the document: a quote of the
// document text, with the state of the answer.
export interface QuestionMark {
  id: string;
  quote: string;
  context?: string;
  page?: number;
  state: "open" | "answered" | "ignored";
}

export const QUESTION_SELECTOR = "mark.galley-question";

// Wraps the characters [start, end) of the index in question marks. The last
// mark carries the badge with the number of the question.
export function wrapQuestion(index: TextIndex, start: number, end: number, q: QuestionMark, active: boolean): HTMLElement[] {
  const marks = wrapRange(index, start, end, () => {
    const m = document.createElement("mark");
    m.className = `galley-question ${q.state}${active ? " active" : ""}`;
    m.dataset.question = q.id;
    return m;
  });
  marks[marks.length - 1]?.setAttribute("data-badge", `Q${q.id}`);
  return marks;
}
