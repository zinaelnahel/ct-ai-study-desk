// Practice exam in the official CT-AI v2.0 format: 40 questions, 44 points, pass at 29 points.
import {seededRandom} from './trainers.js';

export const QUESTIONS = 40;
export const PASS_POINTS = 29;
export const MAX_POINTS = 44;
export const PASS_MARK = PASS_POINTS / MAX_POINTS;
export const CHOOSE_TWO = 2; // "choose TWO" questions per exam

// Questions per chapter, as in the official sample exam.
export const BLUEPRINT = Object.freeze({1: 6, 2: 3, 3: 7, 4: 7, 5: 6, 6: 9, 7: 2});

export function chapterOf(question) {
  return question.lo.split('-')[1].split('.')[0];
}

export const isMulti = question => Array.isArray(question.answer);
export const pointsFor = question => (question.k3 ? 2 : 1);

// A "choose TWO" question counts as answered once two options are chosen.
export const isComplete = (question, choice) => (isMulti(question) ? Array.isArray(choice) && choice.length === question.answer.length : Number.isInteger(choice));

export function isCorrect(question, choice) {
  if (!isComplete(question, choice)) return false;
  return isMulti(question) ? question.answer.every(index => choice.includes(index)) : choice === question.answer;
}

export function answerText(question, choice = question.answer) {
  return [].concat(choice ?? []).map(index => question.options[index]).join('; ');
}

export function shuffle(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

// Returns a copy of the question with its options in random order and `answer` pointing at the same option(s),
// so the position of the correct answer gives nothing away.
export function shuffleOptions(question, random) {
  const order = shuffle(question.options.map((_, index) => index), random);
  const moved = isMulti(question) ? question.answer.map(index => order.indexOf(index)).sort() : order.indexOf(question.answer);
  return {...question, options: order.map(index => question.options[index]), answer: moved};
}

// One question per learning objective, so each exam covers the syllabus broadly. Every K3 objective is always
// included (4 × 2 points), and exactly two questions are "choose TWO".
export function buildExam(questions, {seed = Date.now()} = {}) {
  const random = seededRandom(seed);
  const pools = new Map();
  for (const question of questions) pools.set(question.lo, [...(pools.get(question.lo) ?? []), question]);
  const isK3 = lo => pools.get(lo).some(question => question.k3);
  const objectives = Object.entries(BLUEPRINT).flatMap(([chapter, count]) => {
    const own = [...pools.keys()].filter(lo => lo.startsWith(`AI-${chapter}.`));
    const needed = own.filter(isK3);
    return [...needed, ...shuffle(own.filter(lo => !isK3(lo)), random)].slice(0, count);
  });
  const withTwo = new Set(shuffle(objectives.filter(lo => !isK3(lo) && pools.get(lo).some(isMulti)), random).slice(0, CHOOSE_TWO));
  const picked = objectives.map(lo => {
    const pool = pools.get(lo).filter(question => Boolean(question.k3) === isK3(lo) && isMulti(question) === withTwo.has(lo));
    return shuffle(pool, random)[0];
  });
  return shuffle(picked, random).map(question => shuffleOptions(question, random));
}

export function score(exam, answers) {
  let correct = 0;
  let points = 0;
  let maxPoints = 0;
  const byChapter = {};
  exam.forEach((question, index) => {
    const chapter = byChapter[chapterOf(question)] ??= {correct: 0, total: 0};
    const right = isCorrect(question, answers[index]);
    maxPoints += pointsFor(question);
    chapter.total++;
    if (!right) return;
    correct++;
    points += pointsFor(question);
    chapter.correct++;
  });
  return {correct, total: exam.length, points, maxPoints, percent: Math.round(points / maxPoints * 100), passed: points >= PASS_POINTS, byChapter};
}

// ---------- readiness ----------
export const READY = Object.freeze({exams: 3, percent: 80, mastered: 0.9});

// A conservative checklist: targets sit well above the pass mark. Only exams in the official format count.
export function readiness(progress, lessons, questions) {
  const learned = lessons.filter(lesson => progress.learned[lesson.lo]).length;
  const mastered = questions.filter(question => progress.answers[question.id]?.everCorrect).length;
  const recent = progress.exams.filter(exam => exam.total === MAX_POINTS).slice(-READY.exams);
  const good = recent.filter(exam => exam.percent >= READY.percent).length;
  const steps = [
    {id: 'lessons', done: learned === lessons.length, label: `Learn all ${lessons.length} lessons`, status: `${learned}/${lessons.length}`},
    {id: 'questions', done: mastered >= questions.length * READY.mastered, label: `Answer ${Math.round(READY.mastered * 100)}% of the questions correctly at least once`, status: `${mastered}/${questions.length}`},
    {id: 'exams', done: good === READY.exams, label: `Score ${READY.percent}% or more in your last ${READY.exams} practice exams`, status: `${good}/${READY.exams}`},
    {id: 'official', done: Boolean(progress.officialDone), label: 'Pass the official ISTQB sample exam, under exam conditions', status: ''},
  ];
  return {steps, done: steps.filter(step => step.done).length, ready: steps.every(step => step.done)};
}
