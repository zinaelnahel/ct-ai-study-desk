// Built-in Ask index, glossary and progress backup. Runs without the syllabus PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lessons} from '../../content/index.js';
import {glossary} from '../../content/glossary.js';
import {createStudyIndex} from '../../src/study-index.js';
import {search} from '../../src/retrieval.js';
import {answerQuestion} from '../../src/answer.js';
import {createBackup, parseBackup, mergeProgress} from '../../src/backup.js';
import {emptyProgress} from '../../src/game.js';

const golden = JSON.parse(await readFile(new URL('../fixtures/retrieval-golden.json', import.meta.url)));
const index = createStudyIndex(lessons, glossary);

test('built-in answers: at least 90% find the right section in the top 3, and 90% are answered', () => {
  const misses = golden.answerable.filter(item => !search(index, item.q, {limit: 3}).some(result => result.chunk.section === item.section));
  assert.ok(misses.length / golden.answerable.length <= 0.1, misses.map(item => item.q).join(' | '));
  const refused = golden.answerable.filter(item => answerQuestion(index, item.q).status !== 'answered');
  assert.ok(refused.length / golden.answerable.length <= 0.1, refused.map(item => item.q).join(' | '));
});

test('built-in answers refuse off-topic questions', () => {
  for (const question of golden.offTopic) assert.equal(answerQuestion(index, question).status, 'abstained', question);
});

test('the sample questions on the Ask page all get an answer', () => {
  for (const question of ['What is a metamorphic relation?', 'Data drift vs concept drift', 'How does RAG differ from fine-tuning?', 'What is shadow testing?', 'Explain 3.3.1']) {
    assert.equal(answerQuestion(index, question).status, 'answered', question);
  }
});

test('every lesson has keywords; terms are unique and point to a real lesson', () => {
  assert.equal(new Set(glossary.map(item => item.term.toLowerCase())).size, glossary.length);
  for (const item of glossary) assert.ok(lessons.some(lesson => lesson.lo === item.lo) && item.definition.endsWith('.'), item.term);
  for (const lesson of lessons) assert.ok(glossary.some(item => item.lo === lesson.lo), lesson.lo);
});

const sample = () => ({...emptyProgress(), xp: 50, days: {'2026-12-10': 50}, learned: {'AI-1.1.1': true}, answers: {'q-1': {correct: true, everCorrect: true, at: 5}}, exams: [{percent: 80, correct: 32, total: 40, passed: true, at: 9}], rewarded: {'lesson:AI-1.1.1': true}});

test('a backup round-trips and merging it twice changes nothing', () => {
  const restored = parseBackup(createBackup(sample()));
  assert.deepEqual(restored, sample());
  assert.deepEqual(mergeProgress(mergeProgress(emptyProgress(), restored), restored), sample());
});

test('merging keeps the best of both and never loses progress', () => {
  const other = {...emptyProgress(), xp: 30, days: {'2026-12-11': 30}, learned: {'AI-1.1.2': true}, answers: {'q-1': {correct: false, everCorrect: false, at: 8}}, rewarded: {x: true}};
  const merged = mergeProgress(sample(), other);
  assert.equal(merged.xp, 80);
  assert.deepEqual(Object.keys(merged.learned), ['AI-1.1.1', 'AI-1.1.2']);
  assert.deepEqual(merged.answers['q-1'], {correct: false, everCorrect: true, at: 8});
  assert.equal(merged.exams.length, 1);
});

test('broken or hostile backup files are rejected or cleaned', () => {
  for (const text of ['', 'nope', '[]', '{"app":"x"}', '{"app":"ctai-quest","version":2,"progress":{}}']) assert.throws(() => parseBackup(text), /not a CT-AI Quest backup/);
  const dirty = parseBackup('{"app":"ctai-quest","version":1,"progress":{"xp":"9","days":{"x":1,"2026-01-01":-5},"learned":{"__proto__":true,"a":1},"answers":{"q":null},"exams":[{}],"trainer":-1,"rewarded":[true]}}');
  assert.deepEqual(dirty, emptyProgress());
});

test('Ask forgives typos and knows abbreviations', () => {
  const top = question => answerQuestion(index, question).passages[0]?.chunk.id;
  assert.equal(top('What does NBC stand for?'), 'AI-3.4.3');
  assert.equal(top('What is the differnce between precison and recal'), 'AI-3.3.1');
  assert.equal(top('what is metamorfic testing'), 'AI-6.1.5');
  assert.equal(top('How do I find mislabelled data?'), 'AI-5.1.6');
  assert.equal(top('whats overfiting'), 'AI-6.1.8');
});
