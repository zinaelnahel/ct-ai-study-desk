// Retrieval, answering, citation validation, trainers and practice-exam logic on small fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tokenize, stem, createIndex, search} from '../../src/retrieval.js';
import {answerQuestion, citationLabel, keySentences} from '../../src/answer.js';
import {normalizeForMatch, joinLines, cleanLines} from '../../src/syllabus.js';
import {confusionMetrics, trainPerceptron, LOGIC_GATES, predict, seededRandom, randomMatrix} from '../../src/trainers.js';
import {buildExam, score, shuffleOptions, chapterOf, isMulti, isComplete, isCorrect, answerText, readiness, BLUEPRINT, QUESTIONS, MAX_POINTS, CHOOSE_TWO} from '../../src/exam.js';
import {lessons, questions} from '../../content/index.js';
import {emptyProgress} from '../../src/game.js';

const chunks = [
  {id: '6.1.7#1', section: '6.1.7', title: 'Drift Testing', chapter: '6', examinable: true, pages: [60, 60], text: 'Data drift occurs when the statistical properties of the operational input data change over time. Concept drift occurs when the relationship between input and correct output changes.'},
  {id: '3.3.1#1', section: '3.3.1', title: 'Calculation of Metrics', chapter: '3', examinable: true, pages: [33, 34], text: 'Precision measures the proportion of positives that were correctly predicted. Recall measures the proportion of actual positives that are correctly predicted.'},
  {id: '3.1.4#1', section: '3.1.4', title: 'Retrieval-Augmented Generation', chapter: '3', examinable: true, pages: [31, 31], text: 'With retrieval-augmented generation, no change is made to the pretrained model.'},
  {id: '10#1', section: '10', title: 'References', chapter: '10', examinable: false, pages: [70, 70], text: 'Drift references and further reading.'},
];
const filler = ['Hardware for machine learning includes GPUs and CPUs.', 'Red teaming probes a system for harmful outputs.', 'Dataset constraint testing checks rules such as range and type.', 'Label correctness testing uses multiple annotation.', 'Metamorphic testing derives follow-up test cases.', 'Shadow testing runs a new model in parallel.', 'Neuron coverage measures activated neurons.', 'Acceptance criteria are often statistical.']
  .map((text, position) => ({id: `x.${position}#1`, section: `9.${position}`, title: 'Other topic', chapter: '9', examinable: true, pages: [1, 1], text}));
const index = createIndex([...chunks, ...filler], {abbreviations: {rag: 'retrieval-augmented generation'}});

test('tokenizer lowercases, drops stopwords and stems', () => {
  assert.deepEqual(tokenize('What is the Precision of models?'), ['precision', 'model']);
  assert.equal(stem('explainability'), stem('explainable'));
  assert.equal(stem('testing'), 'test');
});

test('search ranks the right section first and boosts exact section numbers', () => {
  assert.equal(search(index, 'concept drift')[0].chunk.section, '6.1.7');
  assert.equal(search(index, 'how is precision measured')[0].chunk.section, '3.3.1');
  assert.equal(search(index, 'tell me about 3.1.4')[0].chunk.section, '3.1.4');
});

test('abbreviations expand: "RAG" finds retrieval-augmented generation', () => {
  assert.equal(search(index, 'RAG')[0].chunk.section, '3.1.4');
});

test('non-examinable sections rank below examinable ones', () => {
  const results = search(index, 'drift');
  assert.equal(results[0].chunk.examinable, true);
});

test('answers always carry section and page; off-topic questions abstain', () => {
  const answer = answerQuestion(index, 'What is concept drift?');
  assert.equal(answer.status, 'answered');
  assert.equal(answer.passages[0].citation, '§6.1.7 Drift Testing, p. 60');
  assert.ok(answer.passages[0].highlights.some(sentence => /Concept drift/.test(sentence)));
  assert.equal(answerQuestion(index, 'Who won the football world cup?').status, 'abstained');
  assert.equal(answerQuestion(index, '   ').status, 'abstained');
});

test('citation labels show page ranges', () => {
  assert.equal(citationLabel(chunks[1]), '§3.3.1 Calculation of Metrics, pp. 33–34');
});

test('key sentences come from the passage itself, in order', () => {
  const sentences = keySentences('recall actual positives', chunks[1].text, 1);
  assert.equal(sentences.length, 1);
  assert.ok(chunks[1].text.includes(sentences[0]));
});

test('normalisation ignores case, punctuation, curly quotes and hyphenation', () => {
  assert.equal(normalizeForMatch('‘Model generation’ – AI-based'), normalizeForMatch("'model GENERATION' - AI based"));
  assert.equal(joinLines(['data-', 'driven systems']), 'data-driven systems');
  assert.deepEqual(cleanLines('Certified Tester AI-Testing Syllabus\nReal text\nv2.0 Page 3 of 93 2026/04/17'), ['Real text']);
});

test('confusion-matrix metrics match the syllabus formulas', () => {
  assert.deepEqual(confusionMetrics({tp: 40, fp: 10, fn: 20, tn: 30}), {total: 100, accuracy: 70, precision: 80, recall: 66.7, f1: 72.7});
  assert.deepEqual(confusionMetrics({tp: 90, fp: 30, fn: 10, tn: 870}), {total: 1000, accuracy: 96, precision: 75, recall: 90, f1: 81.8});
  assert.equal(confusionMetrics({tp: 0, fp: 0, fn: 5, tn: 5}).precision, null);
  assert.throws(() => confusionMetrics({tp: -1, fp: 0, fn: 0, tn: 0}), RangeError);
  assert.throws(() => confusionMetrics({tp: 1.5, fp: 0, fn: 0, tn: 0}), RangeError);
});

test('quiz arithmetic agrees with the calculator', () => {
  const byId = Object.fromEntries(questions.map(question => [question.id, question]));
  assert.equal(byId['q-3.3.1-a'].options[byId['q-3.3.1-a'].answer], '80%');
  assert.equal(byId['q-3.3.1-b'].options[byId['q-3.3.1-b'].answer], `${confusionMetrics({tp: 40, fp: 10, fn: 20, tn: 30}).recall}%`);
  assert.equal(byId['q-3.3.1-c'].options[byId['q-3.3.1-c'].answer], `${confusionMetrics({tp: 90, fp: 30, fn: 10, tn: 870}).accuracy}%`);
});

test('every calculation question has the answer that the calculator gives', () => {
  const cases = [
    ['A spam filter is tried on 200 emails', {tp: 45, fp: 5, fn: 15, tn: 135}, 'recall', '%'],
    ['A defect detector gives', {tp: 60, fp: 20, fn: 40, tn: 80}, 'precision', '%'],
    ['A test of a classifier gives TP = 30', {tp: 30, fp: 20, fn: 10, tn: 140}, 'accuracy', '%'],
    ['A detector finds all 25 real faults', {tp: 25, fp: 25, fn: 0, tn: 0}, 'f1', ''],
    ['A model has a precision of 90% and a recall of 60%', {tp: 54, fp: 6, fn: 36, tn: 0}, 'f1', ''],
  ];
  for (const [start, matrix, metric, unit] of cases) {
    const question = questions.find(item => item.stem.startsWith(start));
    assert.equal(question.options[question.answer], `${confusionMetrics(matrix)[metric]}${unit}`, start);
  }
});

test('random practice matrices are reproducible with a seed', () => {
  assert.deepEqual(randomMatrix(seededRandom(7)), randomMatrix(seededRandom(7)));
});

test('a perceptron learns AND and OR but not XOR', () => {
  for (const gate of ['AND', 'OR']) {
    const model = trainPerceptron(LOGIC_GATES[gate]);
    assert.equal(model.converged, true, gate);
    for (const row of LOGIC_GATES[gate]) assert.equal(predict(model, row.slice(0, 2)), row[2], `${gate} ${row}`);
  }
  assert.equal(trainPerceptron(LOGIC_GATES.XOR).converged, false);
});

test('practice exam matches the official format', () => {
  assert.equal(Object.values(BLUEPRINT).reduce((a, b) => a + b, 0), QUESTIONS);
  for (let seed = 1; seed <= 300; seed++) {
    const exam = buildExam(questions, {seed: seed * 7919});
    assert.equal(exam.length, QUESTIONS);
    assert.equal(new Set(exam.map(question => question.lo)).size, QUESTIONS, 'one question per objective');
    for (const [chapter, count] of Object.entries(BLUEPRINT)) assert.equal(exam.filter(question => chapterOf(question) === chapter).length, count);
    assert.equal(exam.filter(question => question.k3).length, 4);
    assert.equal(exam.filter(isMulti).filter(question => !question.k3).length, CHOOSE_TWO);
    assert.equal(score(exam, []).maxPoints, MAX_POINTS);
  }
  const ids = seed => buildExam(questions, {seed}).map(question => question.id);
  assert.deepEqual(ids(42), ids(42));
});

test('every question can appear in an exam', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 3000; seed++) for (const question of buildExam(questions, {seed: seed * 104729})) seen.add(question.id);
  const never = questions.filter(question => !seen.has(question.id) && !(question.k3 && isMulti(question))).map(question => question.id);
  assert.deepEqual(never, []);
});

test('"choose TWO" needs both right options and nothing else', () => {
  const question = {options: ['a', 'b', 'c', 'd', 'e'], answer: [1, 3]};
  assert.equal(isCorrect(question, [3, 1]), true);
  for (const wrong of [[1], [1, 2], [1, 2, 3], [], 1, undefined]) assert.equal(isCorrect(question, wrong), false);
  assert.equal(isComplete(question, [0, 2]), true);
  assert.equal(isComplete(question, [0]), false);
  assert.equal(answerText(question), 'b; d');
});

test('readiness counts only exams in the official format', () => {
  const none = readiness(emptyProgress(), lessons, questions);
  assert.equal(none.done, 0);
  const good = {percent: 85, correct: 37, total: 44, passed: true, at: 1};
  const full = {...emptyProgress(), officialDone: true, learned: Object.fromEntries(lessons.map(lesson => [lesson.lo, true])), answers: Object.fromEntries(questions.map(question => [question.id, {everCorrect: true}])), exams: [good, good, good]};
  assert.equal(readiness(full, lessons, questions).ready, true);
  assert.equal(readiness({...full, exams: [good, good, {...good, total: 40}]}, lessons, questions).ready, false);
  assert.equal(readiness({...full, exams: [good, good, good, {...good, percent: 70}]}, lessons, questions).ready, false);
});

test('shuffled options keep the same correct answer and leave the question bank untouched', () => {
  const before = JSON.stringify(questions);
  const random = seededRandom(99);
  for (const question of questions) {
    const shuffled = shuffleOptions(question, random);
    assert.deepEqual(answerText(shuffled).split('; ').sort(), answerText(question).split('; ').sort(), question.id);
    assert.deepEqual([...shuffled.options].sort(), [...question.options].sort());
  }
  assert.equal(JSON.stringify(questions), before);
});

test('guessing one letter for a whole exam does not pass', () => {
  const runs = 200;
  const totals = [0, 0, 0, 0];
  for (let run = 0; run < runs; run++) {
    const exam = buildExam(questions, {seed: 1_790_000_000_000 + run * 7919});
    for (let letter = 0; letter < 4; letter++) {
      const result = score(exam, exam.map(() => letter));
      assert.equal(result.passed, false, `run ${run}: always ${'ABCD'[letter]} passes`);
      totals[letter] += result.correct / result.total;
    }
  }
  for (const total of totals) assert.ok(Math.abs(total / runs - 0.25) < 0.03, `letter share ${total / runs}`);
});

test('exam scoring', () => {
  const exam = buildExam(questions, {seed: 1});
  const perfect = score(exam, exam.map(question => question.answer));
  assert.equal(perfect.percent, 100);
  assert.equal(perfect.passed, true);
  assert.equal(score(exam, []).passed, false);
});
