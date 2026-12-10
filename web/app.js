// CT-AI Study Desk – browser app. No framework, no build step beyond copying files.
import {lessons, questions, allChapters} from './content/index.js';
import {parseSyllabus, quoteIsOnPage, pageText, normalizeForMatch, EXPECTED} from './src/syllabus.js';
import {extractPages} from './src/pdf-text.js';
import {createIndex} from './src/retrieval.js';
import {answerQuestion, citationLabel, toSource, validateExplanation} from './src/answer.js';
import {confusionMetrics, randomMatrix, LOGIC_GATES, trainPerceptron, predict} from './src/trainers.js';
import {buildExam, score, chapterOf, PASS_MARK, shuffle} from './src/exam.js';
import {seededRandom} from './src/trainers.js';

const CHAPTER_TITLES = {
  1: 'Introduction to AI',
  2: 'Quality characteristics for AI-based systems',
  3: 'Machine learning',
  4: 'Testing AI-based systems',
  5: 'Input data testing for ML systems',
  6: 'Model testing for ML systems',
  7: 'ML development testing',
};
const STORE_KEY = 'ctai-study-desk-v1';
const state = {syllabus: null, index: null, explainAvailable: false, currentLesson: lessons[0].lo};

// ---------- tiny DOM helpers ----------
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

// ---------- progress (this browser only) ----------
function loadProgress() {
  try {
    const value = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    if (value && typeof value === 'object') return {learned: {}, answers: {}, exams: [], ...value};
  } catch { /* storage unavailable or corrupt */ }
  return {learned: {}, answers: {}, exams: []};
}
let progress = loadProgress();
function saveProgress() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); } catch { /* private mode: keep in memory */ }
}
function recordAnswer(question, choice) {
  progress.answers[question.id] = {correct: choice === question.answer, at: Date.now()};
  saveProgress();
}

// ---------- routing ----------
const VIEWS = ['learn', 'ask', 'quiz', 'exam', 'glossary', 'progress'];
function route() {
  const [view, arg] = location.hash.replace('#', '').split('/');
  const current = VIEWS.includes(view) ? view : 'learn';
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== current;
  for (const link of document.querySelectorAll('.tabs a')) {
    if (link.dataset.view === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (current === 'learn') {
    if (arg && lessons.some(lesson => lesson.lo === arg)) state.currentLesson = arg;
    renderLearn();
  }
  if (current === 'glossary') renderGlossary();
  if (current === 'progress') renderProgress();
  if (current === 'ask') $('ask-input').focus();
}

// ---------- citations ----------
function citationBlock(cite) {
  const section = state.syllabus?.sections.find(item => item.id === cite.section);
  const label = `§${cite.section}${section ? ` ${section.title}` : ''}, p. ${cite.page}`;
  const block = el('div', {class: 'cite'},
    el('strong', {text: 'Syllabus: '}), label, el('br'),
    el('q', {text: cite.quote}));
  if (state.syllabus) {
    const check = quoteIsOnPage(state.syllabus, cite);
    block.append(' ', el('span', {class: `badge ${check.ok ? 'ok' : 'fail'}`, text: check.ok ? 'Verified in your PDF' : 'Not found in your PDF'}),
      ' ', el('button', {type: 'button', class: 'linkish', onclick: () => showPage(cite.page, cite.quote, label)}, 'Show the page'));
  } else {
    block.append(' ', el('span', {class: 'notice', text: '(load the syllabus PDF to see the original page)'}));
  }
  return block;
}

function highlight(text, phrase) {
  const container = el('pre', {tabindex: '0', 'aria-label': 'Syllabus page text'});
  if (!phrase) {
    container.textContent = text;
    return container;
  }
  // Map normalised positions back onto the original text to mark the quote.
  const needle = normalizeForMatch(phrase);
  const map = [];
  let flat = '';
  for (let index = 0; index < text.length; index++) {
    const piece = normalizeForMatch(text[index]);
    for (const char of piece) {
      flat += char;
      map.push(index);
    }
  }
  const at = flat.indexOf(needle);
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
  const text = `${pageText(state.syllabus.pages, page)}\n${quote && !normalizeForMatch(pageText(state.syllabus.pages, page)).includes(normalizeForMatch(quote)) ? pageText(state.syllabus.pages, page + 1) : ''}`.trim();
  $('source-title').textContent = label;
  $('source-body').replaceChildren(el('p', {class: 'notice', text: `Text of page ${page} from your copy of the official syllabus.`}), highlight(text, quote));
  $('source-dialog').showModal();
}

// ---------- Learn ----------
function objectiveText(lo) {
  return state.syllabus?.objectives.find(item => item.id === lo)?.text;
}
function kLevel(lo) {
  return state.syllabus?.objectives.find(item => item.id === lo)?.level ?? (questions.some(q => q.lo === lo && q.k3) ? 'K3' : 'K2');
}

function renderOutline() {
  const outline = $('outline');
  outline.replaceChildren();
  for (const chapter of allChapters) {
    outline.append(el('h2', {text: `${chapter.chapter}. ${CHAPTER_TITLES[chapter.chapter]}`}));
    for (const lesson of chapter.lessons) {
      outline.append(el('button', {
        type: 'button', class: progress.learned[lesson.lo] ? 'done' : undefined,
        'aria-current': lesson.lo === state.currentLesson ? 'true' : undefined,
        onclick: () => { location.hash = `learn/${lesson.lo}`; },
      }, el('span', {text: lesson.lo.replace('AI-', '')}), el('span', {text: lesson.title})));
    }
  }
}

function confusionTrainer() {
  const inputs = {};
  const output = el('ul', {class: 'metrics'});
  const task = el('p');
  const update = () => {
    try {
      const metrics = confusionMetrics(Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, Number(input.value)])));
      const show = value => (value === null ? 'n/a' : `${value}`);
      output.replaceChildren(
        el('li', {}, 'Accuracy', el('strong', {text: `${show(metrics.accuracy)}%`})),
        el('li', {}, 'Precision', el('strong', {text: `${show(metrics.precision)}%`})),
        el('li', {}, 'Recall', el('strong', {text: `${show(metrics.recall)}%`})),
        el('li', {}, 'F1-score', el('strong', {text: show(metrics.f1)})));
    } catch (error) {
      output.replaceChildren(el('li', {text: error.message}));
    }
  };
  const field = (key, label, value) => {
    inputs[key] = el('input', {type: 'number', min: '0', step: '1', value: String(value), id: `cm-${key}`, oninput: update});
    return el('label', {for: `cm-${key}`}, label, inputs[key]);
  };
  const grid = el('div', {class: 'matrix'},
    el('span'), el('strong', {text: 'Actual positive'}), el('strong', {text: 'Actual negative'}),
    el('strong', {text: 'Predicted positive'}), field('tp', 'TP', 40), field('fp', 'FP', 10),
    el('strong', {text: 'Predicted negative'}), field('fn', 'FN', 20), field('tn', 'TN', 30));
  const practise = () => {
    const matrix = randomMatrix();
    for (const [key, value] of Object.entries(matrix)) inputs[key].value = String(value);
    task.textContent = `Try it yourself first: calculate precision and recall for TP ${matrix.tp}, FP ${matrix.fp}, FN ${matrix.fn}, TN ${matrix.tn}, then check the results below.`;
    output.hidden = true;
    reveal.hidden = false;
  };
  const reveal = el('button', {type: 'button', class: 'button ghost', hidden: true, onclick: () => { output.hidden = false; reveal.hidden = true; update(); }}, 'Show the answer');
  update();
  return el('section', {class: 'trainer', 'aria-labelledby': 'cm-title'},
    el('h3', {id: 'cm-title', text: 'Trainer: confusion-matrix calculator'}),
    el('p', {text: 'Change the counts and watch the metrics. Then practise with random matrices.'}),
    grid, output, task,
    el('div', {class: 'lesson-actions'}, el('button', {type: 'button', class: 'button', onclick: practise}, 'New practice matrix'), reveal));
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
    log.replaceChildren(
      el('p', {text: result.converged
        ? `Learned ${select.value} in ${result.epochs} epoch(s): weights ${result.weights.join(', ')}, bias ${result.bias}.`
        : `Did not converge after ${result.epochs} epochs – ${select.value} is not linearly separable, so a single-layer perceptron cannot learn it.`}),
      table);
  };
  return el('section', {class: 'trainer', 'aria-labelledby': 'pc-title'},
    el('h3', {id: 'pc-title', text: 'Trainer: a perceptron learning a logic gate'}),
    el('p', {text: 'A single neuron: weighted sum + bias, then a step function. Each epoch, wrong answers nudge the weights. Try XOR to see why deeper networks are needed.'}),
    el('div', {class: 'filters'}, el('label', {for: 'gate', text: 'Gate'}), select, el('button', {type: 'button', class: 'button', onclick: run}, 'Train')),
    log);
}

function renderLearn() {
  renderOutline();
  const lesson = lessons.find(item => item.lo === state.currentLesson) ?? lessons[0];
  const level = kLevel(lesson.lo);
  const statement = objectiveText(lesson.lo);
  const index = lessons.indexOf(lesson);
  const article = $('lesson');
  article.replaceChildren(
    el('div', {class: 'meta'},
      el('span', {class: 'pill', text: lesson.lo}),
      el('span', {class: `pill${level === 'K3' ? ' k3' : ''}`, text: level === 'K3' ? 'K3 – apply / calculate' : `${level} – understand`}),
      el('span', {class: 'pill', text: `Chapter ${lesson.lo.split('-')[1].split('.')[0]}`})),
    el('h2', {text: lesson.title}),
    statement ? el('p', {class: 'notice'}, el('strong', {text: 'Learning objective: '}), statement) : null,
    el('p', {text: lesson.plain}),
    el('ul', {}, ...lesson.points.map(point => el('li', {text: point}))),
    el('div', {class: 'box'}, el('strong', {text: 'Example'}), lesson.example),
    el('div', {class: 'box'}, el('strong', {text: 'Remember'}), lesson.remember),
    citationBlock(lesson.cite),
    lesson.lo === 'AI-3.3.1' ? confusionTrainer() : null,
    lesson.lo === 'AI-3.4.1' ? perceptronTrainer() : null,
    el('div', {class: 'lesson-actions'},
      el('button', {type: 'button', class: progress.learned[lesson.lo] ? 'button ghost' : 'button', onclick: () => {
        progress.learned[lesson.lo] = !progress.learned[lesson.lo];
        saveProgress();
        renderLearn();
      }}, progress.learned[lesson.lo] ? 'Marked as learned ✓' : 'Mark as learned'),
      el('button', {type: 'button', class: 'button ghost', onclick: () => startQuiz(questions.filter(question => question.lo === lesson.lo), lesson.lo)}, `Practise ${lesson.lo}`),
      index > 0 ? el('a', {class: 'button ghost', href: `#learn/${lessons[index - 1].lo}`}, '← Previous') : null,
      index < lessons.length - 1 ? el('a', {class: 'button ghost', href: `#learn/${lessons[index + 1].lo}`}, 'Next →') : null));
}

// ---------- Ask ----------
async function checkExplainService() {
  try {
    const response = await fetch('api/explain', {headers: {Accept: 'application/json'}});
    state.explainAvailable = response.ok && (await response.json()).available === true;
  } catch {
    state.explainAvailable = false;
  }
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

async function explain(question, passages, target, button) {
  button.disabled = true;
  button.textContent = 'Explaining…';
  try {
    const response = await fetch('api/explain', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({question, passages: passages.map(toSource)}),
    });
    const data = await response.json();
    // Check again in the browser, against the same passages taken from the user's own PDF.
    const checked = data.status === 'explained' ? validateExplanation({answer: data.answer, citations: data.citations.map(({source, quote}) => ({source, quote}))}, passages) : null;
    if (!checked?.ok) {
      const reason = data.status === 'rate-limited' ? 'Too many requests – please wait a minute.' : data.status === 'rejected' ? 'The AI explanation did not cite the syllabus exactly, so it was not shown. The cited passages above are the answer.' : 'AI explanations are not available right now. The cited passages above are the answer.';
      target.replaceChildren(el('p', {class: 'notice', text: reason}));
      return;
    }
    target.replaceChildren(el('div', {class: 'card explain'},
      el('h2', {text: 'In plain words'}), el('p', {text: checked.answer}),
      el('p', {class: 'notice', text: 'Every quote below was checked against the syllabus passages:'}),
      el('ul', {}, ...checked.citations.map(citation => el('li', {}, el('q', {text: citation.quote}), ` — ${citation.citation}`)))));
  } catch {
    target.replaceChildren(el('p', {class: 'notice', text: 'AI explanations are not available right now. The cited passages above are the answer.'}));
  } finally {
    button.remove();
  }
}

function renderAnswer(question) {
  const target = $('ask-result');
  if (!state.index) {
    target.replaceChildren(el('div', {class: 'card'}, el('p', {text: 'Load your official syllabus PDF first (button at the top). It is read in your browser and never uploaded.'})));
    return;
  }
  const result = answerQuestion(state.index, question);
  if (result.status === 'abstained') {
    target.replaceChildren(el('div', {class: 'card'},
      el('h2', {text: 'Not covered by the syllabus'}),
      el('p', {text: result.reason === 'empty' ? 'Type a question first.' : 'I could not find this in the CT-AI syllabus, so I won\'t guess. Try different words or an exact section number like 6.1.5.'}),
      result.nearest?.length ? el('p', {class: 'notice', text: `Closest sections: ${result.nearest.map(chunk => `§${chunk.section} ${chunk.title}`).join('; ')}`}) : null));
    return;
  }
  const explainSlot = el('div');
  const passages = result.passages.map(passage => el('article', {class: 'card passage'},
    el('h3', {text: passage.citation}),
    markSentences(passage.chunk.text, passage.highlights),
    el('button', {type: 'button', class: 'linkish', onclick: () => showPage(passage.chunk.pages[0], passage.highlights[0], passage.citation)}, 'Show the page')));
  target.replaceChildren(explainSlot, ...passages);
  if (state.explainAvailable) {
    const button = el('button', {type: 'button', class: 'button', onclick: () => explain(question, result.passages, explainSlot, button)}, 'Explain it simply (AI)');
    explainSlot.append(button);
  }
}

// ---------- Quiz ----------
function questionCard(question, {onAnswer, showFeedback = true, chosen} = {}) {
  const name = `opt-${question.id}`;
  const feedback = el('div', {class: 'feedback', 'aria-live': 'polite'});
  const optionNodes = question.options.map((option, index) => {
    const input = el('input', {type: 'radio', name, value: String(index), checked: chosen === index});
    const label = el('label', {class: 'option'}, input, el('span', {text: option}));
    input.addEventListener('change', () => {
      if (showFeedback) {
        optionNodes.forEach((node, nodeIndex) => {
          node.classList.toggle('correct', nodeIndex === question.answer);
          node.classList.toggle('wrong', nodeIndex === index && index !== question.answer);
          node.querySelector('input').disabled = true;
        });
        const right = index === question.answer;
        feedback.replaceChildren(
          el('p', {}, el('span', {class: `verdict ${right ? 'right' : 'wrongv'}`, text: right ? 'Correct. ' : `Not quite – the answer is “${question.options[question.answer]}”. `}), question.why),
          citationBlock(question.cite));
      }
      onAnswer?.(index);
    });
    return label;
  });
  return el('div', {class: 'card question'},
    el('fieldset', {}, el('legend', {text: question.stem}), ...optionNodes),
    question.k3 ? el('p', {class: 'notice'}, el('span', {class: 'pill k3', text: 'K3'}), ' application question') : null,
    feedback);
}

function startQuiz(pool, label) {
  location.hash = 'quiz';
  const area = $('quiz-area');
  if (!pool.length) {
    area.replaceChildren(el('p', {class: 'notice', text: 'No questions match. Answer some questions first, or pick another chapter.'}));
    return;
  }
  const order = shuffle(pool, seededRandom(Date.now()));
  let position = 0;
  let correct = 0;
  const show = () => {
    if (position >= order.length) {
      area.replaceChildren(el('div', {class: 'card'},
        el('p', {class: 'result', text: `${correct} of ${order.length} correct`}),
        el('button', {type: 'button', class: 'button', onclick: () => startQuiz(pool, label)}, 'Again')));
      return;
    }
    const question = order[position];
    const next = el('button', {type: 'button', class: 'button', disabled: true, onclick: () => { position++; show(); }}, position === order.length - 1 ? 'Finish' : 'Next question');
    area.replaceChildren(
      el('p', {class: 'counter', text: `${label} · question ${position + 1} of ${order.length}`}),
      questionCard(question, {onAnswer: choice => {
        recordAnswer(question, choice);
        if (choice === question.answer) correct++;
        next.disabled = false;
        next.focus();
      }}),
      el('div', {class: 'nav-row'}, next));
  };
  show();
}

function setupQuiz() {
  const select = $('quiz-chapter');
  select.replaceChildren(el('option', {value: 'all', text: `All chapters (${questions.length} questions)`}),
    ...allChapters.map(chapter => el('option', {value: chapter.chapter, text: `${chapter.chapter}. ${CHAPTER_TITLES[chapter.chapter]} (${chapter.questions.length})`})));
  $('quiz-start').addEventListener('click', () => {
    let pool = select.value === 'all' ? questions : questions.filter(question => chapterOf(question) === select.value);
    if ($('quiz-missed').checked) pool = pool.filter(question => progress.answers[question.id]?.correct === false);
    startQuiz(pool, select.value === 'all' ? 'All chapters' : `Chapter ${select.value}`);
  });
}

// ---------- Practice exam ----------
function startExam() {
  const exam = buildExam(questions);
  const answers = new Array(exam.length).fill(undefined);
  const area = $('exam-area');
  let position = 0;
  const finish = () => {
    const result = score(exam, answers);
    exam.forEach((question, index) => { if (answers[index] !== undefined) recordAnswer(question, answers[index]); });
    progress.exams.push({percent: result.percent, correct: result.correct, total: result.total, at: Date.now()});
    saveProgress();
    area.replaceChildren(
      el('div', {class: 'card'},
        el('p', {class: `result ${result.passed ? 'pass' : 'fail'}`, text: `${result.correct} / ${result.total} (${result.percent}%) – ${result.passed ? 'pass' : 'not yet'} at the ${Math.round(PASS_MARK * 100)}% practice threshold (29 of 44 points in the real exam)`}),
        el('ul', {class: 'bars'}, ...Object.entries(result.byChapter).sort().map(([chapter, value]) => el('li', {class: 'bar'},
          el('span', {text: `Ch. ${chapter}`}),
          el('span', {class: 'track'}, el('span', {class: 'fill', style: `width:${Math.round(value.correct / value.total * 100)}%`})),
          el('span', {text: `${value.correct}/${value.total}`}))))),
      el('h2', {text: 'Review'}),
      ...exam.map((question, index) => el('details', {class: 'card'},
        el('summary', {text: `${index + 1}. ${answers[index] === question.answer ? '✓' : '✗'} ${question.stem}`}),
        el('p', {}, 'Your answer: ', answers[index] === undefined ? '(none)' : question.options[answers[index]]),
        el('p', {}, el('strong', {text: 'Correct: '}), question.options[question.answer]),
        el('p', {text: question.why}),
        citationBlock(question.cite))));
  };
  const show = () => {
    const question = exam[position];
    const grid = el('div', {class: 'exam-grid', role: 'navigation', 'aria-label': 'Questions'},
      ...exam.map((_, index) => el('button', {type: 'button', class: answers[index] !== undefined ? 'answered' : undefined, 'aria-current': index === position ? 'true' : undefined, 'aria-label': `Question ${index + 1}${answers[index] !== undefined ? ', answered' : ''}`, onclick: () => { position = index; show(); }}, String(index + 1))));
    area.replaceChildren(
      el('p', {class: 'counter', text: `Question ${position + 1} of ${exam.length} · ${answers.filter(value => value !== undefined).length} answered`}),
      grid,
      questionCard(question, {showFeedback: false, chosen: answers[position], onAnswer: choice => { answers[position] = choice; }}),
      el('div', {class: 'nav-row'},
        el('button', {type: 'button', class: 'button ghost', disabled: position === 0, onclick: () => { position--; show(); }}, '← Previous'),
        position < exam.length - 1
          ? el('button', {type: 'button', class: 'button', onclick: () => { position++; show(); }}, 'Next →')
          : el('button', {type: 'button', class: 'button', onclick: finish}, 'Submit exam')));
  };
  show();
}

// ---------- Keywords ----------
function renderGlossary() {
  const area = $('glossary-area');
  if (!state.syllabus) {
    area.replaceChildren(el('p', {class: 'notice', text: 'Load your syllabus PDF to list the chapter keywords and abbreviations.'}));
    return;
  }
  const byChapter = {};
  for (const keyword of state.syllabus.keywords) (byChapter[keyword.chapter] ??= []).push(keyword);
  area.replaceChildren(
    ...Object.entries(byChapter).map(([chapter, items]) => el('section', {class: 'card', style: 'margin-bottom:1rem'},
      el('h2', {text: `Chapter ${chapter}: ${CHAPTER_TITLES[chapter]}`}),
      el('ul', {class: 'keywords'}, ...items.map(item => el('li', {},
        el('a', {href: '#ask', onclick: () => { $('ask-input').value = `What is ${item.term}?`; setTimeout(() => renderAnswer($('ask-input').value), 0); }}, item.term),
        item.kind === 'ai' ? ' (AI-specific)' : ''))))),
    el('section', {class: 'card'},
      el('h2', {text: 'Abbreviations'}),
      el('dl', {class: 'terms'}, ...Object.entries(state.syllabus.abbreviations).sort().flatMap(([short, long]) => [el('dt', {text: short.toUpperCase()}), el('dd', {text: long})]))));
}

// ---------- Progress ----------
function renderProgress() {
  const learned = lessons.filter(lesson => progress.learned[lesson.lo]).length;
  const rows = allChapters.map(chapter => {
    const done = chapter.lessons.filter(lesson => progress.learned[lesson.lo]).length;
    const answered = chapter.questions.filter(question => progress.answers[question.id]);
    const right = answered.filter(question => progress.answers[question.id].correct).length;
    return {chapter: chapter.chapter, done, total: chapter.lessons.length, answered: answered.length, right};
  });
  $('progress-area').replaceChildren(
    el('div', {class: 'card'},
      el('p', {class: 'result', text: `${learned} of ${lessons.length} learning objectives marked as learned`}),
      el('ul', {class: 'bars'}, ...rows.map(row => el('li', {class: 'bar'},
        el('span', {text: `Ch. ${row.chapter}`}),
        el('span', {class: 'track'}, el('span', {class: 'fill', style: `width:${Math.round(row.done / row.total * 100)}%`})),
        el('span', {text: `${row.done}/${row.total}`})))),
      el('h2', {text: 'Quiz accuracy'}),
      el('ul', {}, ...rows.map(row => el('li', {text: `Chapter ${row.chapter}: ${row.answered ? `${row.right}/${row.answered} correct` : 'not started'}`}))),
      el('h2', {text: 'Practice exams'}),
      progress.exams.length
        ? el('ul', {}, ...progress.exams.slice(-10).reverse().map(exam => el('li', {text: `${new Date(exam.at).toLocaleDateString()}: ${exam.correct}/${exam.total} (${exam.percent}%)`})))
        : el('p', {class: 'notice', text: 'No practice exams yet.'})));
}

// ---------- Loading the syllabus ----------
async function loadSyllabus(file) {
  const bar = document.querySelector('.syllabus-bar');
  const status = $('syllabus-status');
  bar.dataset.state = 'loading';
  status.textContent = 'Reading your syllabus PDF in this browser…';
  try {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
    const document = await pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
    const pages = await extractPages(document);
    const syllabus = parseSyllabus(pages);
    if (syllabus.edition.length) {
      throw new Error(`This doesn't look like the CT-AI syllabus ${EXPECTED.version} (${syllabus.edition.join('; ')}). Please load the official v2.0 PDF from istqb.org.`);
    }
    state.syllabus = syllabus;
    state.index = createIndex(syllabus.chunks, {abbreviations: syllabus.abbreviations});
    const verified = [...lessons, ...questions].filter(item => quoteIsOnPage(syllabus, item.cite).ok).length;
    bar.dataset.state = 'loaded';
    status.textContent = `Syllabus ${EXPECTED.version} loaded: ${syllabus.sections.length} sections, ${syllabus.objectives.filter(item => item.kind === 'AI').length} examinable learning objectives. ${verified} of ${lessons.length + questions.length} citations verified against your copy.`;
    route();
  } catch (error) {
    bar.dataset.state = 'error';
    status.textContent = error.message || 'Could not read that PDF.';
  }
}

// ---------- start ----------
function start() {
  $('syllabus-file').addEventListener('change', event => {
    const [file] = event.target.files;
    if (file) loadSyllabus(file);
  });
  $('ask-form').addEventListener('submit', event => {
    event.preventDefault();
    renderAnswer($('ask-input').value);
  });
  $('exam-start').addEventListener('click', startExam);
  $('progress-reset').addEventListener('click', () => {
    progress = {learned: {}, answers: {}, exams: []};
    saveProgress();
    renderProgress();
  });
  setupQuiz();
  window.addEventListener('hashchange', route);
  route();
  checkExplainService();
}

start();
