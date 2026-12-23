import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, Eye, RotateCcw, XCircle } from "lucide-react";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import {
  buildQuizReview,
  calculateQuizScore,
  isQuizReview,
  type ReviewQuestion,
} from "@/lib/quizReview";

type Query = { attempt?: string; review?: string; result?: string; error?: string };
type QuizContext = Awaited<ReturnType<typeof getQuizContext>>;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getQuizContext(courseSlug: string, moduleSlug: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isReviewer = (profile?.role ?? "").toLowerCase() === "reviewer";
  let courseQuery = supabase.from("learning_courses")
    .select("id, title, published").eq("slug", courseSlug);
  if (!isReviewer) courseQuery = courseQuery.eq("published", true);
  const { data: course } = await courseQuery.maybeSingle();
  if (!course) notFound();

  let moduleQuery = supabase.from("learning_modules")
    .select("id, title, passing_score, published").eq("course_id", course.id).eq("slug", moduleSlug);
  if (!isReviewer) moduleQuery = moduleQuery.eq("published", true);
  const { data: module } = await moduleQuery.maybeSingle();
  if (!module) notFound();

  return { supabase, user, isReviewer, course, module };
}

async function getLessons(ctx: QuizContext) {
  let query = ctx.supabase.from("learning_lessons")
    .select("id, slug, title").eq("module_id", ctx.module.id)
    .order("sort_order", { ascending: true });
  if (!ctx.isReviewer) query = query.eq("published", true);
  const { data, error } = await query;
  if (error) throw new Error("Unable to load the module lessons.");
  return data ?? [];
}

async function requireCompletedLessons(ctx: QuizContext, modulePath: string) {
  if (ctx.isReviewer) return;
  const lessons = await getLessons(ctx);
  const lessonIds = lessons.map((lesson) => lesson.id);
  if (!lessonIds.length) redirect(modulePath);
  const { data: progress, error } = await ctx.supabase.from("learning_lesson_progress")
    .select("lesson_id").eq("user_id", ctx.user.id).in("lesson_id", lessonIds);
  const completed = new Set((progress ?? []).map((row) => row.lesson_id));
  if (error || !lessonIds.every((id) => completed.has(id))) redirect(modulePath);
}

// Student-readable question and option content only. Never fetch keys for an unsubmitted test.
async function getQuizContent(ctx: QuizContext) {
  let questionQuery = ctx.supabase.from("learning_questions")
    .select("id, prompt, published, sort_order").eq("module_id", ctx.module.id)
    .order("sort_order", { ascending: true }).order("id", { ascending: true });
  if (!ctx.isReviewer) questionQuery = questionQuery.eq("published", true);
  const { data: questions, error: questionError } = await questionQuery;
  if (questionError) throw new Error("Unable to load quiz questions.");
  const questionIds = (questions ?? []).map((question) => question.id);
  const { data: options, error: optionError } = questionIds.length
    ? await ctx.supabase.from("learning_question_options")
      .select("id, question_id, option_key, label, sort_order")
      .in("question_id", questionIds).order("sort_order", { ascending: true })
    : { data: [], error: null };
  if (optionError) throw new Error("Unable to load answer choices.");
  return { questions: questions ?? [], options: options ?? [] };
}

async function getKeys(questionIds: string[]) {
  if (questionIds.length === 0) return [];
  const { data, error } = await createAdminClient().from("learning_answer_keys")
    .select("question_id, correct_option_key, explanation, review_lesson_id")
    .in("question_id", questionIds);
  if (error) throw new Error("Unable to load the grading keys.");
  return data ?? [];
}

async function submitQuiz(formData: FormData) {
  "use server";
  const courseSlug = String(formData.get("course_slug") ?? "");
  const moduleSlug = String(formData.get("module_slug") ?? "");
  const moduleId = String(formData.get("module_id") ?? "");
  if (!courseSlug || !moduleSlug || !moduleId) return;
  const ctx = await getQuizContext(courseSlug, moduleSlug);
  if (ctx.module.id !== moduleId) notFound();
  const modulePath = `/learning/${courseSlug}/${moduleSlug}`;
  await requireCompletedLessons(ctx, modulePath);

  const { questions, options } = await getQuizContent(ctx);
  if (!questions.length) redirect(`${modulePath}?error=no_quiz`);

  const answers: Record<string, string> = Object.fromEntries(questions.map((question) =>
    [question.id, String(formData.get(`q_${question.id}`) ?? "")],
  ));
  let review: ReviewQuestion[] = [];
  try {
    review = buildQuizReview(questions, options, await getKeys(questions.map(q => q.id)), answers, true);
  } catch {
    // Do not record a misleading score if the quiz changed or has a missing answer key.
    redirect(`${modulePath}/quiz?error=invalid_quiz`);
  }
  const score = calculateQuizScore(review);
  if (score === null) redirect(`${modulePath}/quiz?error=invalid_quiz`);
  const passed = score >= ctx.module.passing_score;

  // Insert the server-generated result and immutable feedback together.
  // The server-only admin client is used only after validating the signed-in user,
  // requested module, lesson completion, selected choices, and grading keys.
  const { data: attempt, error } = await createAdminClient().from("learning_quiz_attempts")
    .insert({ user_id: ctx.user.id, module_id: ctx.module.id, score, passed, answers, review })
    .select("id").single();
  if (error || !attempt) redirect(`${modulePath}/quiz?error=save_failed`);

  revalidatePath("/learning");
  revalidatePath(`/learning/${courseSlug}`);
  revalidatePath(modulePath);
  redirect(`${modulePath}/quiz?attempt=${attempt.id}`);
}

function QuestionReview({ question, modulePath, lesson }: {
  question: ReviewQuestion;
  modulePath: string;
  lesson?: { slug: string; title: string };
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-500">Question {question.number}</span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ${question.isCorrect ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
          {question.isCorrect ? <CheckCircle2 size={16} aria-hidden /> : <XCircle size={16} aria-hidden />}
          {question.isCorrect ? "Correct" : "Missed"}
        </span>
      </div>
      <h3 className="mt-3 text-lg font-bold text-[#1C1F23]">{question.prompt}</h3>
      <div className={`mt-4 rounded-xl border p-3 ${question.isCorrect ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"}`}>
        <p className="text-sm font-bold text-slate-700">Your answer</p>
        <p className="mt-1 break-words text-slate-900">{question.selectedLabel}</p>
      </div>
      {!question.isCorrect && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-sm font-bold text-emerald-900">Correct answer</p>
          <p className="mt-1 break-words text-slate-900">{question.correctLabel}</p>
        </div>
      )}
      <div className="mt-4">
        <h4 className="font-bold text-slate-900">Why this is correct</h4>
        <p className="mt-1 leading-relaxed text-slate-700">
          {question.explanation || "A written explanation has not been added yet. Review the lesson to understand the correct answer."}
        </p>
      </div>
      <Link href={lesson ? `${modulePath}?lesson=${encodeURIComponent(lesson.slug)}` : modulePath}
        className="mt-4 inline-flex font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950">
        {lesson ? `Review lesson: ${lesson.title}` : "Review module lessons"} →
      </Link>
    </article>
  );
}

async function ResultsPage({ ctx, modulePath, coursePath, attemptId }: {
  ctx: QuizContext;
  modulePath: string;
  coursePath: string;
  attemptId?: string;
}) {
  // Never trust the score in a URL, a user ID from the browser, or another person's attempt.
  let attemptQuery = ctx.supabase.from("learning_quiz_attempts")
    .select("id, score, passed, created_at, answers, review")
    .eq("module_id", ctx.module.id).eq("user_id", ctx.user.id);
  if (attemptId) {
    if (!uuidPattern.test(attemptId)) notFound();
    attemptQuery = attemptQuery.eq("id", attemptId);
  }
  const { data: attempt, error } = await attemptQuery.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("Unable to load your quiz result.");
  if (!attempt) notFound();

  const savedReview: unknown = attempt.review;
  const snapshot = isQuizReview(savedReview);
  let review: ReviewQuestion[] = isQuizReview(savedReview) ? savedReview : [];
  let reviewError = false;
  if (!snapshot && attempt.answers && typeof attempt.answers === "object" && !Array.isArray(attempt.answers)) {
    try {
      // Older attempts have only selected option keys; explain against today's
      // accessible questions and clearly label this as a reconstruction.
      const { questions, options } = await getQuizContent(ctx);
      const attempted = questions.filter(q => Object.prototype.hasOwnProperty.call(attempt.answers, q.id));
      review = buildQuizReview(attempted, options, await getKeys(attempted.map(q => q.id)), attempt.answers, false);
    } catch {
      reviewError = true;
    }
  }
  const lessons = await getLessons(ctx);
  const lessonById = new Map<string, { id: string; slug: string; title: string }>(lessons.map(lesson => [lesson.id, lesson]));
  const missed = review.filter(question => !question.isCorrect);
  const correct = review.filter(question => question.isCorrect);
  const comparisonChanged = !snapshot && (review.length !== Object.keys(attempt.answers ?? {}).length || calculateQuizScore(review) !== attempt.score);
  return (
    <main className="min-h-dvh bg-[#F5F7FA] p-4 sm:p-6 md:p-8">
      <div className="mx-auto max-w-3xl">
        <Link href={modulePath} className="font-semibold text-slate-600 hover:text-black">← Back to lessons</Link>
        {ctx.isReviewer && (
          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
            <Eye size={22} aria-hidden /> <div><strong>BOARD PREVIEW</strong><p className="text-sm">This result applies only to the reviewer account.</p></div>
          </div>
        )}
        <div className="mt-5 rounded-2xl bg-white p-6 text-center shadow sm:p-8">
          {attempt.passed ? <CheckCircle2 size={60} className="mx-auto text-emerald-600" aria-hidden /> : <XCircle size={60} className="mx-auto text-rose-600" aria-hidden />}
          <h1 className="mt-4 text-3xl font-bold text-[#1C1F23]">{attempt.passed ? "Module passed!" : "Keep working on it"}</h1>
          <div className="mt-2 text-5xl font-bold text-[#1C1F23]">{attempt.score}%</div>
          <p className="mt-3 text-sm text-slate-500">
            {ctx.module.title} · {new Date(attempt.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })}
          </p>
          <p className="mt-4 text-slate-600">
            {attempt.passed ? "You passed this attempt. Review your answers to keep learning." : `You need ${ctx.module.passing_score}% to pass. Review the questions you missed, then try again.`}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href={coursePath} className="rounded-xl border border-slate-300 px-5 py-3 font-bold text-slate-800">Course overview</Link>
            <Link href={modulePath} className="rounded-xl border border-slate-300 px-5 py-3 font-bold text-slate-800">Review lessons</Link>
            <Link href={`${modulePath}/quiz`} className="inline-flex items-center gap-2 rounded-xl bg-[#8ED4FF] px-5 py-3 font-bold text-[#1C1F23]">
              <RotateCcw size={18} aria-hidden /> Try again
            </Link>
          </div>
        </div>
        <section className="mt-8" aria-labelledby="review-heading">
          <h2 id="review-heading" className="text-2xl font-bold text-[#1C1F23]">Review your answers</h2>
          {!snapshot && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              This attempt was taken before detailed feedback was saved. These answers are compared with the current quiz; your recorded score above has not changed.
              {comparisonChanged && " Some questions or answers may have changed, so this review may not match the original grading."}
            </p>
          )}
          {reviewError || !review.length ? (
            <p className="mt-4 rounded-xl border border-slate-200 bg-white p-5 text-slate-700">Question-by-question feedback is unavailable for this attempt. You can still review the lessons or take the current test.</p>
          ) : (
            <>
              <p className="mt-3 font-semibold text-slate-700">{correct.length} correct · {missed.length} missed {snapshot ? "" : "(current review)"}</p>
              {missed.length > 0 ? (
                <div className="mt-4 space-y-4">
                  <h3 className="text-lg font-bold text-rose-800">Questions to review</h3>
                  {missed.map(question => <QuestionReview key={question.questionId} question={question} modulePath={modulePath} lesson={question.lessonId ? lessonById.get(question.lessonId) : undefined} />)}
                </div>
              ) : <p className="mt-4 rounded-xl bg-emerald-50 p-4 font-semibold text-emerald-900">No missed questions in this review!</p>}
              {correct.length > 0 && (
                <details className="mt-6 rounded-2xl border border-slate-200 bg-white p-5" open={missed.length === 0}>
                  <summary className="cursor-pointer font-bold text-emerald-800">Correct answers ({correct.length})</summary>
                  <div className="mt-4 space-y-3">
                    {correct.map(question => <QuestionReview key={question.questionId} question={question} modulePath={modulePath} lesson={question.lessonId ? lessonById.get(question.lessonId) : undefined} />)}
                  </div>
                </details>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

export default async function QuizPage({ params, searchParams }: {
  params: Promise<{ courseSlug: string; moduleSlug: string }>;
  searchParams?: Promise<Query>;
}) {
  const { courseSlug, moduleSlug } = await params;
  const query = await searchParams;
  const ctx = await getQuizContext(courseSlug, moduleSlug);
  const modulePath = `/learning/${courseSlug}/${moduleSlug}`;
  // Historical result access is independent of whether new lessons were added
  // later. The course/module must still be accessible and the attempt must be theirs.
  if (query?.attempt || query?.review === "latest" || query?.result) {
    if (query.attempt && typeof query.attempt !== "string") notFound();
    return <ResultsPage ctx={ctx} modulePath={modulePath} coursePath={`/learning/${courseSlug}`} attemptId={query.attempt} />;
  }
  await requireCompletedLessons(ctx, modulePath);
  const { questions, options } = await getQuizContent(ctx);

  return (
    <main className="min-h-dvh bg-[#F5F7FA] p-6 md:p-8">
      <div className="mx-auto max-w-3xl">
        <Link href={modulePath} className="font-semibold text-slate-600 hover:text-black">← Back to lessons</Link>
        {ctx.isReviewer && (
          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-900">
            <Eye size={22} aria-hidden /> <div><strong>BOARD PREVIEW</strong><p className="text-sm">Draft test questions are visible.</p></div>
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <h1 className="text-4xl font-bold text-[#1C1F23]">{ctx.module.title} Test</h1>
          {ctx.isReviewer && !ctx.module.published && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">DRAFT MODULE</span>}
        </div>
        <p className="mt-2 text-slate-600">Choose the best answer for every question. A score of {ctx.module.passing_score}% or better passes this module. After submitting, you can review your answers and explanations.</p>
        {query?.error && (
          <div role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 font-semibold text-rose-700">
            {query.error === "invalid_quiz" ? "The quiz or an answer changed before it could be graded. Please check your answers and try again. Tell a mentor if this continues." : "Your attempt could not be saved. Please try again."}
          </div>
        )}
        {questions.length === 0 ? <div className="mt-8 rounded-2xl bg-white p-7 text-slate-600 shadow">No test questions have been created for this module yet.</div> : (
          <form action={submitQuiz} className="mt-8 space-y-6">
            <input type="hidden" name="course_slug" value={courseSlug} />
            <input type="hidden" name="module_slug" value={moduleSlug} />
            <input type="hidden" name="module_id" value={ctx.module.id} />
            {questions.map((question, index) => (
              <fieldset key={question.id} className="rounded-2xl bg-white p-6 shadow">
                <legend className="sr-only">Question {index + 1}</legend>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="text-xl font-bold text-[#1C1F23]">{index + 1}. {question.prompt}</h2>
                  {ctx.isReviewer && !question.published && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">DRAFT</span>}
                </div>
                <div className="mt-5 space-y-3">
                  {options.filter(option => option.question_id === question.id).map(option => (
                    <label key={option.id} className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-4 hover:bg-slate-50">
                      <input required type="radio" name={`q_${question.id}`} value={option.option_key} className="mt-1 h-4 w-4" />
                      <span className="font-medium text-slate-700">{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <button type="submit" className="w-full rounded-xl bg-[#1C1F23] px-6 py-4 text-lg font-bold text-white hover:bg-black">{ctx.isReviewer ? "Submit Preview Test" : "Submit test"}</button>
          </form>
        )}
      </div>
    </main>
  );
}
