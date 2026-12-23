// Pure, server-tested helpers shared by the quiz submission and results page.
export type ReviewQuestion = {
  questionId: string;
  number: number;
  prompt: string;
  selectedLabel: string;
  correctLabel: string;
  isCorrect: boolean;
  explanation: string | null;
  lessonId: string | null;
};

export type QuestionForReview = { id: string; prompt: string };
export type OptionForReview = { question_id: string; option_key: string; label: string };
export type KeyForReview = {
  question_id: string;
  correct_option_key: string;
  explanation?: string | null;
  review_lesson_id?: string | null;
};

export function buildQuizReview(
  questions: QuestionForReview[],
  options: OptionForReview[],
  keys: KeyForReview[],
  answers: Record<string, unknown>,
  strict: boolean,
): ReviewQuestion[] {
  const keyMap = new Map(keys.map((key) => [key.question_id, key]));
  const optionMap = new Map(options.map((option) => [
    option.question_id + ":" + option.option_key, option.label,
  ]));
  const review: ReviewQuestion[] = [];
  for (const [index, question] of questions.entries()) {
    // Legacy attempts only include questions that were actually submitted.
    if (!Object.prototype.hasOwnProperty.call(answers, question.id)) {
      if (strict) throw new Error("A question has no submitted answer.");
      continue;
    }
    const selectedKey = answers[question.id];
    const key = keyMap.get(question.id);
    const correctLabel = key && optionMap.get(question.id + ":" + key.correct_option_key);
    const selectedLabel = typeof selectedKey === "string"
      ? optionMap.get(question.id + ":" + selectedKey)
      : undefined;
    if (!key || !correctLabel || !selectedLabel) {
      if (strict) throw new Error("A question has an invalid answer or grading key.");
      continue;
    }
    review.push({
      questionId: question.id,
      number: index + 1,
      prompt: question.prompt,
      selectedLabel,
      correctLabel,
      isCorrect: selectedKey === key.correct_option_key,
      explanation: key.explanation?.trim() || null,
      lessonId: key.review_lesson_id ?? null,
    });
  }
  return review;
}

export function calculateQuizScore(review: ReviewQuestion[]): number | null {
  return review.length
    ? Math.round(100 * review.filter((question) => question.isCorrect).length / review.length)
    : null;
}

// Only trust well-formed server snapshots (the database disallows client writes).
export function isQuizReview(value: unknown): value is ReviewQuestion[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) =>
    item && typeof item === "object" &&
    typeof item.questionId === "string" &&
    Number.isInteger(item.number) && item.number > 0 &&
    typeof item.prompt === "string" &&
    typeof item.selectedLabel === "string" &&
    typeof item.correctLabel === "string" &&
    typeof item.isCorrect === "boolean" &&
    (item.explanation === null || typeof item.explanation === "string") &&
    (item.lessonId === null || typeof item.lessonId === "string"),
  );
}
