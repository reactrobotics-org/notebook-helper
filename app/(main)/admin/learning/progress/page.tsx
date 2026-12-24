import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardAccessError, loadLearningDashboard } from "@/lib/learningDashboard";
import {
  dashboardPath, filterUrl, isLiveModule, matchingCells, questionStats, statusText, studentName, teamLabel,
  type Attempt, type Cell, type DashboardData, type ExamStatus, type Module, type Review, type Student,
} from "@/lib/learningDashboardModel";

export const dynamic = "force-dynamic";
const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";
const statusStyle: Record<ExamStatus, string> = {
  passed: "bg-emerald-100 text-emerald-900", "needs-work": "bg-rose-100 text-rose-900",
  "not-taken": "bg-slate-100 text-slate-700", unavailable: "bg-slate-50 text-slate-500",
};
const date = (value?: string | null) => value ? new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : "—";
const dateTime = (value: string) => new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

function Status({ status, score }: { status: ExamStatus; score?: number | null }) {
  return <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold " + statusStyle[status]}>
    {status === "passed" ? "✓" : status === "needs-work" ? "!" : "—"} {statusText[status]}{score != null ? " · " + score + "%" : ""}
  </span>;
}
function Metric({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="text-sm font-semibold text-slate-600">{label}</div>
    <div className="mt-2 text-3xl font-bold tabular-nums text-[#1C1F23]">{value}</div>
    <p className="mt-2 text-xs text-slate-500">{detail}</p>
  </div>;
}
function ReviewDetail({ review, attempt, data, module }: { review?: Review; attempt: Attempt; data: DashboardData; module: Module }) {
  const missed = review?.questions.filter(q => !q.isCorrect) ?? [];
  const correct = review?.questions.filter(q => q.isCorrect) ?? [];
  const course = data.courses.find(c => c.id === module.course_id);
  return <details className="rounded-xl border border-slate-200 bg-white">
    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
      <span className="font-semibold text-slate-800">{dateTime(attempt.created_at)} ET</span>
      <span className="flex flex-wrap items-center gap-2">
        <Status status={attempt.passed ? "passed" : "needs-work"} score={attempt.score} />
        {review?.questions.length ? <span className="text-slate-600">{missed.length} missed</span> : <span className="text-slate-500">No question detail</span>}
        <span className="font-bold text-sky-800">Review answers</span>
      </span>
    </summary>
    <div className="space-y-3 border-t border-slate-200 p-4">
      {review?.source === "current" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Earlier attempt: answers compared with the current quiz; the original score is preserved.{review.incomplete ? " Some answers may have changed or cannot be compared." : ""}</p>}
      {!review?.questions.length && <p className="text-sm text-slate-600">Question-by-question feedback is unavailable for this attempt. Its recorded score is preserved.</p>}
      {missed.map(q => {
        const lesson = data.lessons.find(l => l.id === q.lessonId && l.module_id === module.id);
        return <article key={q.questionId} className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
          <p className="text-xs font-bold text-rose-800">Missed · Question {q.number}</p>
          <h4 className="mt-1 font-bold text-slate-900">{q.prompt}</h4>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-rose-100 p-3"><div className="text-xs font-bold text-rose-900">Student answered</div><p className="mt-1 text-sm text-slate-900">{q.selectedLabel}</p></div>
            <div className="rounded-lg bg-emerald-100 p-3"><div className="text-xs font-bold text-emerald-900">Correct answer</div><p className="mt-1 text-sm text-slate-900">{q.correctLabel}</p></div>
          </div>
          <p className="mt-3 text-sm text-slate-700"><strong>Explanation: </strong>{q.explanation || "No written explanation was saved."}</p>
          {lesson && course && <Link href={"/admin/learning/" + course.slug + "/" + module.slug + "/" + lesson.slug} className="mt-2 inline-block text-sm font-bold text-sky-800 underline">Review lesson: {lesson.title}</Link>}
        </article>;
      })}
      {!!correct.length && <details className="rounded-lg border border-emerald-200 p-3">
        <summary className="cursor-pointer text-sm font-bold text-emerald-800">Correct answers ({correct.length})</summary>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {correct.map(q => <li key={q.questionId} className="py-2"><strong>{q.prompt}</strong><p className="mt-1 text-emerald-800">{q.correctLabel}</p>{q.explanation && <p className="mt-1 text-slate-600">{q.explanation}</p>}</li>)}
        </ul>
      </details>}
    </div>
  </details>;
}
function StudentDetails({ student, entries, data }: { student: Student; entries: { module: Module; value: Cell }[]; data: DashboardData }) {
  const team = data.teams.find(t => t.id === student.team_id);
  return <section id="student-detail" className={panel}>
    <h2 className="text-2xl font-bold text-[#1C1F23]">{studentName(student)}</h2>
    <p className="mt-1 text-sm text-slate-600">{teamLabel(team)} · Test history and lesson completion</p>
    <div className="mt-5 space-y-5">
      {entries.map(({ module, value }) => {
        const course = data.courses.find(c => c.id === module.course_id);
        return <article key={module.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="text-xs font-semibold text-slate-500">{course?.title}</p><h3 className="text-lg font-bold">{module.title}</h3></div>
            <Status status={value.status} score={value.best} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-lg bg-white p-3"><p className="text-slate-500">Best score</p><strong>{value.best == null ? "—" : value.best + "%"}</strong></div>
            <div className="rounded-lg bg-white p-3"><p className="text-slate-500">Latest score</p><strong>{value.latest ? value.latest.score + "%" : "—"}</strong></div>
            <div className="rounded-lg bg-white p-3"><p className="text-slate-500">First passed</p><strong>{date(value.firstPassed?.created_at)}</strong></div>
            <div className="rounded-lg bg-white p-3"><p className="text-slate-500">Attempts</p><strong>{value.attempts.length}</strong></div>
          </div>
          <h4 className="mt-5 font-bold">Lessons completed · {value.completedLessons}/{value.lessons.length}</h4>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-sky-500" style={{ width: (value.lessons.length ? value.completedLessons / value.lessons.length * 100 : 0) + "%" }} /></div>
          {value.lessons.length ? <ul className="mt-3 divide-y divide-slate-200 rounded-lg bg-white px-3">
            {value.lessons.map(l => <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm"><span className="font-medium text-slate-800">{l.title}</span>{value.completed.has(l.id) ? <span className="font-semibold text-emerald-800">✓ {date(value.completed.get(l.id))}</span> : <span className="text-slate-500">Not completed</span>}</li>)}
          </ul> : <p className="mt-2 text-sm text-slate-500">No published lessons.</p>}
          <h4 className="mb-2 mt-5 font-bold">Exam attempts · newest first</h4>
          <div className="space-y-2">{value.attempts.length ? value.attempts.map(a => <ReviewDetail key={a.id} attempt={a} review={data.reviews.get(a.id)} data={data} module={module} />) : <p className="text-sm text-slate-500">No attempts recorded.</p>}</div>
        </article>;
      })}
    </div>
  </section>;
}
export default async function StudentLearningDashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let data: DashboardData;
  try { data = await loadLearningDashboard(await searchParams); }
  catch (error) {
    if (error instanceof DashboardAccessError) redirect(error.status === 401 ? "/login" : "/dashboard");
    throw error;
  }
  const { filters, students, teams, courses, modules, selectedModules } = data;
  const rows = matchingCells(data);
  const cells = new Map(rows.map(row => [row.student.id + ":" + row.module.id, row.value]));
  const studentIds = new Set(rows.map(r => r.student.id));
  const shownStudents = data.selectedStudents.filter(s => studentIds.has(s.id));
  const attempts = rows.flatMap(r => r.value.attempts);
  const passed = rows.filter(r => r.value.status === "passed").length;
  const needsWork = rows.filter(r => r.value.status === "needs-work").length;
  const notTaken = rows.filter(r => r.value.status === "not-taken").length;
  const lessonTotal = rows.reduce((sum, r) => sum + r.value.lessons.length, 0);
  const lessonDone = rows.reduce((sum, r) => sum + r.value.completedLessons, 0);
  const stats = questionStats(attempts, data.reviews);
  const missingReviews = attempts.filter(a => !data.reviews.get(a.id)?.questions.length).length;
  const historicReviews = attempts.filter(a => data.reviews.get(a.id)?.source === "current").length;
  const taken = rows.filter(r => r.value.attempts.length).length;
  const courseLabel = (module: Module) => courses.find(c => c.id === module.course_id)?.title ?? "Course";
  const selectedStudent = filters.student ? shownStudents.find(s => s.id === filters.student) : undefined;
  const teamsById = new Map(teams.map(t => [t.id, t]));
  const courseOptions = courses.filter(c => filters.drafts || c.published);
  const moduleOptions = modules.filter(m => filters.drafts || isLiveModule(m, courses));
  const selectedGroups = courses.map(course => ({ course, modules: selectedModules.filter(m => m.course_id === course.id) })).filter(g => g.modules.length);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <Link href="/admin/learning" className="text-sm font-semibold text-sky-800 hover:underline">← Curriculum editor</Link>
        <h1 className="mt-2 text-3xl font-bold text-[#1C1F23] sm:text-4xl">Student Learning Dashboard</h1>
        <p className="mt-2 text-slate-600">Monitor module tests, individual attempts, lesson completion, and questions students find difficult.</p>
      </div>
      <span className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Administrators only</span>
    </div>
    <section className={panel} aria-label="Dashboard filters">
      <form action={dashboardPath} method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-sm font-bold text-slate-700">Team
          <select className={field} name="team" defaultValue={filters.team}>
            <option value="">All teams</option><option value="unassigned">Unassigned students</option>
            {teams.map(t => <option key={t.id} value={t.id}>{teamLabel(t)}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold text-slate-700">Student
          <select className={field} name="student" defaultValue={filters.student}>
            <option value="">All students</option>{students.map(s => <option key={s.id} value={s.id}>{studentName(s)} · {s.team_id ? teamsById.get(s.team_id)?.team_number ?? "Unassigned" : "Unassigned"}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold text-slate-700">Search student name
          <input className={field} name="search" defaultValue={filters.search} placeholder="Name or username" />
        </label>
        <label className="text-sm font-bold text-slate-700">Course / program
          <select className={field} name="course" defaultValue={filters.course}>
            <option value="">All programs</option>{courseOptions.map(c => <option key={c.id} value={c.id}>{c.title}{!c.published ? " (draft)" : ""}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold text-slate-700">Module / exam
          <select className={field} name="module" defaultValue={filters.module}>
            <option value="">All modules</option>
            {moduleOptions.map(m => <option key={m.id} value={m.id}>{courseLabel(m)} — {m.title}{!isLiveModule(m, courses) ? " (draft)" : ""}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold text-slate-700">Exam status
          <select className={field} name="status" defaultValue={filters.status}>
            <option value="">Any status</option><option value="passed">Passed</option><option value="needs-work">Needs improvement</option><option value="not-taken">Not taken</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" name="drafts" value="1" defaultChecked={filters.drafts === "1"} className="h-4 w-4" /> Include unpublished courses and modules</label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-1 lg:col-span-2 lg:justify-end">
          <Link href={dashboardPath} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">Reset</Link>
          <button type="submit" className="rounded-lg bg-[#1C1F23] px-5 py-2 text-sm font-bold text-white">Apply filters</button>
        </div>
      </form>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {([["progress", "Progress"], ["attempts", "Exam attempts"], ["questions", "Question analysis"], ["lessons", "Lessons"]] as const).map(([type,label]) => <a key={type} href={filterUrl(filters, {}, type)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-sky-50">Download {label} CSV</a>)}
      </div>
      <p className="mt-2 text-xs text-slate-500">Exports match your filters and contain confidential student records.</p>
    </section>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric label="Students shown" value={shownStudents.length} detail={"of " + students.length + " student accounts"} />
      <Metric label="Exams taken" value={taken} detail={attempts.length + " total attempts (including retries)"} />
      <Metric label="Modules passed" value={passed} detail={needsWork + " need improvement · " + notTaken + " not taken"} />
      <Metric label="Lessons completed" value={lessonDone + "/" + lessonTotal} detail={lessonTotal ? Math.round(lessonDone / lessonTotal * 100) + "% of shown lessons" : "No published lessons in selection"} />
    </div>
    <section className={panel}>
      <h2 className="text-xl font-bold">Exam progress by student</h2>
      <p className="mt-1 text-sm text-slate-600">Scores in the matrix are the best recorded scores. A module remains passed once a student passes it. Select a student or exam to see all attempts and lessons.</p>
      <p className="mt-2 text-xs text-slate-600">Courses are not assigned by enrollment in the current platform. Filter IQ or V5 using the course selector; “Not taken” does not mean a student was required to take that exam.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Status status="passed" /><Status status="needs-work" /><Status status="not-taken" /><Status status="unavailable" />
      </div>
      {shownStudents.length > 0 && selectedModules.length > 0 ? <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead>
            <tr className="bg-slate-100 text-slate-700"><th rowSpan={2} scope="col" className="sticky left-0 z-10 min-w-[180px] border-r border-slate-200 bg-slate-100 px-3 py-3">Student / team</th>
              {selectedGroups.map(g => <th key={g.course.id} colSpan={g.modules.length} scope="colgroup" className="border-r border-slate-200 px-3 py-2 text-center font-bold">{g.course.title}</th>)}
            </tr>
            <tr className="bg-slate-50">{selectedGroups.flatMap(g => g.modules.map(m => <th key={m.id} scope="col" className="min-w-[172px] border-r border-t border-slate-200 p-3 align-top text-xs font-bold">{m.title}{!isLiveModule(m, courses) && <span className="ml-1 text-amber-800">(draft)</span>}<div className="mt-1 font-normal text-slate-500">Pass: {m.passing_score}%</div></th>))}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {shownStudents.map(student => <tr key={student.id} className="group hover:bg-slate-50">
              <th scope="row" className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-3 text-left group-hover:bg-slate-50">
                <Link href={filterUrl(filters, { student: student.id }) + "#student-detail"} className="font-bold text-sky-900 underline underline-offset-2">{studentName(student)}</Link>
                <p className="mt-1 text-xs font-normal text-slate-500">{teamLabel(student.team_id ? teamsById.get(student.team_id) : undefined)}</p>
              </th>
              {selectedGroups.flatMap(g => g.modules.map(m => {
                const value = cells.get(student.id + ":" + m.id);
                return <td key={m.id} className="border-r border-slate-200 p-3 align-top">{value ? <Link href={filterUrl(filters, { student: student.id, course: m.course_id, module: m.id }) + "#student-detail"} className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                  <Status status={value.status} score={value.best} />
                  <p className="mt-2 text-xs text-slate-600">{value.attempts.length} {value.attempts.length === 1 ? "attempt" : "attempts"} · {value.completedLessons}/{value.lessons.length} lessons</p>
                  {value.latest && <p className="mt-1 text-xs text-slate-500">Latest: {value.latest.score}% · {date(value.latest.created_at)}</p>}
                </Link> : <span className="text-slate-400" title="Does not match status filter">—</span>}</td>;
              }))}
            </tr>)}
          </tbody>
        </table>
      </div> : <div className="mt-4 rounded-xl bg-slate-50 p-6 text-slate-600">No student/module combinations match these filters. Try clearing the student, course, module, or exam status.</div>}
    </section>
    {selectedStudent && <StudentDetails student={selectedStudent} entries={rows.filter(r => r.student.id === selectedStudent.id)} data={data} />}
    {!selectedStudent && shownStudents.length > 0 && <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">Select a student name or an exam score in the matrix to open their complete test history and lesson-by-lesson progress.</div>}
    <section className={panel}>
      <h2 className="text-xl font-bold">Module exam completion</h2>
      <p className="mt-1 text-sm text-slate-600">Each bar represents student/module combinations matching your filters. Modules without a published test or attempts are excluded.</p>
      <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-700">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-600" /> Passed</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-rose-500" /> Needs improvement</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-300" /> Not taken</span>
      </div>
      <div className="mt-4 space-y-4">
        {selectedModules.map(m => {
          const moduleRows = rows.filter(r => r.module.id === m.id && r.value.status !== "unavailable");
          const total = moduleRows.length;
          const count = (s: ExamStatus) => moduleRows.filter(r => r.value.status === s).length;
          if (!total) return null;
          const p = count("passed"), n = count("needs-work"), u = count("not-taken");
          return <div key={m.id}>
            <div className="flex flex-wrap justify-between gap-1 text-sm"><span className="font-bold text-slate-800">{courseLabel(m)} · {m.title}</span><span className="text-slate-600">{p} passed · {n} needs improvement · {u} not taken</span></div>
            <div className="mt-2 flex h-4 overflow-hidden rounded-full bg-slate-100" aria-label={p + " passed; " + n + " needs improvement; " + u + " not taken"}>
              <div className="bg-emerald-600" style={{ width: p / total * 100 + "%" }} /><div className="bg-rose-500" style={{ width: n / total * 100 + "%" }} /><div className="bg-slate-300" style={{ width: u / total * 100 + "%" }} />
            </div>
          </div>;
        })}
        {rows.every(r => r.value.status === "unavailable") && <p className="text-sm text-slate-500">No published test progress to chart in this selection.</p>}
      </div>
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">Commonly missed questions</h2>
      <p className="mt-1 text-sm text-slate-600">Ranked by missed responses across all matching attempts (including retakes). Unique students are counted separately. Questions with changed wording or answers are grouped separately.</p>
      {(historicReviews > 0 || missingReviews > 0) && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{historicReviews} earlier {historicReviews === 1 ? "attempt uses" : "attempts use"} current-question comparisons; {missingReviews} {missingReviews === 1 ? "attempt has" : "attempts have"} no review data. Original grades remain unchanged.</p>}
      {stats.length ? <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-slate-100 text-slate-700"><tr><th scope="col" className="p-3">Question / correct answer</th><th scope="col" className="p-3">Missed responses</th><th scope="col" className="p-3">Students who missed</th><th scope="col" className="p-3">Miss rate</th></tr></thead>
          <tbody className="divide-y divide-slate-200">{stats.map((q,i) => {
            const m = modules.find(m => m.id === q.moduleId);
            return <tr key={i} className="hover:bg-slate-50">
              <td className="max-w-xl p-3"><p className="text-xs font-semibold text-slate-500">{m && courseLabel(m) + " · " + m.title}</p><p className="mt-1 font-bold text-slate-800">{q.prompt}</p><p className="mt-1 text-xs text-emerald-800">Correct: {q.correct}</p>{q.historicalResponses > 0 && <p className="mt-1 text-xs text-amber-800">{q.historicalResponses} reconstructed responses</p>}</td>
              <td className="whitespace-nowrap p-3 font-bold tabular-nums">{q.misses}/{q.responses}</td>
              <td className="whitespace-nowrap p-3 tabular-nums">{q.studentsMissed}/{q.students}</td>
              <td className="min-w-[130px] p-3"><span className="font-bold tabular-nums">{q.rate}%</span><div className="mt-1 h-2 overflow-hidden rounded bg-slate-100"><div className="h-full bg-rose-500" style={{ width: q.rate + "%" }} /></div></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No question-by-question responses are available for the current selection yet.</p>}
    </section>
  </div>;
}
