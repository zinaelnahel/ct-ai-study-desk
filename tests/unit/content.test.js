// Structure and copyright guards for the study content. Runs without the syllabus PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import {lessons, questions, allChapters} from '../../content/index.js';

const LO_PATTERN = /^AI-[1-7]\.\d+\.\d+$/;
const SECTION_PATTERN = /^\d{1,2}(\.\d{1,2}){0,2}$/;
export const MAX_QUOTE_WORDS = 15;
const words = text => text.split(/\s+/).filter(Boolean);

test('there is exactly one lesson per examinable learning objective (43)', () => {
  assert.equal(lessons.length, 43);
  assert.equal(new Set(lessons.map(lesson => lesson.lo)).size, 43, 'duplicate lesson');
  for (const lesson of lessons) assert.match(lesson.lo, LO_PATTERN);
});

test('chapters hold only their own objectives', () => {
  for (const chapter of allChapters) {
    for (const item of [...chapter.lessons, ...chapter.questions]) {
      assert.equal(item.lo.split('-')[1].split('.')[0], chapter.chapter, `${item.id ?? item.lo} is in chapter ${chapter.chapter}`);
    }
  }
});

test('every lesson has the parts a beginner needs', () => {
  for (const lesson of lessons) {
    for (const field of ['title', 'plain', 'example', 'remember']) assert.ok(lesson[field]?.trim(), `${lesson.lo} lacks ${field}`);
    assert.ok(lesson.points.length >= 3, `${lesson.lo} needs at least 3 key points`);
  }
});

test('every learning objective has at least two quiz questions, and K3 objectives at least four', () => {
  const k3 = new Set(['AI-3.3.1', 'AI-4.2.2', 'AI-5.1.5', 'AI-6.1.5']);
  for (const lesson of lessons) {
    const count = questions.filter(question => question.lo === lesson.lo).length;
    assert.ok(count >= (k3.has(lesson.lo) ? 4 : 2), `${lesson.lo} has ${count} questions`);
  }
  for (const question of questions) {
    assert.ok(lessons.some(lesson => lesson.lo === question.lo), `${question.id} targets unknown ${question.lo}`);
    if (question.k3) assert.ok(k3.has(question.lo), `${question.id} is marked K3 but ${question.lo} is not K3`);
  }
});

test('questions are well formed: unique id, four distinct options, one valid answer, an explanation', () => {
  assert.equal(new Set(questions.map(question => question.id)).size, questions.length, 'duplicate question id');
  for (const question of questions) {
    const two = Array.isArray(question.answer);
    assert.equal(question.options.length, two ? 5 : 4, question.id);
    assert.equal(new Set(question.options.map(option => option.toLowerCase())).size, question.options.length, `${question.id} repeats an option`);
    const answers = [].concat(question.answer);
    assert.equal(new Set(answers).size, two ? 2 : 1, question.id);
    assert.ok(answers.every(index => Number.isInteger(index) && index >= 0 && index < question.options.length), `${question.id} answer index`);
    assert.equal(/\bTWO\b/.test(question.stem), two, `${question.id} must say TWO exactly when two answers are needed`);
    if (question.match) for (const option of question.options) assert.match(option, /^1-[ABC], 2-[ABC], 3-[ABC]$/, question.id);
    assert.ok(question.stem.trim() && question.why.trim(), question.id);
  }
});

test('correct answers are not always in the same position', () => {
  const positions = new Set(questions.map(question => question.answer));
  assert.ok(positions.size >= 3);
  const share = questions.filter(question => question.answer === 1).length / questions.length;
  assert.ok(share < 0.75, `answer B is correct in ${Math.round(share * 100)}% of questions`);
});

test('the correct answer is not given away by being the longest option', () => {
  const longest = questions.filter(question => !Array.isArray(question.answer)).filter(question => question.options.every((option, index) => index === question.answer || option.length < question.options[question.answer].length));
  const share = longest.length / questions.length;
  assert.ok(share <= 0.3, `the correct answer is the single longest option in ${Math.round(share * 100)}% of questions`);
});

test('every lesson and question cites a syllabus section, page and short quote', () => {
  for (const item of [...lessons, ...questions]) {
    const {cite} = item;
    const id = item.id ?? item.lo;
    assert.ok(cite, `${id} has no citation`);
    assert.match(cite.section, SECTION_PATTERN, id);
    assert.ok(Number.isInteger(cite.page) && cite.page >= 14 && cite.page <= 66, `${id} cites page ${cite.page} outside the examinable chapters`);
    assert.ok(cite.quote.trim(), `${id} has an empty quote`);
  }
});

test('copyright guard: quotes stay under 15 words and the citation section matches the objective chapter', () => {
  for (const item of [...lessons, ...questions]) {
    const id = item.id ?? item.lo;
    assert.ok(words(item.cite.quote).length <= MAX_QUOTE_WORDS, `${id} quotes ${words(item.cite.quote).length} words`);
    assert.equal(item.cite.section.split('.')[0], item.lo.split('-')[1].split('.')[0], `${id} cites another chapter`);
  }
});

test('copyright guard: content is far shorter than the syllabus and quotes are not reused in bulk', () => {
  const shown = [...lessons, ...questions].filter(item => !item.cite.general); // general citations show no quote
  const quoted = shown.reduce((sum, item) => sum + words(item.cite.quote).length, 0);
  assert.ok(quoted < 2_000, `total quoted words: ${quoted}`);
  const perQuote = new Map();
  for (const item of shown) perQuote.set(item.cite.quote, (perQuote.get(item.cite.quote) ?? 0) + 1);
  for (const [quote, count] of perQuote) assert.ok(count <= 3, `"${quote}" is used ${count} times`);
});
