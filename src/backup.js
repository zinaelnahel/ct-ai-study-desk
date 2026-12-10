// Progress backup: export to a file, read it back safely, and merge it with what is already in this browser.
import {emptyProgress} from './game.js';

const APP = 'ctai-quest';
const MAX_XP = 1_000_000;
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const amount = value => (Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), MAX_XP) : 0);
const entries = value => (isObject(value) ? Object.entries(value).filter(([key]) => key !== '__proto__') : []);
const percent = value => Number.isFinite(value) && value >= 0 && value <= 100;

export function createBackup(progress, now = new Date()) {
  return JSON.stringify({app: APP, version: 1, exportedAt: now.toISOString(), progress}, null, 2);
}

// Keeps only well-formed values, whatever the file contains.
export function sanitizeProgress(raw) {
  return {
    ...emptyProgress(),
    xp: amount(raw.xp),
    days: Object.fromEntries(entries(raw.days).filter(([day, xp]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && amount(xp)).map(([day, xp]) => [day, amount(xp)])),
    learned: Object.fromEntries(entries(raw.learned).filter(([, value]) => value === true)),
    answers: Object.fromEntries(entries(raw.answers).filter(([, value]) => isObject(value)).map(([id, value]) => [id, {correct: value.correct === true, everCorrect: value.everCorrect === true || value.correct === true, at: Number.isFinite(value.at) ? value.at : 0}])),
    exams: (Array.isArray(raw.exams) ? raw.exams : [])
      .filter(exam => isObject(exam) && percent(exam.percent) && Number.isFinite(exam.at) && Number.isInteger(exam.correct) && Number.isInteger(exam.total))
      .map(({percent: value, correct, total, passed, at}) => ({percent: value, correct, total, passed: passed === true, at})),
    trainer: amount(raw.trainer),
    syllabusLoaded: raw.syllabusLoaded === true,
    officialDone: raw.officialDone === true,
    rewarded: Object.fromEntries(entries(raw.rewarded).filter(([, value]) => value === true)),
  };
}

export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!isObject(data) || data.app !== APP || data.version !== 1 || !isObject(data.progress)) throw new Error('This is not a CT-AI Quest backup file.');
  return sanitizeProgress(data.progress);
}

// Combines two copies of progress without losing anything. Merging the same backup twice changes nothing.
export function mergeProgress(current, incoming) {
  const days = {...current.days};
  for (const [day, xp] of Object.entries(incoming.days)) days[day] = Math.max(days[day] ?? 0, xp);
  const answers = {...current.answers};
  for (const [id, answer] of Object.entries(incoming.answers)) {
    const own = answers[id];
    answers[id] = own ? {...(answer.at > own.at ? answer : own), everCorrect: Boolean(own.everCorrect || answer.everCorrect)} : answer;
  }
  const exams = [...new Map([...current.exams, ...incoming.exams].map(exam => [exam.at, exam])).values()].sort((a, b) => a.at - b.at);
  const learned = {...current.learned};
  for (const lo of Object.keys(incoming.learned)) learned[lo] = true;
  const earned = Object.values(days).reduce((sum, xp) => sum + xp, 0);
  return {
    ...current, days, answers, exams, learned,
    xp: Math.max(current.xp, incoming.xp, earned),
    trainer: Math.max(current.trainer, incoming.trainer),
    syllabusLoaded: Boolean(current.syllabusLoaded || incoming.syllabusLoaded),
    officialDone: Boolean(current.officialDone || incoming.officialDone),
    rewarded: {...current.rewarded, ...incoming.rewarded},
  };
}
