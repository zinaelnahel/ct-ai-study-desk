// Gamification rules: XP awarded once, ranks, streaks, daily goal, badges and stars.
import test from 'node:test';
import assert from 'node:assert/strict';
import {XP, RANKS, emptyProgress, normalizeProgress, award, rankFor, streak, todayXp, chapterStats, badges, stars, dayKey} from '../../src/game.js';
import {allChapters, questions} from '../../content/index.js';

const at = (iso) => new Date(`${iso}T12:00:00`);

test('XP for a reward key is awarded only once', () => {
  const progress = emptyProgress();
  assert.equal(award(progress, 'lesson:AI-1.1.1', XP.lesson, at('2026-12-10')), 20);
  assert.equal(award(progress, 'lesson:AI-1.1.1', XP.lesson, at('2026-12-10')), 0);
  assert.equal(progress.xp, 20);
  assert.equal(todayXp(progress, at('2026-12-10')), 20);
});

test('ranks climb with XP and report the distance to the next one', () => {
  assert.equal(rankFor(0).name, 'Bug Spotter');
  assert.equal(rankFor(99).toNext, 1);
  assert.equal(rankFor(100).name, 'Test Apprentice');
  const top = rankFor(RANKS.at(-1).xp + 500);
  assert.equal(top.next, null);
  assert.equal(top.ratio, 1);
  for (let index = 1; index < RANKS.length; index++) assert.ok(RANKS[index].xp > RANKS[index - 1].xp);
});

test('streak counts consecutive study days and survives until the day ends', () => {
  const progress = emptyProgress();
  for (const day of ['2026-12-07', '2026-12-08', '2026-12-09']) award(progress, null, 10, at(day));
  assert.equal(streak(progress, at('2026-12-09')), 3);
  assert.equal(streak(progress, at('2026-12-10')), 3, 'not studied yet today: streak still alive');
  assert.equal(streak(progress, at('2026-12-11')), 0, 'missed a day');
  assert.equal(dayKey(at('2026-12-10')), '2026-12-10');
});

test('badges unlock from real progress', () => {
  const progress = emptyProgress();
  const earned = () => badges(progress, allChapters).filter(badge => badge.earned).map(badge => badge.id);
  assert.deepEqual(earned(), []);
  progress.learned['AI-1.1.1'] = true;
  for (const question of questions.filter(item => item.lo === 'AI-6.1.5')) progress.answers[question.id] = {correct: true, everCorrect: true};
  progress.exams.push({percent: 92, passed: true});
  progress.trainer = 3;
  for (const id of ['first-step', 'first-answer', 'metamorphic-mage', 'exam-taker', 'exam-pass', 'exam-ace', 'confusion-crusher']) assert.ok(earned().includes(id), id);
  assert.ok(!earned().includes('red-teamer'));
});

test('a chapter crown needs every lesson and every question', () => {
  const progress = emptyProgress();
  const chapter = allChapters.find(item => item.chapter === '7');
  for (const lesson of chapter.lessons) progress.learned[lesson.lo] = true;
  assert.equal(chapterStats(progress, allChapters).find(item => item.chapter === '7').mastery, 0.5);
  for (const question of chapter.questions) progress.answers[question.id] = {correct: true, everCorrect: true};
  assert.equal(chapterStats(progress, allChapters).find(item => item.chapter === '7').mastery, 1);
  assert.ok(badges(progress, allChapters).find(badge => badge.id === 'chapter-7').earned);
});

test('stars and safe loading of stored progress', () => {
  assert.deepEqual([stars(10, 10), stars(7, 10), stars(4, 10), stars(1, 10), stars(0, 0)], [3, 2, 1, 0, 0]);
  assert.deepEqual(normalizeProgress(null), emptyProgress());
  assert.equal(normalizeProgress({xp: 'lots', exams: 'x'}).xp, 0);
  assert.deepEqual(normalizeProgress({exams: 'x'}).exams, []);
});
