import ch1 from './ch1.js';
import ch2 from './ch2.js';
import ch3 from './ch3.js';
import ch4 from './ch4.js';
import ch5 from './ch5.js';
import ch6 from './ch6.js';
import ch7 from './ch7.js';
import {more} from './more.js';

const base = [ch1, ch2, ch3, ch4, ch5, ch6, ch7];

// Turns the short form in more.js into full questions. They cite their objective's section and starting page;
// `general` means the quote is only used to verify the page and is not shown as evidence.
const perObjective = {};
const extra = more.map(({two, list, match, k3, ...item}) => {
  perObjective[item.lo] = (perObjective[item.lo] ?? 0) + 1;
  const lesson = base.flatMap(chapter => chapter.lessons).find(entry => entry.lo === item.lo);
  return {
    id: `x-${item.lo.replace('AI-', '')}-${perObjective[item.lo]}`, ...item, answer: two ? [0, 1] : 0,
    ...(k3 && {k3}), ...(list && {list}), ...(match && {match}),
    cite: {...lesson.cite, general: true},
  };
});

export const allChapters = base.map(chapter => ({...chapter, questions: [...chapter.questions, ...extra.filter(question => question.lo.split('-')[1].startsWith(`${chapter.chapter}.`))]}));
export const lessons = allChapters.flatMap(chapter => chapter.lessons);
export const questions = allChapters.flatMap(chapter => chapter.questions);
