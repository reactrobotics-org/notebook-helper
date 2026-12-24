// Server-only: every dashboard and download request independently authenticates an administrator.
import "server-only";
import { createClient } from "@/utils/supabase/server";
import { buildQuizReview, calculateQuizScore, isQuizReview, type KeyForReview, type OptionForReview } from "./quizReview";
import {
  filterModules, filterStudents, isAdminRole, parseFilters, studentName,
  type Attempt, type Course, type DashboardData, type Lesson, type LessonProgress,
  type Module, type Question, type Review, type Student, type Team,
} from "./learningDashboardModel";

export class DashboardAccessError extends Error {
  constructor(public readonly status: 401 | 403) { super("Administrator access required."); }
}

export async function requireDashboardAdmin() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new DashboardAccessError(401);
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("role").eq("id", user.id).maybeSingle();
  if (profileError || !isAdminRole(profile?.role)) throw new DashboardAccessError(403);
  return supabase;
}

type QueryResult<T> = { data: T[] | null; error: { message: string } | null };
async function readRows<T>(query: (from: number, to: number) => PromiseLike<QueryResult<T>>): Promise<T[]> {
  const result: T[] = [];
  const limit = 500;
  for (let from = 0; ; from += limit) {
    const { data, error } = await query(from, from + limit - 1);
    if (error) throw new Error("Learning dashboard data could not be loaded. Please try again.");
    if (!data) throw new Error("Learning dashboard data could not be loaded.");
    result.push(...data);
    if (data.length < limit) return result;
  }
}

function chunks<T>(items: T[], size = 80): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

export async function loadLearningDashboard(raw: Record<string, string | string[] | undefined>): Promise<DashboardData> {
  const supabase = await requireDashboardAdmin();
  const filters = parseFilters(raw);
  // Read student records with the authenticated administrator's existing RLS policies.
  const [students, teams, courses, modules, lessons, questions] = await Promise.all([
    readRows<Student>((a, b) => supabase.from("profiles").select("id,full_name,username,team_id").ilike("role", "student").order("id").range(a, b)),
    readRows<Team>((a, b) => supabase.from("teams").select("id,team_number,team_name").order("id").range(a, b)),
    readRows<Course>((a, b) => supabase.from("learning_courses").select("id,title,slug,published,sort_order").order("sort_order").order("id").range(a, b)),
    readRows<Module>((a, b) => supabase.from("learning_modules").select("id,course_id,title,slug,published,passing_score,sort_order").order("sort_order").order("id").range(a, b)),
    readRows<Lesson>((a, b) => supabase.from("learning_lessons").select("id,module_id,title,slug,published,sort_order").order("sort_order").order("id").range(a, b)),
    readRows<Question>((a, b) => supabase.from("learning_questions").select("id,module_id,prompt,sort_order,published").order("sort_order").order("id").range(a, b)),
  ]);
  students.sort((a, b) => studentName(a).localeCompare(studentName(b), "en", { sensitivity: "base" }));
  teams.sort((a, b) => a.team_number.localeCompare(b.team_number, "en", { numeric: true }));
  const selectedStudents = filterStudents(students, filters);
  const selectedModules = filterModules(modules, courses, filters);
  const moduleIds = new Set(selectedModules.map(m => m.id));
  const visibleLessons = lessons.filter(l => moduleIds.has(l.module_id));
  const lessonIds = new Set(visibleLessons.map(l => l.id));
  const visibleQuestions = questions.filter(q => moduleIds.has(q.module_id));
  const attempts: Attempt[] = [];
  const progress: LessonProgress[] = [];
  if (moduleIds.size && selectedStudents.length) {
    // Explicit student and module scope, on top of RLS; page every query so busy classes aren't truncated.
    for (const ids of chunks(selectedStudents.map(s => s.id))) {
      const [attemptRows, lessonRows] = await Promise.all([
        readRows<Attempt>((a, b) => supabase.from("learning_quiz_attempts")
          .select("id,user_id,module_id,score,passed,created_at,answers,review")
          .in("user_id", ids).order("id").range(a, b)),
        readRows<LessonProgress>((a, b) => supabase.from("learning_lesson_progress")
          .select("user_id,lesson_id,completed_at").in("user_id", ids).order("user_id").order("lesson_id").range(a, b)),
      ]);
      attempts.push(...attemptRows.filter(a => moduleIds.has(a.module_id)));
      progress.push(...lessonRows.filter(p => lessonIds.has(p.lesson_id)));
    }
  }
  attempts.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));

  const reviews = new Map<string, Review>();
  const legacy = attempts.filter(a => !isQuizReview(a.review));
  // Legacy attempts were stored as option keys, not immutable prompt/answer snapshots.
  // Only compare actually submitted, still-existing published questions from the same module.
  const qById = new Map(visibleQuestions.filter(q => q.published).map(q => [q.id, q]));
  const eligible = new Set<string>();
  for (const a of legacy) if (a.answers && typeof a.answers === "object" && !Array.isArray(a.answers)) {
    for (const id of Object.keys(a.answers)) if (qById.get(id)?.module_id === a.module_id) eligible.add(id);
  }
  const options: OptionForReview[] = [];
  const keys: KeyForReview[] = [];
  // The signed-in administrator is allowed to see keys by existing RLS;
  // only use keys for real, already-recorded attempts, never send raw keys to the UI.
  for (const ids of chunks([...eligible])) {
    const [o, k] = await Promise.all([
      readRows<OptionForReview>((a, b) => supabase.from("learning_question_options").select("question_id,option_key,label").in("question_id", ids).order("question_id").order("option_key").range(a, b)),
      readRows<KeyForReview>((a, b) => supabase.from("learning_answer_keys").select("question_id,correct_option_key,explanation,review_lesson_id").in("question_id", ids).order("question_id").range(a, b)),
    ]);
    options.push(...o); keys.push(...k);
  }
  for (const a of attempts) {
    if (isQuizReview(a.review)) {
      reviews.set(a.id, { source: "saved", questions: a.review, incomplete: false });
      continue;
    }
    if (!a.answers || typeof a.answers !== "object" || Array.isArray(a.answers)) {
      reviews.set(a.id, { source: "unavailable", questions: [], incomplete: true });
      continue;
    }
    const answers = a.answers as Record<string, unknown>;
    const qs = visibleQuestions.filter(q => q.published && q.module_id === a.module_id && Object.prototype.hasOwnProperty.call(answers, q.id));
    const review = buildQuizReview(qs, options, keys, answers, false);
    reviews.set(a.id, {
      source: review.length ? "current" : "unavailable", questions: review,
      incomplete: review.length !== Object.keys(answers).length || calculateQuizScore(review) !== a.score,
    });
  }
  return { filters, teams, students, selectedStudents, courses, modules, selectedModules, lessons: visibleLessons, questions: visibleQuestions, attempts, progress, reviews };
}
