import { DashboardAccessError, loadLearningDashboard } from "@/lib/learningDashboard";
import { csv, matchingCells, questionStats, statusText, studentName, teamLabel } from "@/lib/learningDashboardModel";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const type = params.get("type") || "progress";
  if (!["progress", "attempts", "questions", "lessons"].includes(type)) return new Response("Invalid report type", { status: 400 });
  const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
  try {
    // Layout authentication does not apply to route handlers. The shared loader verifies role here again.
    const data = await loadLearningDashboard(Object.fromEntries(params.entries()));
    const rows = matchingCells(data);
    const courseTitle = (id: string) => data.courses.find(c => c.id === id)?.title ?? "";
    const teamTitle = (id: string | null) => teamLabel(data.teams.find(t => t.id === id));
    let report: (string | number | boolean | null | undefined)[][];
    if (type === "attempts") {
      report = [["Student", "Team", "Course", "Module", "Attempt date (UTC)", "Score (%)", "Passed", "Review source", "Missed questions (review)", "Missed question details"]];
      for (const { student, module, value } of rows) for (const a of value.attempts) {
        const review = data.reviews.get(a.id);
        const missed = review?.questions.filter(q => !q.isCorrect) ?? [];
        report.push([studentName(student), teamTitle(student.team_id), courseTitle(module.course_id), module.title, a.created_at, a.score, a.passed,
          review?.source ?? "unavailable", review?.questions.length ? missed.length : null,
          missed.map(q => q.prompt + "\nStudent: " + q.selectedLabel + "\nCorrect: " + q.correctLabel + "\nExplanation: " + (q.explanation ?? "")).join("\n\n")]);
      }
    } else if (type === "questions") {
      report = [["Course", "Module", "Question", "Correct answer", "Missed responses", "Total responses", "Miss rate (%)", "Students who missed", "Students answering", "Responses reconstructed from current quiz"]];
      for (const q of questionStats(rows.flatMap(r => r.value.attempts), data.reviews)) {
        const module = data.modules.find(m => m.id === q.moduleId);
        report.push([courseTitle(module?.course_id ?? ""), module?.title, q.prompt, q.correct, q.misses, q.responses, q.rate, q.studentsMissed, q.students, q.historicalResponses]);
      }
    } else if (type === "lessons") {
      report = [["Student", "Team", "Course", "Module", "Lesson", "Completed", "Completion date (UTC)"]];
      for (const { student, module, value } of rows) for (const lesson of value.lessons) report.push([studentName(student), teamTitle(student.team_id), courseTitle(module.course_id), module.title, lesson.title, value.completed.has(lesson.id), value.completed.get(lesson.id)]);
    } else {
      report = [["Student", "Team", "Course", "Module", "Published", "Exam status", "Passing score (%)", "Best score (%)", "Latest score (%)", "Latest attempt (UTC)", "First pass (UTC)", "Attempts", "Lessons completed", "Published lessons"]];
      for (const { student, module, value } of rows) report.push([studentName(student), teamTitle(student.team_id), courseTitle(module.course_id), module.title, module.published && data.courses.some(c => c.id === module.course_id && c.published), statusText[value.status], module.passing_score, value.best, value.latest?.score, value.latest?.created_at, value.firstPassed?.created_at, value.attempts.length, value.completedLessons, value.lessons.length]);
    }
    return new Response(csv(report), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="REACT-learning-' + type + '.csv"' } });
  } catch (error) {
    if (error instanceof DashboardAccessError) return new Response("Administrator access required.", { status: error.status, headers });
    return new Response("Unable to load learning report. Please try again.", { status: 500, headers });
  }
}
