import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuizReview, calculateQuizScore, isQuizReview } from "../lib/quizReview.ts";

const questions = [{ id: "q1", prompt: "First?" }, { id: "q2", prompt: "Second?" }];
const options = questions.flatMap(({id}) => [{ question_id: id, option_key: "a", label: "Answer A" }, { question_id: id, option_key: "b", label: "Answer B" }]);
const keys = questions.map(({id}) => ({question_id:id, correct_option_key:"b", explanation:"Evidence supports B.", review_lesson_id:"lesson-1"}));

test("correct and incorrect selections retain labels and explanation", () => {
  const review = buildQuizReview(questions, options, keys, {q1:"a", q2:"b"}, true);
  assert.equal(calculateQuizScore(review), 50);
  assert.equal(review[0].isCorrect, false);
  assert.equal(review[0].selectedLabel, "Answer A");
  assert.equal(review[0].correctLabel, "Answer B");
  assert.equal(review[0].explanation, "Evidence supports B.");
  assert.equal(review[0].lessonId, "lesson-1");
  assert.equal(review[1].isCorrect, true);
  assert.ok(isQuizReview(review));
});
test("refuses missing choice, invalid option and missing grading key for a new attempt", () => {
  assert.throws(() => buildQuizReview(questions, options, keys, {q1:"a"}, true));
  assert.throws(() => buildQuizReview(questions, options, keys, {q1:"a",q2:"z"}, true));
  assert.throws(() => buildQuizReview(questions, options, keys.slice(0,1), {q1:"a",q2:"b"}, true));
});
test("legacy attempts only review questions with matching answers; no fabricated answer", () => {
  const review = buildQuizReview(questions, options, keys, {q1:"b", deleted:"a"}, false);
  assert.equal(review.length, 1);
  assert.equal(review[0].questionId,"q1");
  assert.equal(calculateQuizScore(review),100);
  assert.deepEqual(buildQuizReview(questions, options, keys, {q1:"invalid"}, false), []);
});
test("an empty or malformed snapshot is not trusted", () => {
  assert.equal(isQuizReview(null),false);
  assert.equal(isQuizReview([]),false);
  assert.equal(isQuizReview([{questionId:"q1",isCorrect:true}]),false);
  assert.equal(calculateQuizScore([]),null);
});
test("missing optional instructor feedback is represented explicitly", () => {
  const review = buildQuizReview(questions, options, keys.map(({question_id,correct_option_key}) => ({question_id,correct_option_key})), {q1:"b",q2:"b"}, true);
  assert.equal(review[0].explanation,null);
  assert.equal(review[0].lessonId,null);
  assert.equal(calculateQuizScore(review),100);
});
