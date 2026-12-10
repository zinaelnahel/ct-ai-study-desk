// CT-AI Quest – browser app. No framework; ES modules loaded directly.
import {lessons, questions, allChapters} from './content/index.js';
import {parseSyllabus, quoteIsOnPage, pageText, normalizeForMatch, EXPECTED} from './src/syllabus.js';
import {glossary} from './content/glossary.js';
import {createStudyIndex} from './src/study-index.js';
import {createBackup, parseBackup, mergeProgress, sanitizeProgress} from './src/backup.js';
import {rememberPdf, recallPdf, forgetPdf} from './src/pdf-store.js';
import {extractPages} from './src/pdf-text.js';
import {createIndex} from './src/retrieval.js';
import {answerQuestion} from './src/answer.js';
import {confusionMetrics, randomMatrix, LOGIC_GATES, trainPerceptron, predict, seededRandom} from './src/trainers.js';
import {buildExam, score, chapterOf, isMulti, isComplete, isCorrect, answerText, pointsFor, readiness, PASS_POINTS, MAX_POINTS, shuffle, shuffleOptions} from './src/exam.js';
import {XP, DAILY_GOAL, RANKS, emptyProgress, normalizeProgress, award, rankFor, streak, todayXp, chapterStats, badges, stars, dayKey} from './src/game.js';

const CHAPTER_TITLES = {
  1: 'Introduction to AI',
  2: 'Quality characteristics',
  3: 'Machine learning',
  4: 'Testing AI-based systems',
  5: 'Input data testing',
  6: 'Model testing',
  7: 'ML development testing',
};
const CHAPTER_EMOJI = {1: '🤖', 2: '💎', 3: '⚙️', 4: '🧭', 5: '🗂️', 6: '🔬', 7: '🚀'};
const STORE_KEY = 'ctai-quest-v2';
const QUIZ_KEY = 'ctai-quest-quiz-v1';
const EXAM_KEY = 'ctai-quest-exam-v1';
const OLD_STORE_KEY = 'ctai-study-desk-v1';
const OFFICIAL_QUESTIONS = 'https://istqb.org/?sdm_process_download=1&download_id=9561';
const OFFICIAL_ANSWERS = 'https://istqb.org/?sdm_process_download=1&download_id=9564';
const SAMPLE_QUESTIONS = ['What is a metamorphic relation?', 'Data drift vs concept drift', 'How does RAG differ from fine-tuning?', 'What is shadow testing?', 'Explain 3.3.1'];
const state = {syllabus: null, index: createStudyIndex(lessons, glossary), currentLesson: lessons[0].lo};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- DOM helpers ----------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}
const $ = id => document.getElementById(id);
// replaceChildren() would print "null" for skipped optional parts, so drop them first.
const fill = (node, ...children) => node.replaceChildren(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
const chapterOfLo = lo => lo.split('-')[1].split('.')[0];

// ---------- progress & rewards ----------
function loadProgress() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) return sanitizeProgress(normalizeProgress(JSON.parse(saved)));
    const old = JSON.parse(localStorage.getItem(OLD_STORE_KEY) ?? 'null');
    if (old) return sanitizeProgress(normalizeProgress({learned: old.learned, answers: old.answers, exams: old.exams}));
  } catch { /* storage unavailable or corrupt */ }
  return emptyProgress();
}
let progress = loadProgress();
function saveProgress() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); } catch { /* private mode: keep in memory */ }
}

const MAX_TOASTS = 4;
// Another tab saved: take over its progress, so that this tab does not overwrite it later.
function followOtherTabs() {
  const reload = () => {
    try { if (!localStorage.getItem(STORE_KEY)) return; } catch { return; }
    progress = loadProgress();
    renderPlayer();
    if (!$('view-home').hidden) renderHome();
    if (!$('view-progress').hidden) renderProgress();
    if (!$('view-learn').hidden) renderOutline();
  };
  window.addEventListener('storage', event => { if (event.key === STORE_KEY) reload(); });
}

function toast(icon, text, xp) {
  const node = el('div', {class: 'toast', role: 'status'}, el('span', {'aria-hidden': 'true', text: icon}), el('span', {text}), xp ? el('span', {class: 'xp', text: `+${xp} XP`}) : null);
  $('toasts').append(node);
  while ($('toasts').children.length > MAX_TOASTS) $('toasts').firstElementChild.remove();
  setTimeout(() => node.remove(), 3200);
}

// Awards XP once per key, then announces rank-ups and newly earned badges.
// `quiet` skips the XP toast so a caller can announce one total instead.
function gain(key, amount, label, {quiet = false} = {}) {
  const before = rankFor(progress.xp).level;
  const got = award(progress, key, amount);
  if (got && !quiet) toast('✨', label, got);
  const after = rankFor(progress.xp);
  if (after.level > before) {
    toast(after.emoji, `Level up! You are now a ${after.name}`);
    confetti(160);
  }
  checkBadges();
  saveProgress();
  renderPlayer();
  return got;
}

function checkBadges() {
  for (const badge of badges(progress, allChapters)) {
    const key = `badge:${badge.id}`;
    if (badge.earned && !progress.rewarded[key]) {
      progress.rewarded[key] = true;
      toast(badge.emoji, `Badge unlocked: ${badge.name}`);
      confetti(90);
    }
  }
}

function recordAnswer(question, choice, options) {
  const correct = isCorrect(question, choice);
  const previous = progress.answers[question.id];
  progress.answers[question.id] = {correct, everCorrect: Boolean(previous?.everCorrect || correct), at: Date.now()};
  saveProgress();
  return correct ? gain(`q:${question.id}`, XP.firstCorrect, 'Correct answer', options) : 0;
}

// ---------- confetti ----------
function confetti(count = 120) {
  if (reducedMotion) return;
  const canvas = $('confetti');
  const context = canvas.getContext('2d');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const colours = ['#6d28d9', '#db2777', '#f97316', '#fbbf24', '#14b8a6', '#2563eb', '#22c55e'];
  const pieces = Array.from({length: count}, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * 200, y: innerHeight * .35,
    vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 4, size: 6 + Math.random() * 6,
    rotation: Math.random() * 6, spin: (Math.random() - .5) * .3, colour: colours[Math.floor(Math.random() * colours.length)],
  }));
  let frame = 0;
  const tick = () => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const piece of pieces) {
      piece.vy += .35;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.rotation += piece.spin;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.rotation);
      context.fillStyle = piece.colour;
      context.fillRect(-piece.size / 2, -piece.size / 3, piece.size, piece.size * .66);
      context.restore();
    }
    if (++frame < 140) requestAnimationFrame(tick);
    else context.clearRect(0, 0, canvas.width, canvas.height);
  };
  requestAnimationFrame(tick);
}

// ---------- player card ----------
function renderPlayer() {
  const rank = rankFor(progress.xp);
  const days = streak(progress);
  const earned = badges(progress, allChapters).filter(badge => badge.earned).length;
  fill($('player'), 
    el('div', {class: 'rank'}, el('span', {'aria-hidden': 'true', text: rank.emoji}), `Level ${rank.level} · ${rank.name}`),
    el('p', {class: 'sub', text: rank.next ? `${rank.toNext} XP to ${rank.next.name}` : 'Top rank reached – go book that exam!'}),
    el('div', {class: 'xpbar', role: 'progressbar', 'aria-label': 'Progress to next level', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(rank.ratio * 100))}, el('span', {style: `width:${Math.round(rank.ratio * 100)}%`})),
    el('div', {class: 'statrow'},
      el('div', {class: 'stat'}, el('strong', {text: String(progress.xp)}), 'XP'),
      el('div', {class: 'stat'}, el('strong', {text: `${days}`}), days === 1 ? 'day streak 🔥' : 'days streak 🔥'),
      el('div', {class: 'stat stat-badges'}, el('strong', {text: `${earned}`}), earned === 1 ? 'badge' : 'badges')));
}

// ---------- routing ----------
const VIEWS = ['home', 'learn', 'ask', 'quiz', 'exam', 'glossary', 'progress'];
const VIEW_TITLES = {home: 'Base camp', learn: 'Learn', ask: 'Ask the syllabus', quiz: 'Quiz', exam: 'Practice exam', glossary: 'Keywords', progress: 'Trophies'};
const BASE_TITLE = document.title;
let shownPage = null;

function focusHeading(heading) {
  if (!heading) return;
  heading.setAttribute('tabindex', '-1');
  heading.focus({preventScroll: true});
}

// After moving to another page: start at the top and move focus to its heading. Re-rendering the same page
// (for example after loading the PDF) and the first load leave scroll and focus alone.
function arrive(view, arg) {
  const lesson = view === 'learn' ? lessons.find(item => item.lo === state.currentLesson) : null;
  document.title = view === 'home' ? BASE_TITLE : `${lesson && arg ? lesson.title : VIEW_TITLES[view]} – CT-AI Quest`;
  const page = lesson ? `learn/${lesson.lo}/${Boolean(arg)}` : view;
  const moved = shownPage !== null && shownPage !== page;
  shownPage = page;
  if (!moved) return;
  window.scrollTo(0, 0);
  if (view === 'quiz' && state.quizStarting) {
    state.quizStarting = false;
    showQuizStart();
  } else if (lesson && arg) {
    // On narrow screens the lesson sits below the outline, so bring it into view.
    if (window.matchMedia('(max-width: 960px)').matches) $('lesson').scrollIntoView();
    focusHeading($('lesson').querySelector('h2'));
  } else {
    focusHeading($(`view-${view}`).querySelector('h1'));
  }
}

function route() {
  const [view, arg] = location.hash.replace('#', '').split('/');
  const current = VIEWS.includes(view) ? view : 'home';
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== current;
  for (const link of document.querySelectorAll('.tabs a')) {
    if (link.dataset.view === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (current === 'home') renderHome();
  if (current === 'learn') {
    if (arg && lessons.some(lesson => lesson.lo === arg)) state.currentLesson = arg;
    renderLearn();
  }
  if (current === 'glossary') renderGlossary();
  if (current === 'progress') renderProgress();
  if (current === 'ask') renderChips();
  arrive(current, arg);
}

function nextLesson() {
  return lessons.find(lesson => !progress.learned[lesson.lo]) ?? lessons[0];
}

// ---------- Base camp ----------
function renderHome() {
  const rank = rankFor(progress.xp);
  const today = todayXp(progress);
  const goalPercent = Math.min(100, Math.round(today / DAILY_GOAL * 100));
  const learned = Object.keys(progress.learned).filter(lo => progress.learned[lo]).length;
  const next = nextLesson();
  const stats = chapterStats(progress, allChapters);
  const earned = badges(progress, allChapters);
  const greeting = learned === 0 ? 'Hoo-hoo! Ready for your first lesson?' : goalPercent >= 100 ? 'Daily goal done – you\'re on fire!' : `Welcome back, ${rank.name}!`;
  fill($('home-area'), 
    el('section', {class: 'hero'},
      el('div', {},
        el('p', {class: 'speech', text: greeting}),
        el('p', {class: 'eyebrow', text: 'ISTQB CT-AI · syllabus v2.0'}),
        el('h1', {id: 'home-heading', text: 'Level up for the AI Testing exam'}),
        el('p', {text: 'Bite-size lessons, quick quizzes and a real exam rehearsal. Earn XP, keep your streak, collect badges – and every answer is backed by the official syllabus.'}),
        el('div', {class: 'actions'},
          learned === lessons.length
            ? el('a', {class: 'button sun big', href: '#exam'}, 'Take a practice exam →')
            : el('a', {class: 'button sun big', href: `#learn/${next.lo}`}, learned ? `Continue: ${next.lo}` : 'Start lesson 1', ' →'),
          el('a', {class: 'button ghost', href: '#quiz'}, '⚡ Quick quiz'))),
      el('img', {src: 'img/ora.svg', alt: 'Ora, the test-oracle owl mascot', width: '240', height: '260'})),
    el('div', {class: 'home-grid'},
      el('section', {class: 'card goal', 'aria-label': 'Daily goal'},
        el('div', {class: 'ring', style: `--p:${goalPercent};--ring:#f97316`}, el('span', {text: `${goalPercent}%`})),
        el('div', {}, el('h2', {text: 'Daily goal'}), el('p', {class: 'notice', text: `${today} / ${DAILY_GOAL} XP today`}), el('p', {}, `🔥 ${streak(progress)}-day streak`))),
      el('section', {class: 'card goal', 'aria-label': 'Level'},
        el('div', {class: 'ring', style: `--p:${Math.round(rank.ratio * 100)}`}, el('span', {text: rank.emoji})),
        el('div', {}, el('h2', {text: `Level ${rank.level}`}), el('p', {class: 'notice', text: rank.name}), el('p', {text: rank.next ? `${rank.toNext} XP to ${rank.next.name}` : 'Max level!'}))),
      el('section', {class: 'card', 'aria-label': 'Lessons learned'},
        el('h2', {text: 'Lessons'}), el('p', {class: 'big-number', text: `${learned}/${lessons.length}`}), el('p', {class: 'notice', text: 'learning objectives mastered'}))),
    readinessCard(),
    el('section', {class: 'card'},
      el('h2', {text: '🗺️ Your quest map'}),
      el('p', {class: 'notice', text: 'Seven chapters. Learn every lesson and master every question to crown a chapter.'}),
      el('div', {class: 'map'}, ...stats.map(item => {
        const chapterLessons = allChapters.find(chapter => chapter.chapter === item.chapter).lessons;
        const firstOpen = chapterLessons.find(lesson => !progress.learned[lesson.lo]) ?? chapterLessons[0];
        const percent = Math.round(item.mastery * 100);
        return el('button', {type: 'button', class: 'island', 'data-ch': item.chapter, onclick: () => { location.hash = `learn/${firstOpen.lo}`; }},
          percent === 100 ? el('span', {class: 'crown', 'aria-label': 'Chapter mastered', text: '👑'}) : null,
          el('span', {class: 'num', text: item.chapter}),
          el('h3', {text: `${CHAPTER_EMOJI[item.chapter]} ${CHAPTER_TITLES[item.chapter]}`}),
          el('span', {class: 'meter', 'aria-hidden': 'true'}, el('span', {style: `width:${percent}%`})),
          el('small', {text: `${item.learned}/${item.lessons} lessons · ${item.mastered}/${item.questions} questions · ${percent}%`}));
      }))),
    el('section', {class: 'card'},
      el('h2', {text: '🏅 Badges'}),
      el('div', {class: 'shelf', role: 'list'}, ...earned.map(badge => el('span', {role: 'listitem', class: badge.earned ? '' : 'off', title: `${badge.name}${badge.earned ? '' : ` – ${badge.hint}`}`, 'aria-label': `${badge.name}: ${badge.earned ? 'earned' : 'locked'}`, text: badge.emoji}))),
      el('p', {}, el('a', {href: '#progress'}, 'See all trophies →'))));
}

// ---------- exam readiness ----------
function readinessCard() {
  const state = readiness(progress, lessons, questions);
  const links = {lessons: ['#learn', 'Go to lessons'], questions: ['#quiz', 'Go to the quiz'], exams: ['#exam', 'Take a practice exam']};
  return el('section', {class: 'card', id: 'readiness', 'aria-labelledby': 'readiness-title'},
    el('h2', {id: 'readiness-title', text: state.ready ? '🎓 You look ready – book your exam!' : '🎓 Are you ready for the real exam?'}),
    el('p', {class: 'notice', text: `${state.done} of ${state.steps.length} goals reached. They are set well above the pass mark of ${PASS_POINTS} out of ${MAX_POINTS} points, to give you a safety margin.`}),
    el('ul', {class: 'goals'}, ...state.steps.map(step => el('li', {class: step.done ? 'done' : ''},
      el('span', {class: 'tick', role: 'img', 'aria-label': step.done ? 'Done' : 'Not done yet', text: step.done ? '✅' : '⬜'}),
      el('span', {}, step.label, step.status ? el('strong', {text: ` ${step.status}`}) : null, ' ',
        links[step.id] && !step.done ? el('a', {href: links[step.id][0]}, links[step.id][1]) : null,
        step.id === 'official' ? [el('a', {href: OFFICIAL_QUESTIONS, target: '_blank', rel: 'noopener'}, 'Questions ↗'), ' · ', el('a', {href: OFFICIAL_ANSWERS, target: '_blank', rel: 'noopener'}, 'Answers ↗'), ' ',
          el('button', {type: 'button', class: 'linkish', id: 'official-toggle', onclick: () => {
            progress.officialDone = !progress.officialDone;
            saveProgress();
            renderHome();
            $('official-toggle').focus({preventScroll: true});
          }}, step.done ? 'Undo' : 'I passed it')] : null)))),
    state.ready ? el('p', {text: 'No study tool can promise a pass, but you have done the preparation. Read the syllabus once more and get a good night\'s sleep.'}) : null);
}

// ---------- citations ----------
function citationBlock(cite) {
  const section = state.syllabus?.sections.find(item => item.id === cite.section);
  const label = `§${cite.section}${section ? ` ${section.title}` : ''}, ${cite.general ? 'from p.' : 'p.'} ${cite.page}`;
  const block = el('div', {class: 'cite'}, el('strong', {text: '📜 Syllabus: '}), label, cite.general ? null : [el('br'), el('q', {text: cite.quote})]);
  if (state.syllabus) {
    const check = quoteIsOnPage(state.syllabus, cite);
    if (!cite.general) block.append(' ', el('span', {class: `badge ${check.ok ? 'ok' : 'fail'}`, text: check.ok ? 'Verified in your PDF' : 'Not found in your PDF'}));
    block.append(' ', el('button', {type: 'button', class: 'linkish', onclick: () => showPage(cite.page, cite.general ? null : cite.quote, label)}, 'Show the page'));
  }
  return block;
}

function highlight(text, phrase) {
  const container = el('pre', {tabindex: '0', 'aria-label': 'Syllabus page text'});
  const needle = phrase ? normalizeForMatch(phrase) : '';
  const map = [];
  let flat = '';
  for (let index = 0; index < text.length; index++) {
    for (const char of normalizeForMatch(text[index])) {
      flat += char;
      map.push(index);
    }
  }
  const at = needle ? flat.indexOf(needle) : -1;
  if (at < 0) {
    container.textContent = text;
    return container;
  }
  const start = map[at];
  const end = map[at + needle.length - 1] + 1;
  container.append(text.slice(0, start), el('mark', {text: text.slice(start, end)}), text.slice(end));
  return container;
}

function showPage(page, quote, label) {
  const current = pageText(state.syllabus.pages, page);
  const spills = quote && !normalizeForMatch(current).includes(normalizeForMatch(quote));
  const text = `${current}\n${spills ? pageText(state.syllabus.pages, page + 1) : ''}`.trim();
  $('source-title').textContent = label;
  fill($('source-body'), el('p', {class: 'notice', text: `Page ${page} from your copy of the official syllabus.`}), highlight(text, quote));
  $('source-dialog').showModal();
}

// ---------- Learn ----------
const objectiveText = lo => state.syllabus?.objectives.find(item => item.id === lo)?.text;
const kLevel = lo => state.syllabus?.objectives.find(item => item.id === lo)?.level ?? (questions.some(question => question.lo === lo && question.k3) ? 'K3' : 'K2');

function renderOutline() {
  const outline = $('outline');
  fill(outline, );
  for (const chapter of allChapters) {
    const group = el('div', {'data-ch': chapter.chapter});
    group.append(el('h2', {'data-n': chapter.chapter, text: CHAPTER_TITLES[chapter.chapter]}));
    for (const lesson of chapter.lessons) {
      group.append(el('button', {
        type: 'button', class: progress.learned[lesson.lo] ? 'done' : undefined,
        'aria-current': lesson.lo === state.currentLesson ? 'true' : undefined,
        onclick: () => { location.hash = `learn/${lesson.lo}`; },
      }, el('span', {class: 'id', text: lesson.lo.replace('AI-', '')}), el('span', {text: lesson.title})));
    }
    outline.append(group);
  }
  // Scroll only the outline, never the whole page.
  const active = outline.querySelector('[aria-current="true"]');
  if (active) {
    const box = outline.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.top < box.top || item.bottom > box.bottom) outline.scrollTop += item.top - box.top - box.height / 3;
  }
}

function confusionTrainer() {
  const inputs = {};
  let solved = false;
  const output = el('ul', {class: 'metrics'});
  const feedback = el('p', {'aria-live': 'polite'});
  const show = value => (value === null ? 'n/a' : `${value}`);
  const read = () => Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, Number(input.value)]));
  const update = () => {
    try {
      const metrics = confusionMetrics(read());
      fill(output, 
        el('li', {}, 'Accuracy', el('strong', {text: `${show(metrics.accuracy)}%`})),
        el('li', {}, 'Precision', el('strong', {text: `${show(metrics.precision)}%`})),
        el('li', {}, 'Recall', el('strong', {text: `${show(metrics.recall)}%`})),
        el('li', {}, 'F1-score', el('strong', {text: show(metrics.f1)})));
    } catch (error) {
      fill(output, el('li', {text: error.message}));
    }
  };
  const field = (key, label, value) => {
    inputs[key] = el('input', {type: 'number', min: '0', step: '1', value: String(value), id: `cm-${key}`, oninput: () => {
      challenge.hidden = true; // changing the counts ends the challenge
      output.hidden = false;
      update();
    }});
    return el('label', {for: `cm-${key}`}, label, inputs[key]);
  };
  const precisionGuess = el('input', {type: 'number', step: '0.1', id: 'guess-precision'});
  const recallGuess = el('input', {type: 'number', step: '0.1', id: 'guess-recall'});
  const challenge = el('div', {hidden: true},
    el('p', {}, el('strong', {text: 'Challenge: '}), 'work out precision and recall (in %) for the matrix above, then check.'),
    el('div', {class: 'guess'},
      el('label', {for: 'guess-precision'}, 'Precision %', precisionGuess),
      el('label', {for: 'guess-recall'}, 'Recall %', recallGuess),
      el('button', {type: 'button', class: 'button', onclick: () => {
        if (solved) return;
        const metrics = confusionMetrics(read());
        const close = (guess, actual) => actual !== null && guess !== '' && Math.abs(Number(guess) - actual) <= 0.5;
        if (close(precisionGuess.value, metrics.precision) && close(recallGuess.value, metrics.recall)) {
          solved = true;
          // Each matrix pays once.
          const key = `trainer:${Object.values(read()).join('-')}`;
          if (!progress.rewarded[key]) progress.trainer += 1;
          gain(key, XP.trainer, 'Matrix solved');
          feedback.textContent = `🎉 Spot on! Precision ${metrics.precision}%, recall ${metrics.recall}%.`;
          output.hidden = false;
          update();
          confetti(70);
        } else {
          feedback.textContent = '🤔 Not quite. Precision = TP / (TP + FP); recall = TP / (TP + FN). Try again, or reveal the answer.';
        }
      }}, 'Check'),
      el('button', {type: 'button', class: 'button ghost', onclick: () => { output.hidden = false; update(); }}, 'Reveal')),
    feedback);
  const practise = () => {
    const matrix = randomMatrix();
    for (const [key, value] of Object.entries(matrix)) inputs[key].value = String(value);
    precisionGuess.value = '';
    recallGuess.value = '';
    feedback.textContent = '';
    output.hidden = true;
    challenge.hidden = false;
    solved = false;
    precisionGuess.focus();
  };
  const grid = el('div', {class: 'matrix'},
    el('span'), el('strong', {text: 'Actual +'}), el('strong', {text: 'Actual −'}),
    el('strong', {text: 'Predicted +'}), field('tp', 'TP', 40), field('fp', 'FP', 10),
    el('strong', {text: 'Predicted −'}), field('fn', 'FN', 20), field('tn', 'TN', 30));
  update();
  return el('section', {class: 'trainer', 'aria-labelledby': 'cm-title'},
    el('h3', {id: 'cm-title', text: '🧮 Trainer: confusion-matrix calculator'}),
    el('p', {text: `Change the counts and watch the metrics move. Then take a challenge round: +${XP.trainer} XP for each one you solve.`}),
    grid, output,
    el('div', {class: 'lesson-actions'}, el('button', {type: 'button', class: 'button sun', onclick: practise}, '🎲 New practice matrix')),
    challenge);
}

function perceptronTrainer() {
  const select = el('select', {id: 'gate'}, ...Object.keys(LOGIC_GATES).map(name => el('option', {value: name, text: name})));
  const log = el('div', {'aria-live': 'polite'});
  const run = () => {
    const rows = LOGIC_GATES[select.value];
    const result = trainPerceptron(rows);
    const table = el('table', {class: 'truth'},
      el('tr', {}, el('th', {text: 'x1'}), el('th', {text: 'x2'}), el('th', {text: 'target'}), el('th', {text: 'perceptron'})),
      ...rows.map(row => el('tr', {}, el('td', {text: row[0]}), el('td', {text: row[1]}), el('td', {text: row[2]}), el('td', {text: predict(result, row.slice(0, 2))}))));
    fill(log, 
      el('p', {text: result.converged
        ? `✅ Learned ${select.value} in ${result.epochs} epoch(s): weights ${result.weights.join(', ')}, bias ${result.bias}.`
        : `❌ Did not converge after ${result.epochs} epochs – ${select.value} is not linearly separable, so a single-layer perceptron cannot learn it.`}),
      table);
  };
  return el('section', {class: 'trainer', 'aria-labelledby': 'pc-title'},
    el('h3', {id: 'pc-title', text: '🧠 Trainer: a perceptron learning a logic gate'}),
    el('p', {text: 'One neuron: weighted sum + bias, then a step function. Each epoch, wrong answers nudge the weights. Try XOR to see why deeper networks are needed.'}),
    el('div', {class: 'filters'}, el('label', {for: 'gate', text: 'Gate'}), select, el('button', {type: 'button', class: 'button', onclick: run}, 'Train')),
    log);
}

function renderLearn() {
  renderOutline();
  const lesson = lessons.find(item => item.lo === state.currentLesson) ?? lessons[0];
  const chapter = chapterOfLo(lesson.lo);
  const level = kLevel(lesson.lo);
  const statement = objectiveText(lesson.lo);
  const index = lessons.indexOf(lesson);
  const learned = Boolean(progress.learned[lesson.lo]);
  const article = $('lesson');
  article.setAttribute('data-ch', chapter);
  fill(article, 
    el('div', {class: 'meta'},
      el('span', {class: 'pill ch', text: `${CHAPTER_EMOJI[chapter]} Chapter ${chapter}`}),
      el('span', {class: 'pill', text: lesson.lo}),
      el('span', {class: `pill${level === 'K3' ? ' k3' : ''}`, text: level === 'K3' ? 'K3 · apply / calculate' : `${level} · understand`})),
    el('h2', {text: lesson.title}),
    statement ? el('p', {class: 'objective'}, el('strong', {text: 'Learning objective: '}), statement) : null,
    el('p', {class: 'plain', text: lesson.plain}),
    el('ul', {class: 'points'}, ...lesson.points.map(point => el('li', {text: point}))),
    el('div', {class: 'tiles'},
      el('div', {class: 'box'}, el('strong', {text: '💡 Example'}), lesson.example),
      el('div', {class: 'box remember'}, el('strong', {text: '🧠 Remember'}), lesson.remember)),
    citationBlock(lesson.cite),
    lesson.lo === 'AI-3.3.1' ? confusionTrainer() : null,
    lesson.lo === 'AI-3.4.1' ? perceptronTrainer() : null,
    el('div', {class: 'lesson-actions'},
      el('button', {type: 'button', id: 'lesson-toggle', class: learned ? 'button ghost' : 'button sun', onclick: () => {
        progress.learned[lesson.lo] = !learned;
        saveProgress();
        if (!learned) gain(`lesson:${lesson.lo}`, XP.lesson, `Lesson ${lesson.lo} learned`);
        renderLearn();
        $('lesson-toggle').focus({preventScroll: true}); // the old button was replaced
      }}, learned ? 'Learned ✓' : `Mark as learned (+${XP.lesson} XP)`),
      el('button', {type: 'button', class: 'button ghost', onclick: () => startQuiz(questions.filter(question => question.lo === lesson.lo), lesson.lo)}, `⚡ Practise ${lesson.lo}`),
      index > 0 ? el('a', {class: 'button ghost', href: `#learn/${lessons[index - 1].lo}`}, '← Previous') : null,
      index < lessons.length - 1 ? el('a', {class: 'button', href: `#learn/${lessons[index + 1].lo}`}, 'Next →') : null));
}

// ---------- Ask ----------
function renderChips() {
  fill($('ask-chips'), ...SAMPLE_QUESTIONS.map(question => el('button', {type: 'button', class: 'chip', onclick: () => { $('ask-input').value = question; renderAnswer(question); }}, question)));
}

function markSentences(text, highlights) {
  const paragraph = el('p');
  let rest = text;
  for (const sentence of highlights) {
    const at = rest.indexOf(sentence);
    if (at < 0) continue;
    paragraph.append(rest.slice(0, at), el('mark', {text: sentence}));
    rest = rest.slice(at + sentence.length);
  }
  paragraph.append(rest);
  return paragraph;
}

// A result from the built-in lessons: the explanation, the points that match best, and a link to the lesson.
function lessonPassage({chunk, citation, highlights}, question) {
  const asked = question.toLowerCase();
  const best = [...chunk.lesson.points, ...chunk.terms].filter(point => (chunk.terms.includes(point) && asked.includes(point.split(/:| \(/)[0].toLowerCase())) || highlights.some(text => text.includes(point.replace(/[.!?]$/, '')) || point.includes(text.replace(/[.!?]$/, ''))));
  return el('article', {class: 'card passage'},
    el('h3', {text: citation}),
    markSentences(chunk.lesson.plain, highlights),
    best.length ? el('ul', {}, ...best.map(point => el('li', {}, el('mark', {text: point})))) : null,
    el('p', {}, el('a', {href: `#learn/${chunk.id}`}, 'Open the lesson →')));
}

function renderAnswer(question) {
  const target = $('ask-result');
  const result = answerQuestion(state.index, question);
  if (result.status === 'abstained') {
    fill(target, el('div', {class: 'card'},
      el('h2', {text: 'Not covered by the syllabus'}),
      el('p', {text: result.reason === 'empty' ? 'Type a question first.' : '🦉 I could not find this in the CT-AI material, so I won\'t guess. Try different words or a section number like 6.1.5.'}),
      result.nearest?.length ? el('p', {class: 'notice', text: `Closest sections: ${result.nearest.map(chunk => `§${chunk.section} ${chunk.title}`).join('; ')}`}) : null));
    return;
  }
  const passages = result.passages.map(passage => passage.chunk.lesson ? lessonPassage(passage, question) : el('article', {class: 'card passage'},
    el('h3', {text: passage.citation}),
    markSentences(passage.chunk.text, passage.highlights),
    el('button', {type: 'button', class: 'linkish', onclick: () => showPage(passage.chunk.pages[0], passage.highlights[0], passage.citation)}, 'Show the page')));
  fill(target, ...passages);
}

// ---------- Quiz ----------
// Next/Previous replace the question, so move keyboard focus to the new one.
function focusQuestion(area) {
  const legend = area.querySelector('legend');
  legend?.setAttribute('tabindex', '-1');
  legend?.focus();
}

// `onAnswer` receives an option index, or a list of indexes for a "choose TWO" question.
// With feedback, the answer is final; without it (exam), it can be changed.
let cardCount = 0;
function questionCard(question, {onAnswer, showFeedback = true, chosen} = {}) {
  const group = `opt-${++cardCount}`; // unique, so the same question open in quiz and exam stays independent
  const multi = isMulti(question);
  const picked = new Set([].concat(chosen ?? []));
  const feedback = el('div', {class: 'feedback', 'aria-live': 'polite'});
  const right = [].concat(question.answer);
  const inputs = question.options.map((option, index) => el('input', {type: multi ? 'checkbox' : 'radio', name: group, value: String(index), checked: picked.has(index)}));
  const optionNodes = question.options.map((option, index) => el('label', {class: 'option'}, inputs[index], el('span', {class: 'key', 'aria-hidden': 'true', text: 'ABCDE'[index]}), el('span', {text: option})));
  const value = () => (multi ? [...picked].sort() : [...picked][0]);
  const limit = () => inputs.forEach((input, index) => { if (multi) input.disabled = picked.size >= right.length && !picked.has(index); });
  const reveal = () => {
    const choice = value();
    const good = isCorrect(question, choice);
    optionNodes.forEach((node, index) => {
      node.classList.toggle('correct', right.includes(index));
      node.classList.toggle('wrong', picked.has(index) && !right.includes(index));
      inputs[index].disabled = true;
    });
    check?.remove();
    fill(feedback,
      el('p', {}, el('span', {class: `verdict ${good ? 'right' : 'wrongv'}`, text: good ? '🎉 Correct! ' : `💡 Not quite – ${multi ? 'the answers are' : 'the answer is'} “${answerText(question)}”. `}), question.why),
      citationBlock(question.cite));
    onAnswer?.(choice);
  };
  const check = multi && showFeedback ? el('button', {type: 'button', class: 'button', disabled: true, onclick: reveal}, 'Check answer') : null;
  inputs.forEach((input, index) => input.addEventListener('change', () => {
    if (!multi) picked.clear();
    if (input.checked) picked.add(index);
    else picked.delete(index);
    limit();
    if (check) check.disabled = !isComplete(question, value());
    else if (showFeedback) reveal();
    else onAnswer?.(value());
  }));
  limit();
  return el('div', {class: 'card question', 'data-ch': chapterOf(question)},
    el('fieldset', {},
      el('legend', {text: question.stem}),
      question.list ? el('ul', {class: 'given'}, ...question.list.map(item => el('li', {text: item}))) : null,
      question.match ? el('div', {class: 'match'}, el('ol', {}, ...question.match[0].map(item => el('li', {text: item}))), el('ol', {type: 'A'}, ...question.match[1].map(item => el('li', {text: item})))) : null,
      ...optionNodes),
    check,
    question.k3 ? el('p', {class: 'notice'}, el('span', {class: 'pill k3', text: 'K3'}), ' application question, worth 2 points in the exam') : null,
    feedback);
}

// A short round prefers questions that were not answered correctly yet.
function chooseRound(pool, size, random) {
  const mastered = question => Boolean(progress.answers[question.id]?.everCorrect);
  const mixed = shuffle(pool, random);
  return size ? shuffle([...mixed.filter(question => !mastered(question)), ...mixed.filter(mastered)].slice(0, size), random) : mixed;
}

// A new quiz starts below the settings, which on a phone is off screen: bring the first question into view.
function showQuizStart() {
  const area = $('quiz-area');
  if (area.getBoundingClientRect().bottom > innerHeight) area.scrollIntoView();
  const legend = area.querySelector('legend');
  legend?.setAttribute('tabindex', '-1');
  legend?.focus({preventScroll: true});
}

function clearSavedQuiz() {
  try { localStorage.removeItem(QUIZ_KEY); } catch { /* storage unavailable */ }
}
function resumeQuiz() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUIZ_KEY) ?? 'null');
    if (!saved) return;
    const order = saved.ids.map(id => questions.find(question => question.id === id));
    const numbers = [saved.position, saved.correct, saved.combo, saved.best];
    if (order.length && order.every(Boolean) && numbers.every(value => Number.isInteger(value) && value >= 0) && saved.position < order.length) {
      startQuiz(order, String(saved.label), {saved});
      return;
    }
  } catch { /* unreadable: start fresh */ }
  clearSavedQuiz();
}

function startQuiz(pool, label, {size = 0, saved = null} = {}) {
  const alreadyHere = !$('view-quiz').hidden;
  if (!saved) location.hash = 'quiz';
  const area = $('quiz-area');
  if (!pool.length) {
    fill(area, el('div', {class: 'card'}, el('p', {class: 'notice', text: '🎉 Nothing to review here – no missed questions in this set. Pick another one!'})));
    return;
  }
  const random = seededRandom(Date.now());
  const order = (saved ? pool : chooseRound(pool, size, random)).map(question => shuffleOptions(question, random));
  let position = saved?.position ?? 0;
  let correct = saved?.correct ?? 0;
  let combo = saved?.combo ?? 0;
  let best = saved?.best ?? 0;
  // Kept in this browser, so a reload continues with the next open question.
  const save = next => {
    if (next >= order.length) { clearSavedQuiz(); return; }
    try { localStorage.setItem(QUIZ_KEY, JSON.stringify({ids: order.map(question => question.id), label, position: next, correct, combo, best})); } catch { /* private mode */ }
  };
  save(position);
  const show = () => {
    if (position >= order.length) {
      const earnedStars = stars(correct, order.length);
      if (earnedStars === 3) confetti(150);
      fill(area, el('div', {class: 'card finish'},
        el('img', {src: 'img/ora.svg', alt: ''}),
        el('p', {class: 'starline', 'aria-label': `${earnedStars} of 3 stars`}, ...[1, 2, 3].map(star => el('span', {class: star <= earnedStars ? '' : 'off', 'aria-hidden': 'true', text: '⭐'}))),
        el('p', {class: 'result', text: `${correct} of ${order.length} correct`}),
        el('p', {class: 'notice', text: earnedStars === 3 ? 'Flawless – the owl approves!' : earnedStars === 2 ? 'Great run! Review the misses and go for three stars.' : 'Every miss is a lesson. Try "only questions I got wrong" next.'}),
        el('p', {text: `Best combo: ${best} 🔥`}),
        el('div', {class: 'lesson-actions', style: 'justify-content:center'},
          el('button', {type: 'button', class: 'button', onclick: () => startQuiz(pool, label, {size})}, 'Play again'),
          el('a', {class: 'button ghost', href: '#home'}, 'Back to base camp'))));
      return;
    }
    const question = order[position];
    const comboBadge = el('span', {class: `combo${combo >= 3 ? ' hot' : ''}`, text: `Combo ×${combo} 🔥`});
    const next = el('button', {type: 'button', class: 'button', disabled: true, onclick: () => { position++; show(); focusQuestion(area); }}, position === order.length - 1 ? 'Finish' : 'Next question →');
    fill(area, 
      el('div', {class: 'quizbar'},
        el('span', {class: 'counter', text: `${label} · ${position + 1}/${order.length}`}),
        el('span', {class: 'progressbar', role: 'progressbar', 'aria-label': 'Quiz progress', 'aria-valuemin': '0', 'aria-valuemax': String(order.length), 'aria-valuenow': String(position)}, el('span', {style: `width:${Math.round(position / order.length * 100)}%`})),
        comboBadge),
      questionCard(question, {onAnswer: choice => {
        recordAnswer(question, choice);
        if (isCorrect(question, choice)) {
          correct++;
          combo++;
          best = Math.max(best, combo);
          if (combo === 5 || combo === 10) { toast('🔥', `${combo} in a row!`); confetti(80); }
        } else {
          combo = 0;
        }
        comboBadge.textContent = `Combo ×${combo} 🔥`;
        comboBadge.className = `combo${combo >= 3 ? ' hot' : ''}`;
        save(position + 1);
        next.disabled = false;
        next.focus();
      }}),
      el('div', {class: 'nav-row'}, el('span'), next));
  };
  show();
  if (saved) return;
  if (alreadyHere) showQuizStart();
  else state.quizStarting = true; // done when the page has changed
}

function setupQuiz() {
  const select = $('quiz-chapter');
  fill(select, el('option', {value: 'all', text: `All chapters (${questions.length} questions)`}),
    ...allChapters.map(chapter => el('option', {value: chapter.chapter, text: `${chapter.chapter}. ${CHAPTER_TITLES[chapter.chapter]} (${chapter.questions.length})`})));
  $('quiz-start').addEventListener('click', () => {
    let pool = select.value === 'all' ? questions : questions.filter(question => chapterOf(question) === select.value);
    if ($('quiz-missed').checked) pool = pool.filter(question => progress.answers[question.id]?.correct === false);
    startQuiz(pool, select.value === 'all' ? 'All chapters' : `Chapter ${select.value}`, {size: Number($('quiz-size').value)});
  });
}

// ---------- Practice exam ----------
let examTimer = null;

// The running exam is kept in this browser so a reload does not lose it. The seed rebuilds the same questions
// and option order; `check` detects a question bank that changed in between.
const examCheck = exam => JSON.stringify(exam.map(question => [question.id, question.options, question.answer]));
function clearSavedExam() {
  try { localStorage.removeItem(EXAM_KEY); } catch { /* storage unavailable */ }
}
function loadSavedExam() {
  try {
    const saved = JSON.parse(localStorage.getItem(EXAM_KEY) ?? 'null');
    if (!saved) return null;
    const exam = buildExam(questions, {seed: saved.seed});
    const valid = saved.check === examCheck(exam) && Number.isFinite(saved.started) && Array.isArray(saved.answers)
      && saved.answers.length === exam.length && Number.isInteger(saved.position) && saved.position >= 0 && saved.position < exam.length;
    if (valid) return saved;
  } catch { /* unreadable: start fresh */ }
  clearSavedExam();
  return null;
}

function startExam(saved = null) {
  const minutes = saved?.minutes === 75 || (!saved && $('exam-extra').checked) ? 75 : 60;
  const started = saved?.started ?? Date.now();
  const seed = saved?.seed ?? started;
  const exam = buildExam(questions, {seed});
  const answers = Array.from(exam, (question, index) => {
    const value = saved?.answers[index];
    const valid = [].concat(value).every(item => Number.isInteger(item) && question.options[item] !== undefined);
    return valid && Array.isArray(value) === isMulti(question) ? value : undefined;
  });
  const area = $('exam-area');
  let position = saved?.position ?? 0;
  const check = examCheck(exam);
  const save = () => {
    try { localStorage.setItem(EXAM_KEY, JSON.stringify({seed, started, minutes, position, check, answers: answers.map(value => value ?? null)})); } catch { /* private mode: keep in memory */ }
  };
  $('exam-intro').hidden = true;
  const timer = el('span', {class: 'timer', role: 'timer', 'aria-label': 'Time left'});
  const tick = () => {
    const left = Math.max(0, minutes * 60_000 - (Date.now() - started));
    timer.textContent = `⏱ ${String(Math.floor(left / 60_000)).padStart(2, '0')}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    if (left > 0) return;
    toast('⏰', 'Time is up – your exam was submitted');
    finish();
  };
  clearInterval(examTimer);
  const isDone = index => isComplete(exam[index], answers[index]);
  const openQuestions = () => exam.map((_, index) => index).filter(index => !isDone(index));
  // Asks first when something is still unanswered.
  const submit = () => {
    const open = openQuestions();
    if (!open.length) { finish(); return; }
    const dialog = $('submit-dialog');
    $('submit-text').textContent = `${open.length} ${open.length === 1 ? 'question is' : 'questions are'} unanswered. Unanswered questions score no points, and there is no penalty for guessing.`;
    dialog.returnValue = '';
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'submit') finish();
      else go(open[0]);
    }, {once: true});
    dialog.showModal();
  };
  const quit = () => {
    const dialog = $('quit-dialog');
    dialog.returnValue = '';
    dialog.addEventListener('close', () => {
      if (dialog.returnValue !== 'quit' || finished) return;
      finished = true;
      clearInterval(examTimer);
      clearSavedExam();
      fill(area);
      $('exam-intro').hidden = false;
      window.scrollTo(0, 0);
      focusHeading($('exam-heading'));
    }, {once: true});
    dialog.showModal();
  };
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(examTimer);
    if ($('quit-dialog').open) $('quit-dialog').close('stay');
    if ($('submit-dialog').open) $('submit-dialog').close('submit');
    const result = score(exam, answers);
    clearSavedExam();
    let earned = 0;
    exam.forEach((question, index) => { if (isComplete(question, answers[index])) earned += recordAnswer(question, answers[index], {quiet: true}); });
    progress.exams.push({percent: result.percent, correct: result.points, total: result.maxPoints, passed: result.passed, at: Date.now()});
    saveProgress();
    earned += gain(`exam:${Date.now()}`, XP.examTaken, 'Practice exam finished', {quiet: true});
    if (result.passed) {
      earned += gain(`exam-pass:${Date.now()}`, XP.examPassed, 'Practice exam passed', {quiet: true});
      confetti(220);
    }
    toast('🎯', result.passed ? 'Practice exam passed' : 'Practice exam finished', earned);
    $('exam-intro').hidden = false;
    const missed = exam.filter((question, index) => !isCorrect(question, answers[index]));
    fill(area, 
      el('div', {class: 'card finish'},
        el('img', {src: 'img/ora.svg', alt: ''}),
        el('p', {class: `result ${result.passed ? 'pass' : 'fail'}`, text: `${result.points} / ${result.maxPoints} points (${result.percent}%) – ${result.passed ? 'pass 🎓' : 'not yet'}`}),
        el('p', {class: 'notice', text: `${result.correct} of ${result.total} questions right. You need ${PASS_POINTS} of ${MAX_POINTS} points to pass, as in the real exam.`}),
        el('ul', {class: 'bars'}, ...Object.entries(result.byChapter).sort().map(([chapter, value]) => el('li', {class: 'bar', 'data-ch': chapter},
          el('span', {text: `${CHAPTER_EMOJI[chapter]} Ch. ${chapter}`}),
          el('span', {class: 'track'}, el('span', {class: 'fill', style: `width:${Math.round(value.correct / value.total * 100)}%`})),
          el('span', {text: `${value.correct}/${value.total}`}))))),
      missed.length ? el('div', {class: 'card'},
        el('h2', {text: '🎯 Study these next'}),
        el('p', {class: 'notice', text: 'The objectives you missed. Read each lesson, then practise the questions again.'}),
        el('ul', {}, ...missed.map(question => el('li', {}, el('a', {href: `#learn/${question.lo}`}, `${question.lo}: ${lessons.find(lesson => lesson.lo === question.lo).title}`)))),
        el('button', {type: 'button', class: 'button', onclick: () => startQuiz(questions.filter(question => missed.some(item => item.lo === question.lo)), 'Missed topics')}, '⚡ Practise these topics')) : null,
      el('h2', {text: 'Review your answers'}),
      ...exam.map((question, index) => el('details', {class: 'card'},
        el('summary', {text: `${index + 1}. ${isCorrect(question, answers[index]) ? '✅' : '❌'} ${question.stem}`}),
        question.list ? el('ul', {class: 'given'}, ...question.list.map(item => el('li', {text: item}))) : null,
        question.match ? el('p', {text: question.match.map((side, column) => side.map((item, row) => `${column ? 'ABC'[row] : row + 1}. ${item}`).join('; ')).join(' — ')}) : null,
        el('p', {}, 'Your answer: ', answerText(question, answers[index] ?? []) || '(none)'),
        el('p', {}, el('strong', {text: 'Correct: '}), answerText(question)),
        el('p', {text: question.why}),
        citationBlock(question.cite))));
    if ($('view-exam').hidden) return;
    window.scrollTo(0, 0);
    focusHeading($('exam-heading'));
  };
  const go = index => { position = index; show(); focusQuestion(area); };
  const show = () => {
    save();
    const question = exam[position];
    const counter = el('span', {class: 'counter'});
    const count = () => { counter.textContent = `Question ${position + 1} of ${exam.length} · ${exam.length - openQuestions().length} answered`; };
    count();
    const grid = el('div', {class: 'exam-grid', role: 'navigation', 'aria-label': 'Questions'},
      ...exam.map((_, index) => el('button', {type: 'button', class: isDone(index) ? 'answered' : undefined, 'aria-current': index === position ? 'true' : undefined, 'aria-label': `Question ${index + 1}${isDone(index) ? ', answered' : ''}`, onclick: () => go(index)}, String(index + 1))));
    fill(area, 
      el('div', {class: 'exam-top'}, counter, el('span', {class: 'exam-side'}, el('button', {type: 'button', class: 'linkish', onclick: quit}, 'Quit exam'), timer)),
      grid,
      questionCard(question, {showFeedback: false, chosen: answers[position], onAnswer: choice => {
        answers[position] = choice;
        grid.children[position].classList.toggle('answered', isDone(position));
        grid.children[position].setAttribute('aria-label', `Question ${position + 1}${isDone(position) ? ', answered' : ''}`);
        count();
        save();
      }}),
      el('div', {class: 'nav-row'},
        el('button', {type: 'button', class: 'button ghost', disabled: position === 0, onclick: () => go(position - 1)}, '← Previous'),
        position < exam.length - 1
          ? el('button', {type: 'button', class: 'button', onclick: () => go(position + 1)}, 'Next →')
          : el('button', {type: 'button', class: 'button sun', onclick: submit}, 'Submit exam')));
  };
  show();
  examTimer = setInterval(tick, 1000);
  tick();
}

// ---------- Keywords ----------
function renderGlossary() {
  const area = $('glossary-area');
  const query = $('glossary-filter').value.trim().toLowerCase();
  const found = glossary.filter(item => [item.term, item.short ?? '', item.definition].some(text => text.toLowerCase().includes(query)));
  $('glossary-count').textContent = found.length ? `${found.length} of ${glossary.length} keywords` : 'No keyword matches. Try a shorter word.';
  fill(area, ...allChapters.map(({chapter}) => {
    const items = found.filter(item => item.chapter === chapter).sort((a, b) => a.term.localeCompare(b.term));
    return items.length ? el('section', {class: 'card', 'data-ch': chapter},
      el('h2', {text: `${CHAPTER_EMOJI[chapter]} Chapter ${chapter}: ${CHAPTER_TITLES[chapter]}`}),
      el('ul', {class: 'glossary'}, ...items.map(item => el('li', {},
        el('a', {href: `#learn/${item.lo}`}, `${item.term}${item.short ? ` (${item.short})` : ''}`),
        el('span', {text: item.definition}))))) : null;
  }));
  if (!state.syllabus || query) return;
  // With the PDF loaded, the official keyword list follows.
  const byChapter = {};
  for (const keyword of state.syllabus.keywords) (byChapter[keyword.chapter] ??= []).push(keyword);
  area.append(
    ...Object.entries(byChapter).map(([chapter, items]) => el('section', {class: 'card', 'data-ch': chapter},
      el('h2', {text: `${CHAPTER_EMOJI[chapter]} Chapter ${chapter}: ${CHAPTER_TITLES[chapter]}`}),
      el('ul', {class: 'keywords'}, ...items.map(item => el('li', {},
        el('a', {href: '#ask', onclick: () => { $('ask-input').value = `What is ${item.term}?`; setTimeout(() => renderAnswer($('ask-input').value), 0); }}, item.term),
        item.kind === 'ai' ? ' (AI-specific)' : ''))))),
    el('section', {class: 'card'},
      el('h2', {text: '🔤 Abbreviations'}),
      el('dl', {class: 'terms'}, ...Object.entries(state.syllabus.abbreviations).sort().flatMap(([short, long]) => [el('dt', {text: short.toUpperCase()}), el('dd', {text: long})]))));
}

// ---------- Trophies ----------
function renderProgress() {
  const rank = rankFor(progress.xp);
  const stats = chapterStats(progress, allChapters);
  const list = badges(progress, allChapters);
  fill($('progress-area'), 
    el('section', {class: 'card'},
      el('h2', {text: `${rank.emoji} Level ${rank.level} · ${rank.name}`}),
      el('p', {class: 'notice', text: `${progress.xp} XP · ${rank.next ? `${rank.toNext} XP to ${rank.next.name}` : 'top rank'}`}),
      el('ol', {class: 'shelf', 'aria-label': 'Ranks'}, ...RANKS.map(item => el('li', {class: progress.xp >= item.xp ? '' : 'off', title: `${item.name} (${item.xp} XP)`, 'aria-label': `${item.name}, ${item.xp} XP${progress.xp >= item.xp ? ', reached' : ''}`, style: 'list-style:none', text: item.emoji})))),
    el('section', {class: 'card'},
      el('h2', {text: `🏅 Badges (${list.filter(badge => badge.earned).length}/${list.length})`}),
      el('div', {class: 'medals'}, ...list.map(badge => el('div', {class: `medal ${badge.earned ? 'earned' : 'locked'}`},
        el('span', {class: 'icon', 'aria-hidden': 'true', text: badge.emoji}),
        el('strong', {text: badge.name}),
        el('small', {text: badge.earned ? 'Unlocked!' : badge.hint}))))),
    el('section', {class: 'card'},
      el('h2', {text: '📚 Lessons learned by chapter'}),
      el('ul', {class: 'bars'}, ...stats.map(row => el('li', {class: 'bar', 'data-ch': row.chapter},
        el('span', {text: `${CHAPTER_EMOJI[row.chapter]} Ch. ${row.chapter}`}),
        el('span', {class: 'track'}, el('span', {class: 'fill', style: `width:${Math.round(row.learned / row.lessons * 100)}%`})),
        el('span', {text: `${row.learned}/${row.lessons}`})))),
      el('h2', {text: '⚡ Quiz accuracy'}),
      el('ul', {}, ...stats.map(row => el('li', {text: `Chapter ${row.chapter}: ${row.answered ? `${row.correctNow}/${row.answered} correct` : 'not started'}`}))),
      el('h2', {text: '🎯 Practice exams'}),
      progress.exams.length
        ? el('ul', {}, ...progress.exams.slice(-10).reverse().map(exam => el('li', {text: `${new Date(exam.at).toLocaleDateString()}: ${exam.correct}/${exam.total} (${exam.percent}%)${exam.passed ? ' 🎓' : ''}`})))
        : el('p', {class: 'notice', text: 'No practice exams yet.'})));
}

// ---------- Loading the syllabus ----------
async function loadSyllabus(file, {remembered = false} = {}) {
  const bar = document.querySelector('.syllabus-bar');
  const status = $('syllabus-status');
  bar.dataset.state = 'loading';
  status.textContent = '📖 Reading your syllabus PDF in this browser…';
  try {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
    const document = await pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
    const syllabus = parseSyllabus(await extractPages(document));
    if (syllabus.edition.length) {
      throw new Error(`This doesn't look like the CT-AI syllabus ${EXPECTED.version} (${syllabus.edition.join('; ')}). Please load the official v2.0 PDF from istqb.org.`);
    }
    state.syllabus = syllabus;
    state.index = createIndex(syllabus.chunks, {abbreviations: syllabus.abbreviations});
    const verified = [...lessons, ...questions].filter(item => quoteIsOnPage(syllabus, item.cite).ok).length;
    bar.dataset.state = 'loaded';
    status.textContent = `✅ Syllabus ${EXPECTED.version} loaded: ${syllabus.sections.length} sections, ${syllabus.objectives.filter(item => item.kind === 'AI').length} examinable learning objectives. ${verified} of ${lessons.length + questions.length} citations verified against your copy.`;
    $('syllabus-forget').hidden = false;
    $('syllabus-load').hidden = true;
    $('syllabus-file').hidden = true; // without its label it must not be reachable
    $('syllabus-get').hidden = true;
    if (!remembered) rememberPdf(file); // so it does not have to be chosen again next time
    progress.syllabusLoaded = true;
    gain('syllabus', XP.syllabusLoaded, 'Official syllabus loaded');
    route();
  } catch (error) {
    if (remembered) forgetPdf();
    bar.dataset.state = 'error';
    status.textContent = `⚠️ ${error.message || 'Could not read that PDF.'}`;
  }
}

// ---------- backup & install ----------
function setupBackup() {
  const status = $('backup-status');
  $('backup-save').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([createBackup(progress)], {type: 'application/json'}));
    el('a', {href: url, download: `ct-ai-quest-backup-${dayKey()}.json`}).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = '✅ Backup downloaded.';
  });
  $('backup-load').addEventListener('click', () => $('backup-file').click());
  $('backup-file').addEventListener('change', async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('This is not a CT-AI Quest backup file.');
      progress = mergeProgress(progress, parseBackup(await file.text()));
      saveProgress();
      renderPlayer();
      renderProgress();
      status.textContent = `✅ Backup restored. You have ${progress.xp} XP.`;
    } catch (error) {
      status.textContent = `⚠️ ${error.message}`;
    }
  });
}

function setupInstall() {
  let prompt = null;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    $('install-app').hidden = false;
  });
  $('install-app').addEventListener('click', () => {
    prompt?.prompt();
    $('install-app').hidden = true;
  });
  navigator.serviceWorker?.register('sw.js').catch(() => { /* offline mode is optional */ });
}

// ---------- start ----------
function start() {
  $('syllabus-file').addEventListener('change', event => {
    const [file] = event.target.files;
    if (file) loadSyllabus(file);
  });
  $('syllabus-forget').addEventListener('click', async () => {
    await forgetPdf();
    location.reload(); // back to the built-in content
  });
  $('glossary-filter').addEventListener('input', renderGlossary);
  setupBackup();
  setupInstall();
  $('ask-form').addEventListener('submit', event => {
    event.preventDefault();
    renderAnswer($('ask-input').value);
  });
  $('exam-start').addEventListener('click', () => {
    startExam();
    focusQuestion($('exam-area'));
  });
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault(); // a "#main" hash would be read as a page name
    $('main').focus();
  });
  const resetDialog = $('reset-dialog');
  $('progress-reset').addEventListener('click', () => {
    resetDialog.returnValue = '';
    resetDialog.showModal();
  });
  resetDialog.addEventListener('close', () => {
    if (resetDialog.returnValue !== 'reset') return;
    progress = emptyProgress();
    saveProgress();
    renderPlayer();
    renderProgress();
    toast('🧹', 'Progress reset');
  });
  setupQuiz();
  window.addEventListener('hashchange', route);
  followOtherTabs();
  renderPlayer();
  resumeQuiz();
  const savedExam = loadSavedExam();
  if (savedExam) startExam(savedExam);
  route();
  recallPdf().then(file => { if (file && !state.syllabus) loadSyllabus(file, {remembered: true}); });
}

start();
