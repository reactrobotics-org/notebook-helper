import test from "node:test";
import assert from "node:assert/strict";
import { isAdminRole, parseFilters, filterStudents, filterModules, filterUrl, matchingCells, questionStats, csv } from "../lib/learningDashboardModel.ts";

const student = { id: "s1", full_name: "Alex Example", username: "alex", team_id: "team1" };
const student2 = { id: "s2", full_name: "Taylor Example", username: null, team_id: null };
const course = { id: "iq", title: "IQ", slug: "iq", published: true, sort_order: 1 };
const course2 = { id: "v5", title: "V5", slug: "v5", published: true, sort_order: 2 };
const module1 = { id: "m1", course_id: "iq", title: "Safety", slug: "safety", published: true, passing_score: 80, sort_order: 1 };
const module2 = { id: "m2", course_id: "v5", title: "Notebook", slug: "notebook", published: true, passing_score: 80, sort_order: 1 };
const module3 = { ...module2, id: "m3", published: false };
const module4 = { ...module2, id: "m4", title: "No quiz" };
const lesson = { id: "l1", module_id: "m1", title: "Lesson 1", slug: "lesson1", published: true, sort_order: 1 };
const quiz = { id: "q1", module_id: "m1", prompt: "Example question", sort_order: 1, published: true };
const a1 = { id: "a1", user_id: "s1", module_id: "m1", score: 90, passed: true, created_at: "2026-12-01T10:00:00Z", answers: {}, review: null };
const a2 = { ...a1, id: "a2", score: 60, passed: false, created_at: "2026-12-02T10:00:00Z" };
const a3 = { ...a1, id: "a3", user_id: "s2", score: 70, passed: false };
const q = { questionId: "q1", number: 1, prompt: "Example question", selectedLabel: "Wrong", correctLabel: "Right", isCorrect: false, explanation: "Because", lessonId: "l1" };
const record = {
  filters: parseFilters({}), teams: [], students: [student, student2], selectedStudents: [student, student2],
  courses: [course, course2], modules: [module1, module2, module3, module4], selectedModules: [module1, module2, module4],
  lessons: [lesson], questions: [quiz, { ...quiz, id: "q2", module_id: "m2" }],
  attempts: [a1, a2, a3], progress: [{ user_id: "s1", lesson_id: "l1", completed_at: "2026-12-01T00:00:00Z" }],
  reviews: new Map(),
};

test("only admin roles grant portal access", () => {
  for (const r of ["Admin", "admin", "ADMIN"]) assert.equal(isAdminRole(r), true);
  for (const r of ["mentor", "Mentor", "student", "reviewer", " administrator", null, {}, undefined]) assert.equal(isAdminRole(r), false);
});
test("filtering intersects team, student, name, course and module; invalid IDs never widen scope", () => {
  assert.deepEqual(filterStudents(record.students, parseFilters({team:"team1",search:"alex"})), [student]);
  assert.deepEqual(filterStudents(record.students, parseFilters({team:"unassigned"})), [student2]);
  assert.deepEqual(filterStudents(record.students, parseFilters({team:"team1",student:"s2"})), []);
  assert.deepEqual(filterStudents(record.students, parseFilters({student:"bad"})), []);
  assert.deepEqual(filterModules(record.modules, record.courses, parseFilters({course:"iq"})), [module1]);
  assert.deepEqual(filterModules(record.modules, record.courses, parseFilters({course:"iq",module:"m2"})), []);
  assert.deepEqual(filterModules(record.modules, record.courses, parseFilters({drafts:"1",module:"m3"})), [module3]);
  assert.deepEqual(filterModules(record.modules, record.courses, parseFilters({module:"m3"})), []);
});
test("test status remains passed after a lower retake and tracks best/latest/first pass and lesson dates", () => {
  const rows = matchingCells(record);
  const r = rows.find(r=>r.student.id==="s1"&&r.module.id==="m1").value;
  assert.equal(r.status,"passed"); assert.equal(r.best,90); assert.equal(r.latest.score,60); assert.equal(r.firstPassed.id,"a1");
  assert.equal(r.attempts.length,2); assert.equal(r.completedLessons,1); assert.ok(r.completed.has("l1"));
  assert.equal(rows.find(r=>r.student.id==="s2"&&r.module.id==="m1").value.status,"needs-work");
  assert.equal(rows.find(r=>r.module.id==="m2").value.status,"not-taken");
  assert.equal(rows.find(r=>r.module.id==="m4").value.status,"unavailable");
  assert.equal(matchingCells({...record,filters:parseFilters({status:"passed"})}).length,1);
});
test("analytics separates retakes, unique students, and changed question versions", () => {
  const reviews = new Map([
    ["a1",{source:"saved",questions:[q],incomplete:false}],
    ["a2",{source:"current",questions:[q],incomplete:false}],
    ["a3",{source:"saved",questions:[{...q,prompt:"Changed question",isCorrect:true}],incomplete:false}]
  ]);
  const stats = questionStats(record.attempts,reviews);
  assert.equal(stats.length,2);
  assert.equal(stats[0].responses,2); assert.equal(stats[0].misses,2); assert.equal(stats[0].studentsMissed,1);
  assert.equal(stats[0].historicalResponses,1); assert.equal(stats[0].rate,100);
  assert.equal(stats[1].misses,0);
});
test("CSV preserves quotes/newlines/Unicode and neutralizes formula-like student data", () => {
  const out = csv([["Student","Score","Details"],["=HYPERLINK(\"x\")",90,"A, B\nC"], ["  +malicious",80,"IQ · V5"]]);
  assert.ok(out.startsWith("\uFEFF"));
  assert.ok(out.includes("'=HYPERLINK"));
  assert.ok(out.includes('""x""'));
  assert.ok(out.includes('"A, B\nC"'));
  assert.ok(out.includes("'  +malicious"));
  assert.ok(out.includes("IQ · V5"));
});
test("filter links preserve and override selection without exposing student data in export parameters", () => {
  const filters = parseFilters({course:"iq",team:"team1",search:"Alex Example"});
  const path = filterUrl(filters,{student:"s1"},"attempts");
  const url = new URL(path,"https://reactrobotics.app");
  assert.equal(url.pathname,"/admin/learning/progress/export");
  assert.equal(url.searchParams.get("type"),"attempts");
  assert.equal(url.searchParams.get("course"),"iq");
  assert.equal(url.searchParams.get("student"),"s1");
});
