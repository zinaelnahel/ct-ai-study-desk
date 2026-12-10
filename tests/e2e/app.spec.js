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
  await expect(page.locator('.result')).toContainText('/ 40');
  await expect(page.locator('details.card')).toHaveCount(40);
  await expect(page.locator('.timer')).toHaveCount(0);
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

test('asking the syllabus: cited answers, refusals and checked AI explanations', async ({page}) => {
  await page.goto('/#ask');
  await loadSyllabus(page);
  await page.fill('#ask-input', 'What is the difference between data drift and concept drift?');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.locator('.passage h3').first()).toContainText('§6.1.7 Drift Testing, p. 60');
  await expect(page.locator('.passage mark').first()).toBeVisible();
  await page.getByRole('button', {name: 'Explain it simply (AI)'}).click();
  await expect(page.locator('.explain')).toContainText('Every quote below was checked');
  await expect(page.locator('.explain li')).toContainText('§6.1.7');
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
