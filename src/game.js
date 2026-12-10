// Gamification: XP, ranks, daily streak, daily goal and badges. Pure functions over the progress object,
// so the rules are unit-tested and the UI only renders them.

export const XP = Object.freeze({lesson: 20, firstCorrect: 10, trainer: 15, examTaken: 50, examPassed: 100, syllabusLoaded: 25});
export const DAILY_GOAL = 60;

export const RANKS = Object.freeze([
  {xp: 0, name: 'Bug Spotter', emoji: '🐞'},
  {xp: 100, name: 'Test Apprentice', emoji: '🧪'},
  {xp: 300, name: 'Data Detective', emoji: '🔍'},
  {xp: 650, name: 'Model Inspector', emoji: '🧠'},
  {xp: 1100, name: 'Drift Hunter', emoji: '🌊'},
  {xp: 1700, name: 'Red Team Ranger', emoji: '🛡️'},
  {xp: 2400, name: 'Oracle Master', emoji: '🦉'},
  {xp: 3200, name: 'Exam Ready', emoji: '🏆'},
]);

export function emptyProgress() {
  return {xp: 0, days: {}, learned: {}, answers: {}, exams: [], trainer: 0, syllabusLoaded: false, officialDone: false, rewarded: {}};
}

export function normalizeProgress(value) {
  const base = emptyProgress();
  if (!value || typeof value !== 'object') return base;
  return {
    ...base, ...value,
    xp: Number.isFinite(value.xp) ? value.xp : 0,
    days: value.days && typeof value.days === 'object' ? value.days : {},
    learned: value.learned && typeof value.learned === 'object' ? value.learned : {},
    answers: value.answers && typeof value.answers === 'object' ? value.answers : {},
    exams: Array.isArray(value.exams) ? value.exams : [],
    rewarded: value.rewarded && typeof value.rewarded === 'object' ? value.rewarded : {},
  };
}

export function dayKey(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

// Adds XP once per reward key (e.g. "lesson:AI-1.1.1"); returns the XP actually awarded.
export function award(progress, key, amount, now = new Date()) {
  if (key && progress.rewarded[key]) return 0;
  if (key) progress.rewarded[key] = true;
  progress.xp += amount;
  const today = dayKey(now);
  progress.days[today] = (progress.days[today] ?? 0) + amount;
  return amount;
}

export function rankFor(xp) {
  let index = 0;
  RANKS.forEach((rank, position) => { if (xp >= rank.xp) index = position; });
  const current = RANKS[index];
  const next = RANKS[index + 1] ?? null;
  const span = next ? next.xp - current.xp : 1;
  return {...current, level: index + 1, next, toNext: next ? next.xp - xp : 0, ratio: next ? Math.min(1, (xp - current.xp) / span) : 1};
}

// Consecutive days with XP, ending today (or yesterday, so the streak survives until the day is over).
export function streak(progress, now = new Date()) {
  const has = date => (progress.days[dayKey(date)] ?? 0) > 0;
  const cursor = new Date(now);
  if (!has(cursor)) cursor.setDate(cursor.getDate() - 1);
  let count = 0;
  while (has(cursor)) {
    count++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}

export function todayXp(progress, now = new Date()) {
  return progress.days[dayKey(now)] ?? 0;
}

export function chapterStats(progress, chapters) {
  return chapters.map(chapter => {
    const learned = chapter.lessons.filter(lesson => progress.learned[lesson.lo]).length;
    const answered = chapter.questions.filter(question => progress.answers[question.id]);
    const mastered = chapter.questions.filter(question => progress.answers[question.id]?.everCorrect).length;
    const correctNow = answered.filter(question => progress.answers[question.id].correct).length;
    const mastery = (learned / chapter.lessons.length + mastered / chapter.questions.length) / 2;
    return {chapter: chapter.chapter, learned, lessons: chapter.lessons.length, mastered, questions: chapter.questions.length, answered: answered.length, correctNow, mastery};
  });
}

export function badges(progress, chapters, now = new Date()) {
  const stats = chapterStats(progress, chapters);
  const answers = Object.values(progress.answers);
  const allQuestions = chapters.flatMap(chapter => chapter.questions);
  const allCorrect = ids => ids.length > 0 && ids.every(id => progress.answers[id]?.everCorrect);
  const idsFor = lo => allQuestions.filter(question => question.lo === lo).map(question => question.id);
  const best = Math.max(0, ...progress.exams.map(exam => exam.percent));
  const list = [
    {id: 'first-step', emoji: '👣', name: 'First step', hint: 'Mark your first lesson as learned', earned: Object.keys(progress.learned).length > 0},
    {id: 'first-answer', emoji: '✅', name: 'First right answer', hint: 'Answer a quiz question correctly', earned: answers.some(answer => answer.everCorrect)},
    {id: 'citation-checker', emoji: '📜', name: 'Citation checker', hint: 'Load the official syllabus and verify the citations', earned: Boolean(progress.syllabusLoaded)},
    {id: 'confusion-crusher', emoji: '🧮', name: 'Confusion crusher', hint: 'Solve 3 confusion-matrix practice rounds', earned: progress.trainer >= 3},
    {id: 'red-teamer', emoji: '🛡️', name: 'Red teamer', hint: 'Get every red-teaming question right', earned: allCorrect(idsFor('AI-4.2.2'))},
    {id: 'metamorphic-mage', emoji: '🔮', name: 'Metamorphic mage', hint: 'Get every metamorphic-testing question right', earned: allCorrect(idsFor('AI-6.1.5'))},
    {id: 'constraint-keeper', emoji: '📐', name: 'Constraint keeper', hint: 'Get every dataset-constraint question right', earned: allCorrect(idsFor('AI-5.1.5'))},
    {id: 'streak-3', emoji: '🔥', name: '3-day streak', hint: 'Study 3 days in a row', earned: streak(progress, now) >= 3 || Boolean(progress.rewarded['badge:streak-3'])},
    {id: 'streak-7', emoji: '🌟', name: '7-day streak', hint: 'Study 7 days in a row', earned: streak(progress, now) >= 7 || Boolean(progress.rewarded['badge:streak-7'])},
    {id: 'exam-taker', emoji: '📝', name: 'Exam rehearsal', hint: 'Finish a practice exam', earned: progress.exams.length > 0},
    {id: 'exam-pass', emoji: '🎓', name: 'Pass mark', hint: 'Pass a practice exam', earned: progress.exams.some(exam => exam.passed)},
    {id: 'exam-ace', emoji: '💎', name: 'Ace', hint: 'Score 90% or more in a practice exam', earned: best >= 90},
    ...stats.map(item => ({id: `chapter-${item.chapter}`, emoji: ['', '🤖', '💎', '⚙️', '🧭', '🗂️', '🔬', '🚀'][item.chapter], name: `Chapter ${item.chapter} master`, hint: `Learn every lesson and master every question in chapter ${item.chapter}`, earned: item.learned === item.lessons && item.mastered === item.questions, chapter: item.chapter})),
  ];
  // A badge stays earned, even when new questions are added later.
  return list.map(item => ({...item, earned: item.earned || Boolean(progress.rewarded[`badge:${item.id}`])}));
}

// Stars for a finished quiz round.
export function stars(correct, total) {
  if (!total) return 0;
  const ratio = correct / total;
  return ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0;
}
