import type { ReviewQuestion } from "./quizReview";

export type Student = { id: string; full_name: string | null; username: string | null; team_id: string | null };
export type Team = { id: string; team_number: string; team_name: string | null };
export type Course = { id: string; title: string; slug: string; published: boolean; sort_order: number };
export type Module = { id: string; course_id: string; title: string; slug: string; published: boolean; passing_score: number; sort_order: number };
export type Lesson = { id: string; module_id: string; title: string; slug: string; sort_order: number; published: boolean };
export type Question = { id: string; module_id: string; prompt: string; sort_order: number; published: boolean };
export type Attempt = { id: string; user_id: string; module_id: string; score: number; passed: boolean; created_at: string; answers: unknown; review: unknown };
export type LessonProgress = { user_id: string; lesson_id: string; completed_at: string };
export type Review = { source: "saved" | "current" | "unavailable"; questions: ReviewQuestion[]; incomplete: boolean };
export type Filters = { team: string; student: string; course: string; module: string; search: string; status: string; drafts: string };
export type DashboardData = {
  filters: Filters;
  teams: Team[];
  students: Student[];
  selectedStudents: Student[];
  courses: Course[];
  modules: Module[];
  selectedModules: Module[];
  lessons: Lesson[];
  questions: Question[];
  attempts: Attempt[];
  progress: LessonProgress[];
  reviews: Map<string, Review>;
};

export const dashboardPath = "/admin/learning/progress";
export const filterKeys = ["team", "student", "course", "module", "search", "status", "drafts"] as const;

export function isAdminRole(role: unknown): boolean {
  return typeof role === "string" && role.toLowerCase() === "admin";
}

export function parseFilters(params: Record<string, string | string[] | undefined>): Filters {
  const get = (key: keyof Filters) => { const value = params[key]; return typeof value === "string" ? value.slice(0, 160).trim() : ""; };
  return {
    team: get("team"), student: get("student"), course: get("course"),
    module: get("module"), search: get("search"),
    status: ["passed", "needs-work", "not-taken"].includes(get("status")) ? get("status") : "",
    drafts: get("drafts") === "1" ? "1" : "",
  };
}

export function filterUrl(filters: Filters, overrides: Partial<Filters> = {}, exportType?: string): string {
  const params = new URLSearchParams();
  const merged = { ...filters, ...overrides };
  for (const key of filterKeys) if (merged[key]) params.set(key, merged[key]);
  if (exportType) params.set("type", exportType);
  const query = params.toString();
  return dashboardPath + (exportType ? "/export" : "") + (query ? "?" + query : "");
}

export function studentName(student: Student): string {
  return student.full_name?.trim() || (student.username ? "@" + student.username : "Unnamed student");
}

export function teamLabel(team?: Team): string {
  return team ? [team.team_number, team.team_name].filter(Boolean).join(" · ") : "Unassigned";
}

export function filterStudents(students: Student[], filters: Filters): Student[] {
  const search = filters.search.toLowerCase();
  return students.filter(s =>
    (!filters.team || (filters.team === "unassigned" ? !s.team_id : s.team_id === filters.team)) &&
    (!filters.student || s.id === filters.student) &&
    (!search || (studentName(s) + " " + (s.username ?? "")).toLowerCase().includes(search))
  );
}

export function isLiveModule(module: Module, courses: Course[]): boolean {
  return module.published && courses.some(c => c.id === module.course_id && c.published);
}

export function filterModules(modules: Module[], courses: Course[], filters: Filters): Module[] {
  return modules.filter(m =>
    (filters.drafts === "1" || isLiveModule(m, courses)) &&
    (!filters.course || m.course_id === filters.course) &&
    (!filters.module || m.id === filters.module)
  );
}

export type ExamStatus = "passed" | "needs-work" | "not-taken" | "unavailable";
export type Cell = {
  status: ExamStatus;
  attempts: Attempt[];
  best: number | null;
  latest: Attempt | null;
  firstPassed: Attempt | null;
  completedLessons: number;
  lessons: Lesson[];
  completed: Map<string, string>;
};

export const statusText: Record<ExamStatus, string> = {
  passed: "Passed", "needs-work": "Needs improvement", "not-taken": "Not taken", unavailable: "No published test",
};

export function indexDashboard(data: DashboardData) {
  const byCell = new Map<string, Attempt[]>();
  for (const a of data.attempts) {
    const key = a.user_id + ":" + a.module_id;
    const list = byCell.get(key) ?? [];
    list.push(a);
    byCell.set(key, list);
  }
  for (const list of byCell.values()) list.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const byStudent = new Map<string, Map<string, string>>();
  for (const row of data.progress) {
    const map = byStudent.get(row.user_id) ?? new Map<string, string>();
    map.set(row.lesson_id, row.completed_at);
    byStudent.set(row.user_id, map);
  }
  const lessonByModule = new Map<string, Lesson[]>();
  for (const l of data.lessons.filter(l => l.published)) {
    const list = lessonByModule.get(l.module_id) ?? [];
    list.push(l);
    lessonByModule.set(l.module_id, list);
  }
  const publishedTests = new Set(data.questions.filter(q => q.published).map(q => q.module_id));
  function cell(student: Student, module: Module): Cell {
    const attempts = byCell.get(student.id + ":" + module.id) ?? [];
    const completed = byStudent.get(student.id) ?? new Map<string, string>();
    const lessons = lessonByModule.get(module.id) ?? [];
    const firstPassed = [...attempts].reverse().find(a => a.passed) ?? null;
    const available = isLiveModule(module, data.courses) && publishedTests.has(module.id);
    const status: ExamStatus = firstPassed ? "passed" : attempts.length ? "needs-work" : available ? "not-taken" : "unavailable";
    return {
      status, attempts, latest: attempts[0] ?? null, firstPassed,
      best: attempts.length ? attempts.reduce((best, a) => Math.max(best, a.score), -Infinity) : null,
      completedLessons: lessons.filter(l => completed.has(l.id)).length, lessons, completed,
    };
  }
  return { cell };
}

export function matchingCells(data: DashboardData) {
  const { cell } = indexDashboard(data);
  const rows = [];
  for (const student of data.selectedStudents) for (const module of data.selectedModules) {
    const value = cell(student, module);
    if (!data.filters.status || data.filters.status === value.status) rows.push({ student, module, value });
  }
  return rows;
}

export type QuestionStat = {
  moduleId: string; prompt: string; correct: string; responses: number; misses: number;
  students: number; studentsMissed: number; historicalResponses: number; rate: number;
};

export function questionStats(attempts: Attempt[], reviews: Map<string, Review>): QuestionStat[] {
  const grouped = new Map<string, Omit<QuestionStat, "students" | "studentsMissed" | "rate"> & { users: Set<string>; missed: Set<string> }>();
  for (const a of attempts) {
    const r = reviews.get(a.id);
    if (!r) continue;
    for (const q of r.questions) {
      // Separate prompt/answer versions rather than combining changed question wording or keys.
      const key = JSON.stringify([a.module_id, q.questionId, q.prompt, q.correctLabel]);
      const row = grouped.get(key) ?? { moduleId: a.module_id, prompt: q.prompt, correct: q.correctLabel, responses: 0, misses: 0, historicalResponses: 0, users: new Set<string>(), missed: new Set<string>() };
      row.responses++;
      row.users.add(a.user_id);
      if (r.source === "current") row.historicalResponses++;
      if (!q.isCorrect) { row.misses++; row.missed.add(a.user_id); }
      grouped.set(key, row);
    }
  }
  return [...grouped.values()].map(({ users, missed, ...r }) => ({
    ...r, students: users.size, studentsMissed: missed.size,
    rate: Math.round(100 * r.misses / r.responses),
  })).sort((a, b) => b.misses - a.misses || b.rate - a.rate || a.prompt.localeCompare(b.prompt));
}

export function csv(rows: (string | number | boolean | null | undefined)[][]): string {
  // Guard spreadsheet formula injection from student names, team labels, prompts, and answers.
  const quote = (value: (typeof rows)[number][number]) => {
    let text = value == null ? "" : String(value);
    if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  return "\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
