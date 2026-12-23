-- Additive quiz-feedback migration for existing REACT Learning databases.
-- Answer explanations remain in the already private answer-key table.
alter table public.learning_answer_keys
  add column if not exists explanation text,
  add column if not exists review_lesson_id uuid references public.learning_lessons(id) on delete set null;

-- Snapshot of the actual graded questions, labels, explanation and lesson ID.
-- Existing attempts retain NULL here and are reviewed against the current quiz.
alter table public.learning_quiz_attempts
  add column if not exists review jsonb check (review is null or jsonb_typeof(review) = 'array');

-- Keep the existing own-attempt policy for older clients during rollout, but
-- prohibit clients from forging server-generated review snapshots.
alter policy "Students create own quiz attempts" on public.learning_quiz_attempts
  with check (user_id = auth.uid() and review is null);
