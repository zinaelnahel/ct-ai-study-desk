// End-to-end: the real site in a browser, with the official syllabus PDF loaded by the "user".
import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {syllabusPath} from '../../scripts/load-syllabus.js';
import {lessons, questions} from '../../content/index.js';

const pdf = syllabusPath();
const errors = [];

test.beforeEach(async ({page}) => {
  errors.length = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
});
test.afterEach(() => expect(errors, 'no console errors or CSP violations').toEqual([]));

async function axe(page) {
  const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(violation => `${violation.id}: ${violation.nodes.length}`)).toEqual([]);
}

async function loadSyllabus(page) {
  test.skip(!pdf, 'official syllabus PDF not available – run npm run fetch-syllabus');
  await page.setInputFiles('#syllabus-file', pdf);
  await expect(page.locator('#syllabus-status')).toContainText(`${lessons.length + questions.length} of ${lessons.length + questions.length} citations verified`, {timeout: 30_000});
}

test('base camp shows level, daily goal, quest map and badges, and is accessible', async ({page}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1, name: 'Level up for the AI Testing exam'})).toBeVisible();
  await expect(page.locator('.island')).toHaveCount(7);
  await expect(page.locator('#player')).toContainText('Level 1 · Bug Spotter');
  await axe(page);
  await page.getByRole('link', {name: /Start lesson 1/}).click();
  await expect(page.locator('#lesson h2')).toHaveText(lessons[0].title);
});

test('learning a lesson earns XP once and updates the quest map', async ({page}) => {
  await page.goto('/#learn/AI-1.1.1');
  await page.getByRole('button', {name: /Mark as learned/}).click();
  await expect(page.locator('.toast').first()).toContainText('+20 XP');
  await expect(page.locator('#player')).toContainText('20');
  await page.getByRole('button', {name: 'Learned ✓'}).click();
  await page.getByRole('button', {name: /Mark as learned/}).click();
  await expect(page.locator('#player .stat').first()).toContainText('20XP');
  await page.goto('/#home');
  await expect(page.locator('.island').first()).toContainText('1/8 lessons');
  await page.goto('/#progress');
  await expect(page.locator('.medal.earned')).toContainText('First step');
});

test('lessons work without the PDF and the page is accessible', async ({page}) => {
  await page.goto('/#learn');
  await expect(page.getByRole('heading', {level: 1, name: 'Learn'})).toBeVisible();
  await expect(page.locator('#outline button')).toHaveCount(43);
  await expect(page.locator('#lesson h2')).toHaveText(lessons[0].title);
  await expect(page.locator('#lesson .cite')).toContainText('§1.1.1');
  await axe(page);
});

test('the confusion-matrix trainer computes the syllabus metrics', async ({page}) => {
  await page.goto('/#learn/AI-3.3.1');
  const trainer = page.locator('.trainer');
  await expect(trainer).toContainText('80%');
  await page.fill('#cm-tp', '90');
  await page.fill('#cm-fp', '30');
  await page.fill('#cm-fn', '10');
  await page.fill('#cm-tn', '870');
  await expect(trainer.locator('.metrics')).toContainText('96%');
  await expect(trainer.locator('.metrics')).toContainText('75%');
  await page.getByRole('button', {name: /New practice matrix/}).click();
  await expect(trainer.locator('.metrics')).toBeHidden();
  const value = async id => Number(await page.inputValue(id));
  const [tp, fp, fn] = [await value('#cm-tp'), await value('#cm-fp'), await value('#cm-fn')];
  await page.fill('#guess-precision', (tp / (tp + fp) * 100).toFixed(1));
  await page.fill('#guess-recall', (tp / (tp + fn) * 100).toFixed(1));
  await page.getByRole('button', {name: 'Check'}).click();
  await expect(trainer).toContainText('Spot on!');
  await expect(page.locator('.toast').first()).toContainText('+15 XP');
});

test('the perceptron trainer learns AND but not XOR', async ({page}) => {
  await page.goto('/#learn/AI-3.4.1');
  await page.getByRole('button', {name: 'Train', exact: true}).click();
  await expect(page.locator('.trainer')).toContainText('Learned AND');
  await page.selectOption('#gate', 'XOR');
  await page.getByRole('button', {name: 'Train', exact: true}).click();
  await expect(page.locator('.trainer')).toContainText('not linearly separable');
});

test('a quiz gives feedback with a syllabus citation and records progress', async ({page}) => {
  await page.goto('/#quiz');
  await page.selectOption('#quiz-chapter', '3');
  await page.getByRole('button', {name: 'Start'}).click();
  await page.locator('.option').first().click();
  const check = page.getByRole('button', {name: 'Check answer'});
  if (await check.count()) {
    await page.locator('.option').nth(1).click();
    await check.click();
  }
  await expect(page.locator('.feedback .verdict')).toBeVisible();
  await expect(page.locator('.feedback .cite')).toContainText(/§3\./);
  await axe(page);
  await page.goto('/#progress');
  await expect(page.locator('#progress-area')).toContainText('Chapter 3: ');
  await expect(page.locator('#progress-area')).not.toContainText('Chapter 3: not started');
  await axe(page);
});

test('practice exam: 40 questions, results by chapter, review with citations', async ({page}) => {
  await page.goto('/#exam');
  await page.getByRole('button', {name: 'Start a practice exam'}).click();
  await expect(page.locator('.exam-grid button')).toHaveCount(40);
  await page.locator('.option').first().click();
  await page.locator('.exam-grid button').last().click();
  await page.getByRole('button', {name: 'Submit exam'}).click();
  await expect(page.locator('#submit-dialog')).toContainText('unanswered');
  await axe(page);
  await page.getByRole('button', {name: 'Go to the first one'}).click();
  await expect(page.locator('#exam-area .counter')).toContainText('Question');
  await page.locator('.exam-grid button').last().click();
  await page.getByRole('button', {name: 'Submit exam'}).click();
  await page.getByRole('button', {name: 'Submit anyway'}).click();
  await expect(page.locator('.result')).toContainText('/ 44 points');
  await expect(page.getByRole('heading', {name: '🎯 Study these next'})).toBeVisible();
  await axe(page);
  await expect(page.locator('details.card')).toHaveCount(40);
  await expect(page.locator('.timer')).toHaveCount(0);
});

test('the exam counter is live, one toast announces the XP, and the running exam survives a reload', async ({page}) => {
  await page.goto('/#exam');
  await page.getByRole('button', {name: 'Start a practice exam'}).click();
  for (let index = 0; index < 40; index++) {
    await page.locator('.option').nth(1).click();
    if (/TWO/.test(await page.locator('legend').textContent())) await page.locator('.option').nth(0).click();
    await expect(page.locator('#exam-area .counter')).toContainText(`· ${index + 1} answered`);
    if (index === 5) {
      const stem = await page.locator('legend').textContent();
      const options = await page.locator('.option').allTextContents();
      await page.reload();
      await expect(page.locator('#exam-area .counter')).toHaveText('Question 6 of 40 · 6 answered');
      await expect(page.locator('legend')).toHaveText(stem);
      expect(await page.locator('.option').allTextContents()).toEqual(options);
      await expect(page.locator('.option input').nth(1)).toBeChecked();
    }
    if (index < 39) {
      await page.getByRole('button', {name: 'Next →'}).click();
      await expect(page.locator('legend')).toBeFocused();
    }
  }
  await page.getByRole('button', {name: 'Submit exam'}).click();
  await expect(page.locator('.result')).toContainText('not yet');
  expect(await page.locator('.toast').count()).toBeLessThanOrEqual(4);
  await expect(page.locator('.toast .xp')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('button', {name: 'Start a practice exam'})).toBeVisible();
});

test('the exam is submitted when time runs out', async ({page}) => {
  await page.clock.install();
  await page.goto('/#exam');
  await page.getByLabel(/Give me 75 minutes/).check();
  await page.getByRole('button', {name: 'Start a practice exam'}).click();
  await expect(page.locator('.timer')).toContainText(/7[45]:/);
  await page.clock.fastForward(74 * 60_000);
  await expect(page.locator('.timer')).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.locator('.result')).toContainText('0 / 44 points');
});

test('the readiness checklist is shown and the official sample exam can be ticked off', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('#readiness')).toContainText('0 of 4 goals');
  await page.getByRole('button', {name: 'I passed it'}).click();
  await expect(page.locator('#readiness')).toContainText('1 of 4 goals');
  await page.reload();
  await expect(page.locator('#readiness')).toContainText('1 of 4 goals');
});

test('"choose TWO" and matching questions work in the quiz', async ({page}) => {
  await page.goto('/#learn/AI-4.1.1');
  await page.getByRole('button', {name: '⚡ Practise AI-4.1.1'}).click();
  for (let round = 0; round < 3; round++) {
    const check = page.getByRole('button', {name: 'Check answer'});
    if (await check.count()) {
      await expect(check).toBeDisabled();
      await page.getByText('Its behaviour changes while it is in use.').click();
      await page.getByText('Fixed expected results can become outdated.').click();
      await expect(page.locator('.option input:disabled')).toHaveCount(3);
      await check.click();
      await expect(page.locator('.verdict')).toContainText('Correct');
      await axe(page);
    } else {
      await page.locator('.option').first().click();
    }
    await page.getByRole('button', {name: /Next question|Finish/}).click();
  }
  await page.goto('/#learn/AI-3.1.1');
  await page.getByRole('button', {name: '⚡ Practise AI-3.1.1'}).click();
  for (let round = 0; round < 4; round++) {
    if (await page.locator('.match').count()) {
      await expect(page.locator('.match li')).toHaveCount(6);
      await axe(page);
    }
    await page.locator('.option').first().click();
    await page.getByRole('button', {name: /Next question|Finish/}).click();
  }
});

test('studying never asks for the PDF; it is offered only on the Trophies page', async ({page}) => {
  for (const view of ['home', 'learn', 'quiz', 'exam', 'ask', 'glossary']) {
    await page.goto(`/#${view}`);
    await expect(page.locator(`#view-${view}`)).toBeVisible();
    await expect(page.getByText(/add (the |your )?.*PDF/i).filter({visible: true})).toHaveCount(0);
  }
  await page.goto('/#progress');
  await expect(page.locator('#syllabus-load')).toBeVisible();
});

test('two open tabs do not overwrite each other', async ({page, context}) => {
  const other = await context.newPage();
  await page.goto('/#learn/AI-1.1.1');
  await other.goto('/#learn/AI-1.1.2');
  await page.getByRole('button', {name: /Mark as learned/}).click();
  await expect(other.locator('#player .stat').first()).toContainText('20XP');
  await other.getByRole('button', {name: /Mark as learned/}).click();
  await other.goto('/#home');
  await expect(other.locator('.island').first()).toContainText('2/8 lessons');
  await expect(page.locator('#player .stat').first()).toContainText('40XP');
});

test('the same question in quiz and exam keeps separate answers', async ({page}) => {
  await page.goto('/#exam');
  await page.getByRole('button', {name: 'Start a practice exam'}).click();
  await page.locator('#exam-area .option').first().click();
  await page.evaluate(() => { location.hash = 'quiz'; });
  await page.selectOption('#quiz-size', '0');
  await page.getByRole('button', {name: 'Start', exact: true}).click();
  const names = await page.locator('#exam-area input, #quiz-area input').evaluateAll(nodes => [...new Set(nodes.map(node => node.name))]);
  expect(names).toHaveLength(2);
});

test('an exam can be abandoned', async ({page}) => {
  await page.goto('/#exam');
  await page.getByRole('button', {name: 'Start a practice exam'}).click();
  await page.locator('#exam-area').getByRole('button', {name: 'Quit exam'}).click();
  await page.getByRole('button', {name: 'Keep going'}).click();
  await expect(page.locator('.timer')).toBeVisible();
  await page.locator('#exam-area').getByRole('button', {name: 'Quit exam'}).click();
  await page.locator('#quit-dialog').getByRole('button', {name: 'Quit exam'}).click();
  await expect(page.getByRole('button', {name: 'Start a practice exam'})).toBeVisible();
  await page.reload();
  await expect(page.locator('.timer')).toHaveCount(0);
  await expect(page.locator('#player .stat').first()).toHaveText('0XP');
});

test('a quiz has 10 questions by default and continues after a reload', async ({page}) => {
  await page.goto('/#learn/AI-1.1.5');
  await page.getByRole('button', {name: '⚡ Practise AI-1.1.5'}).click();
  await page.locator('#quiz-area .option').first().click();
  await page.reload();
  await expect(page.locator('#quiz-area .counter')).toHaveText('AI-1.1.5 · 2/5');
  await page.getByRole('button', {name: 'Start', exact: true}).click();
  await expect(page.locator('#quiz-area .counter')).toContainText('1/10');
});

test('the header keeps its height on short pages', async ({page}) => {
  for (const [width, height] of [[390, 844], [600, 900], [768, 1024], [900, 1400]]) {
    await page.setViewportSize({width, height});
    for (const view of ['quiz', 'exam', 'ask']) {
      await page.goto(`/#${view}`);
      expect((await page.locator('.side').boundingBox()).height, `${view} at ${width}`).toBeLessThan(170);
    }
  }
});

test('starting a quiz brings the first question into view', async ({page, isMobile}) => {
  await page.goto('/#quiz');
  await page.getByRole('button', {name: 'Start', exact: true}).click();
  await expect(page.locator('#quiz-area legend')).toBeFocused();
  await expect(page.locator('#quiz-area .option').first()).toBeInViewport({ratio: 1});
  if (isMobile) expect((await page.locator('#quiz-area .question').boundingBox()).y).toBeLessThan(200);
  await page.goto('/#learn/AI-1.1.5');
  await page.getByRole('button', {name: '⚡ Practise AI-1.1.5'}).click();
  await expect(page.locator('#quiz-area legend')).toBeFocused();
  await expect(page.locator('#quiz-area .option').first()).toBeInViewport({ratio: 1});
});

test('the exam page says what is needed before booking', async ({page}) => {
  await page.goto('/#exam');
  await expect(page.locator('#exam-intro')).toContainText('Foundation Level (CTFL)');
  await expect(page.locator('#exam-intro')).toContainText('v2.0');
  await axe(page);
});

test('damaged saved data does not break the app', async ({page}) => {
  await page.addInitScript(() => {
    if (sessionStorage.seen) return;
    sessionStorage.seen = '1';
    localStorage['ctai-quest-v2'] = '{"xp":"1e9","exams":[null,{}],"answers":{"q":null},"days":[],"learned":null}';
    localStorage['ctai-quest-quiz-v1'] = '{"ids":["nope"]}';
    localStorage['ctai-quest-exam-v1'] = '{"seed":1}';
  });
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await page.goto('/#progress');
  await expect(page.getByRole('heading', {name: /Badges/})).toBeVisible();
});

test('a solved practice matrix pays only once', async ({page}) => {
  await page.goto('/#learn/AI-3.3.1');
  await page.getByRole('button', {name: /New practice matrix/}).click();
  const value = async id => Number(await page.inputValue(id));
  const [tp, fp, fn] = [await value('#cm-tp'), await value('#cm-fp'), await value('#cm-fn')];
  await page.fill('#guess-precision', (tp / (tp + fp) * 100).toFixed(1));
  await page.fill('#guess-recall', (tp / (tp + fn) * 100).toFixed(1));
  for (let index = 0; index < 3; index++) await page.getByRole('button', {name: 'Check', exact: true}).click();
  await expect(page.locator('#player .stat').first()).toHaveText('15XP');
  await page.fill('#cm-tp', '1');
  await expect(page.getByRole('button', {name: 'Check', exact: true})).toBeHidden();
});

test('every lesson has enough colour contrast', async ({page}) => {
  for (const lo of ['AI-1.1.1', 'AI-2.1.1', 'AI-3.1.1', 'AI-4.1.1', 'AI-5.1.1', 'AI-6.1.1', 'AI-7.1.1']) {
    await page.goto(`/#learn/${lo}`);
    await axe(page);
  }
});

test('resetting progress asks first', async ({page}) => {
  await page.goto('/#learn/AI-1.1.1');
  await page.getByRole('button', {name: /Mark as learned/}).click();
  await expect(page.getByRole('button', {name: 'Learned ✓'})).toBeFocused();
  await page.goto('/#progress');
  const reset = page.getByRole('button', {name: 'Reset progress'});
  await reset.click();
  await expect(page.locator('#reset-dialog')).toBeVisible();
  await axe(page);
  await page.getByRole('button', {name: 'Keep my progress'}).click();
  await expect(page.locator('#player .stat').first()).toContainText('20XP');
  await reset.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#player .stat').first()).toContainText('20XP');
  await reset.click();
  await page.getByRole('button', {name: 'Reset everything'}).click();
  await expect(page.locator('#player .stat').first()).toHaveText('0XP');
});

test('moving between pages starts at the top, focuses the heading and updates the title', async ({page}) => {
  await page.goto('/#learn/AI-3.3.1');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.evaluate(() => { location.hash = 'progress'; });
  await expect(page.getByRole('heading', {level: 1, name: 'Trophies and progress'})).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveTitle(/^Trophies/);
  await page.evaluate(() => { location.hash = 'learn/AI-1.1.2'; });
  await expect(page.locator('#lesson h2')).toBeFocused();
  await expect(page.locator('#lesson h2')).toBeInViewport();
  await expect(page).toHaveTitle(/^Narrow, general and super AI/);
});

test('the skip link moves to the content of the current page', async ({page}) => {
  await page.goto('/#quiz');
  await page.locator('.skip').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await expect(page.locator('#view-quiz')).toBeVisible();
});

test('Ask answers from the built-in lessons, with citations, when no PDF is loaded', async ({page}) => {
  await page.goto('/#ask');
  await page.fill('#ask-input', 'What is the difference between data drift and concept drift?');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.locator('.passage h3').first()).toContainText('§6.1.7');
  await expect(page.locator('.passage mark').first()).toBeVisible();
  await axe(page);
  await page.getByRole('link', {name: 'Open the lesson →'}).first().click();
  await expect(page.locator('#lesson h2')).toHaveText('Drift testing');
  await page.goto('/#ask');
  await page.fill('#ask-input', 'What is the capital of France?');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.getByRole('heading', {name: 'Not covered by the syllabus'})).toBeVisible();
});

test('keywords are built in and searchable', async ({page}) => {
  await page.goto('/#glossary');
  await expect(page.locator('ul.glossary')).toHaveCount(7);
  await axe(page);
  await page.fill('#glossary-filter', 'RAG');
  await expect(page.locator('#glossary-area')).toContainText('retrieval-augmented generation');
  await page.fill('#glossary-filter', 'zzzz');
  await expect(page.locator('#glossary-count')).toContainText('No keyword matches');
});

test('progress can be backed up and restored in another browser', async ({page, browser}) => {
  await page.goto('/#learn/AI-1.1.1');
  await page.getByRole('button', {name: /Mark as learned/}).click();
  await page.goto('/#progress');
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download backup'}).click();
  const file = await (await download).path();
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto('/#progress');
  await other.setInputFiles('#backup-file', {name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}')});
  await expect(other.locator('#backup-status')).toContainText('not a CT-AI Quest backup');
  await other.setInputFiles('#backup-file', file);
  await expect(other.locator('#backup-status')).toContainText('20 XP');
  await other.reload();
  await expect(other.locator('#player .stat').first()).toContainText('20XP');
  await context.close();
});

test('the site works offline after the first visit', async ({page, context}) => {
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', {level: 1, name: 'Level up for the AI Testing exam'})).toBeVisible();
  await page.goto('/#learn/AI-6.1.7');
  await expect(page.locator('#lesson h2')).toHaveText('Drift testing');
  await context.setOffline(false);
});

test('the syllabus PDF is remembered, and can be removed', async ({page}) => {
  await page.goto('/#progress');
  await loadSyllabus(page);
  await page.reload();
  await expect(page.locator('.syllabus-bar')).toHaveAttribute('data-state', 'loaded', {timeout: 30_000});
  await page.getByRole('button', {name: 'Remove PDF'}).click();
  await expect(page.locator('#syllabus-load')).toBeVisible();
  await page.reload();
  await expect(page.locator('#syllabus-load')).toBeVisible();
});

test('layout: home cards line up, every section is reachable and nothing overflows', async ({page, isMobile}) => {
  await page.goto('/');
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  const tops = await page.locator('.home-grid .card').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
  expect(isMobile ? 1 : new Set(tops.slice(0, 2)).size).toBe(1);
  for (const link of await page.locator('.tabs a').all()) await expect(link).toBeInViewport({ratio: 1});
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (isMobile) expect((await page.locator('main').boundingBox()).y).toBeLessThan(270);
});

test('loading the official PDF verifies every citation and shows the original page', async ({page}) => {
  await page.goto('/#learn/AI-6.1.5');
  await loadSyllabus(page);
  await expect(page.locator('#lesson .badge.ok')).toHaveText('Verified in your PDF');
  await expect(page.locator('#lesson')).toContainText('Learning objective: Use metamorphic testing');
  await page.getByRole('button', {name: 'Show the page'}).click();
  await expect(page.locator('#source-dialog mark')).toContainText('follow-up');
  await axe(page);
});

test('asking the syllabus: cited answers and refusals', async ({page}) => {
  await page.goto('/#ask');
  await loadSyllabus(page);
  await page.fill('#ask-input', 'What is the difference between data drift and concept drift?');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.locator('.passage h3').first()).toContainText('§6.1.7 Drift Testing, p. 60');
  await expect(page.locator('.passage mark').first()).toBeVisible();
  await axe(page);

  await page.fill('#ask-input', 'What is the capital of France?');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.getByRole('heading', {name: 'Not covered by the syllabus'})).toBeVisible();
});

test('keywords and abbreviations come from the PDF', async ({page}) => {
  await page.goto('/#glossary');
  await loadSyllabus(page);
  await expect(page.locator('#glossary-area')).toContainText('metamorphic testing');
  await expect(page.locator('#glossary-area dl')).toContainText('RAG');
  await axe(page);
});

test('a PDF that is not the CT-AI v2.0 syllabus is rejected', async ({page}) => {
  await page.goto('/');
  await page.setInputFiles('#syllabus-file', {name: 'other.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF')});
  await expect(page.locator('.syllabus-bar')).toHaveAttribute('data-state', 'error');
  errors.length = 0; // pdf.js logs the broken file; that is expected here
});
