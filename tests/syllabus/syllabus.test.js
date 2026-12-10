// Accuracy tests against the official ISTQB CT-AI v2.0 syllabus PDF.
// The PDF is not in the repository: run `npm run fetch-syllabus` (CI) or set SYLLABUS_PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadSyllabusPages} from '../../scripts/load-syllabus.js';
import {parseSyllabus, parseTraceability, parseTableOfContents, checkEdition, quoteIsOnPage, sectionText, normalizeForMatch} from '../../src/syllabus.js';
import {createIndex, search} from '../../src/retrieval.js';
import {answerQuestion} from '../../src/answer.js';
import {lessons, questions} from '../../content/index.js';
import {glossary} from '../../content/glossary.js';

const pages = await loadSyllabusPages();
const syllabus = parseSyllabus(pages);
const index = createIndex(syllabus.chunks, {abbreviations: syllabus.abbreviations});
const golden = JSON.parse(await readFile(new URL('../fixtures/retrieval-golden.json', import.meta.url)));
const aiObjectives = syllabus.objectives.filter(objective => objective.kind === 'AI');

test('the PDF is the official CT-AI syllabus v2.0 GA, 2026/04/17, 93 pages', () => {
  assert.deepEqual(syllabus.edition, []);
  const tampered = pages.map(page => (page.page === 1 ? {...page, text: page.text.replace('v2.0 GA', 'v1.0')} : page));
  assert.ok(checkEdition(tampered).length > 0, 'a different edition must be rejected');
  assert.ok(checkEdition(pages.slice(0, 50)).length > 0, 'a truncated file must be rejected');
});

test('every table-of-contents section is found in the body, plus sections the contents omit', () => {
  const toc = parseTableOfContents(pages);
  assert.equal(toc.length, 93);
  for (const entry of toc) assert.ok(syllabus.sections.some(section => section.id === entry.id), `missing §${entry.id}`);
  const extra = syllabus.sections.filter(section => section.notInContents).map(section => section.id);
  assert.deepEqual(extra, ['3.2.3']);
  for (const section of syllabus.sections) assert.ok(section.startPage <= section.endPage, `§${section.id} page range`);
});

test('learning objectives: 43 examinable (AI) and 8 hands-on (HO)', () => {
  assert.equal(aiObjectives.length, 43);
  assert.equal(syllabus.objectives.filter(objective => objective.kind === 'HO').length, 8);
  const k3 = aiObjectives.filter(objective => objective.level === 'K3').map(objective => objective.id);
  assert.deepEqual(k3, ['AI-3.3.1', 'AI-4.2.2', 'AI-5.1.5', 'AI-6.1.5']);
});

test('objectives in the chapters match the Appendix B traceability matrix (id and K-level)', () => {
  const matrix = parseTraceability(pages);
  assert.deepEqual(matrix.map(item => `${item.id} ${item.level}`).sort(), aiObjectives.map(item => `${item.id} ${item.level}`).sort());
});

test('the app has exactly one lesson per examinable objective in the syllabus', () => {
  assert.deepEqual(lessons.map(lesson => lesson.lo).sort(), aiObjectives.map(objective => objective.id).sort());
});

test('K3 questions exist only for K3 objectives in the syllabus', () => {
  const k3 = new Set(aiObjectives.filter(objective => objective.level === 'K3').map(objective => objective.id));
  for (const question of questions.filter(item => item.k3)) assert.ok(k3.has(question.lo), question.id);
  for (const id of k3) assert.ok(questions.filter(question => question.lo === id && question.k3).length >= 4, `${id} needs K3 practice`);
});

test('every citation exists: section, page and verbatim quote all match the official PDF', () => {
  const failures = [];
  for (const item of [...lessons, ...questions]) {
    const result = quoteIsOnPage(syllabus, item.cite);
    if (!result.ok) failures.push(`${item.id ?? item.lo}: ${result.reason}`);
  }
  assert.deepEqual(failures, []);
});

test('every citation points to the objective\'s own section (or its parent section)', () => {
  for (const item of [...lessons, ...questions]) {
    const objectiveSection = item.lo.replace('AI-', '');
    const ok = item.cite.section === objectiveSection || objectiveSection.startsWith(`${item.cite.section}.`);
    assert.ok(ok, `${item.id ?? item.lo} cites §${item.cite.section}`);
  }
});

test('citations cite examinable sections only', () => {
  for (const item of [...lessons, ...questions]) {
    const section = syllabus.sections.find(entry => entry.id === item.cite.section);
    assert.ok(section?.examinable, `${item.id ?? item.lo} cites non-examinable §${item.cite.section}`);
  }
});

test('a citation check really fails on wrong page, wrong section or invented text', () => {
  const good = {section: '6.1.5', page: 59, quote: 'MT detects relational flaws but not all absolute errors'};
  assert.equal(quoteIsOnPage(syllabus, good).ok, true);
  assert.equal(quoteIsOnPage(syllabus, {...good, page: 58}).ok, false);
  assert.equal(quoteIsOnPage(syllabus, {...good, section: '6.1.4'}).ok, false);
  assert.equal(quoteIsOnPage(syllabus, {...good, quote: 'MT detects every possible error'}).ok, false);
  assert.equal(quoteIsOnPage(syllabus, {...good, section: '99.9'}).ok, false);
});

test('originality guard: lessons and questions are written in our own words', () => {
  // No run of 9 consecutive words outside the marked quotes may be copied from the syllabus.
  const SPAN = 9;
  const syllabusWords = normalizeWords(pages.map(page => page.text).join(' '));
  const shingles = new Set();
  for (let position = 0; position + SPAN <= syllabusWords.length; position++) shingles.add(syllabusWords.slice(position, position + SPAN).join(' '));
  const copied = [];
  const check = (id, text) => {
    const tokens = normalizeWords(text);
    for (let position = 0; position + SPAN <= tokens.length; position++) {
      const shingle = tokens.slice(position, position + SPAN).join(' ');
      if (shingles.has(shingle)) { copied.push(`${id}: "${shingle}"`); break; }
    }
  };
  for (const lesson of lessons) [lesson.plain, ...lesson.points, lesson.example, lesson.remember].forEach(text => check(lesson.lo, text));
  for (const question of questions) [question.stem, ...question.options, question.why, ...(question.list ?? []), ...(question.match ?? []).flat()].forEach(text => check(question.id, text));
  for (const item of glossary) check(item.term, item.definition);
  assert.deepEqual(copied, []);
});

function normalizeWords(text) {
  return text.normalize('NFKD').toLowerCase().replace(/[‐-―-]/g, ' ').match(/[a-z0-9]+/g) ?? [];
}

test('chunks cover every examinable section and quote it faithfully', () => {
  for (const section of syllabus.sections.filter(item => item.examinable && item.lines.length)) {
    const own = syllabus.chunks.filter(chunk => chunk.section === section.id);
    assert.ok(own.length, `no chunk for §${section.id}`);
    const body = normalizeForMatch(sectionText(section));
    for (const chunk of own) {
      assert.ok(body.includes(normalizeForMatch(chunk.text)), `${chunk.id} text differs from the syllabus`);
      assert.ok(chunk.pages[0] >= section.startPage && chunk.pages[1] <= section.endPage, `${chunk.id} pages`);
    }
  }
});

test(`retrieval benchmark: the right section is in the top 3 for at least 90% of ${golden.answerable.length} questions`, () => {
  const misses = golden.answerable.filter(item => !search(index, item.q, {limit: 3}).some(result => result.chunk.section === item.section));
  const recall = 1 - misses.length / golden.answerable.length;
  assert.ok(recall >= 0.9, `recall@3 = ${recall.toFixed(2)}; misses: ${misses.map(item => item.q).join(' | ')}`);
});

test('the answerer refuses every off-topic question instead of guessing', () => {
  for (const question of golden.offTopic) assert.equal(answerQuestion(index, question).status, 'abstained', question);
});

test('the answerer answers at least 90% of the answerable benchmark questions', () => {
  const unanswered = golden.answerable.filter(item => answerQuestion(index, item.q).status !== 'answered');
  assert.ok(unanswered.length / golden.answerable.length <= 0.1, `unanswered: ${unanswered.map(item => item.q).join(' | ')}`);
});

test('every answer cites real syllabus text with section and page', () => {
  for (const item of golden.answerable) {
    const answer = answerQuestion(index, item.q);
    if (answer.status !== 'answered') continue;
    for (const passage of answer.passages) {
      const section = syllabus.sections.find(entry => entry.id === passage.chunk.section);
      assert.ok(section, passage.citation);
      assert.match(passage.citation, new RegExp(`^§${passage.chunk.section.replace(/\./g, '\\.')} .+, pp?\\. \\d+`));
      for (const sentence of passage.highlights) assert.ok(passage.chunk.text.includes(sentence));
    }
  }
});

test('keywords and abbreviations are read from the syllabus', () => {
  const terms = syllabus.keywords.map(keyword => keyword.term.toLowerCase());
  for (const term of ['metamorphic testing', 'neuron coverage', 'concept drift', 'shadow testing', 'disparate impact analysis']) {
    assert.ok(terms.includes(term), `keyword ${term}`);
  }
  assert.equal(syllabus.abbreviations.rag?.toLowerCase(), 'retrieval-augmented generation');
});
