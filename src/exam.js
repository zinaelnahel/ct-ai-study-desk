// Practice exam: 40 questions spread over chapters in proportion to the syllabus teaching time.
import {seededRandom} from './trainers.js';

export const CHAPTER_MINUTES = Object.freeze({1: 120, 2: 45, 3: 375, 4: 195, 5: 180, 6: 225, 7: 30});
// Official CT-AI v2.0 exam: 40 questions, 44 points, pass at 29 points. Practice questions score 1 point each,
// so the same ratio is used as the practice threshold.
export const PASS_MARK = 29 / 44;

export function chapterOf(question) {
  return question.lo.split('-')[1].split('.')[0];
}

// Largest-remainder allocation so the counts add up exactly and every chapter gets at least one question.
export function allocate(total = 40, minutes = CHAPTER_MINUTES) {
  const chapters = Object.keys(minutes);
  const sum = chapters.reduce((acc, chapter) => acc + minutes[chapter], 0);
  const raw = chapters.map(chapter => ({chapter, exact: Math.max(1, total * minutes[chapter] / sum)}));
  const counts = Object.fromEntries(raw.map(item => [item.chapter, Math.floor(item.exact)]));
  let left = total - Object.values(counts).reduce((acc, value) => acc + value, 0);
  for (const item of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
    if (left <= 0) break;
    counts[item.chapter]++;
    left--;
  }
  return counts;
}

export function shuffle(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

// Returns a copy of the question with its options in random order and `answer` pointing at the same option,
// so the position of the correct answer gives nothing away.
export function shuffleOptions(question, random) {
  const order = shuffle(question.options.map((_, index) => index), random);
  return {...question, options: order.map(index => question.options[index]), answer: order.indexOf(question.answer)};
}

export function buildExam(questions, {total = 40, seed = Date.now()} = {}) {
  const random = seededRandom(seed);
  const counts = allocate(total);
  const picked = [];
  for (const [chapter, count] of Object.entries(counts)) {
    const pool = shuffle(questions.filter(question => chapterOf(question) === chapter), random);
    picked.push(...pool.slice(0, count));
  }
  return shuffle(picked, random).map(question => shuffleOptions(question, random));
}

export function score(exam, answers) {
  const correct = exam.filter((question, index) => answers[index] === question.answer).length;
  const byChapter = {};
  exam.forEach((question, index) => {
    const chapter = chapterOf(question);
    byChapter[chapter] ??= {correct: 0, total: 0};
    byChapter[chapter].total++;
    if (answers[index] === question.answer) byChapter[chapter].correct++;
  });
  return {correct, total: exam.length, percent: Math.round(correct / exam.length * 100), passed: correct / exam.length >= PASS_MARK, byChapter};
}
