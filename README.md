# CT-AI Quest 🦉

A free, gamified study companion for the **ISTQB® Certified Tester AI Testing (CT-AI) syllabus v2.0**. It has plain-language lessons, cited quizzes, a practice exam and a search that answers questions **with the syllabus section and page**. Everything works without a PDF, and offline.

**Live:** https://ct-ai-study-desk.vercel.app

| | |
|---|---|
| **Base camp** | Ora the test-oracle owl, an XP level (8 testing-themed ranks), a daily XP goal, a study streak, a 7-chapter quest map with crowns, and a badge shelf. |
| **Learn** | 43 lessons, one per examinable learning objective. Each has key points, an example, a memory hook and a syllabus citation. Includes a confusion-matrix trainer (AI-3.3.1, K3) and a perceptron trainer (HO-3.4.2). |
| **Ask the syllabus** | Works at once on the built-in lessons and glossary. With the official PDF added, it searches the syllabus itself: BM25 retrieval over the syllabus with abbreviation expansion. Gives extractive answers with highlighted sentences and `§section, p. N` citations, and refuses off-topic questions. |
| **Quiz** | 162 original questions, including "choose two", matching and ordering questions: at least 2 per objective and at least 4 for each K3 objective. Every explanation links to the syllabus page. |
| **Practice exam** | The official format: 40 questions with the chapter mix of the official sample exam, four 2-point K3 questions, 44 points, 29 to pass, 60 or 75 minutes. Results list what to study next, and a readiness checklist shows when to book. |
| **Keywords** | A searchable glossary with original definitions, plus the official keyword list when the PDF is added. |
| **Trophies** | 19 badges (e.g. Red teamer, Metamorphic mage, 7-day streak, chapter crowns), quiz combos, star ratings, confetti and per-chapter progress, all stored only in the browser. |

## How copyright is handled

The syllabus is © ISTQB. Its copyright notice allows non-commercial extracts with acknowledgement, and works *based on* the syllabus. So:

- **The syllabus is not in this repository and is not hosted.** Users can optionally download the official PDF from [istqb.org](https://istqb.org/certifications/certified-tester-ai-testing-ct-ai/) and load it. [pdf.js](https://mozilla.github.io/pdf.js/) reads it **in the browser**; it is never uploaded.
- Lessons and questions are **original writing**. Each one has one short attributed quote of 15 words or fewer, which the tests enforce.
- An originality test fails the build if any 9 consecutive words outside the marked quotes match the syllabus.

## Tests: "the site is accurate and always cites the syllabus correctly"

| Suite | What it proves | Needs the PDF |
|---|---|---|
| `npm test` | Gamification rules (XP is awarded once, ranks, streaks, badges, chapter crowns); content structure (43 lessons, valid answers, answer positions varied); copyright limits on quotes; retrieval and answer logic on fixtures; confusion-matrix maths; perceptron; exam weighting | no |
| `npm run test:syllabus` (17 tests) | The PDF is v2.0 GA 2026/04/17, 93 pages; all 93 contents entries plus §3.2.3 (missing from the contents) are parsed; 43 AI + 8 HO objectives; objectives and K-levels match **Appendix B**; one lesson per objective; **every citation verified**: the section exists, the page is in that section, and the quote appears verbatim starting on that page; citations point to the objective's own section; originality guard; retrieval benchmark (recall@3 ≥ 90% on 40 questions); every off-topic question refused | yes |
| `npm run test:e2e` | The real site in Chromium, desktop and mobile: base camp, XP and badges, lessons, trainers (including the XP challenge), quiz, exam, loading the PDF (all citations verified in the browser), "Show the page" highlighting, cited answers, refusals, rejection of the wrong PDF; **axe WCAG 2.1 AA** with no violations; no console errors under the production CSP | yes |

CI (`.github/workflows/ci.yml`) downloads the official PDF from istqb.org and checks it by content before running the syllabus and e2e suites. The PDF is never committed. CI also re-runs weekly, so a changed syllabus is caught.

To run locally:

```bash
npm ci
npm test
SYLLABUS_URL='https://istqb.org/?sdm_process_download=1&download_id=9558' npm run fetch-syllabus   # or SYLLABUS_PDF=/path/to.pdf
npm run test:syllabus
npm run test:e2e
```

## Architecture

```
web/            static app (index.html, app.js, style.css, mascot SVG) – no framework
src/game.js     XP, ranks, streaks, badges – pure functions, unit-tested
src/            shared logic: syllabus parser, BM25 retrieval, cited answers + validator, trainers, exam
content/        original lessons and questions, ch1–ch7, each with {section, page, quote}
tests/          unit, syllabus (official PDF), e2e (Playwright + axe)
```

Deployment is on Vercel: `npm run build` copies the site to `dist/`.

## Acknowledgement

Independent study aid, not affiliated with or endorsed by ISTQB®. Citations refer to the *ISTQB® Certified Tester AI Testing (CT-AI) Syllabus v2.0* (2026), © International Software Testing Qualifications Board (ISTQB®), the source and copyright owner. ISTQB® is a registered trademark of the International Software Testing Qualifications Board.

Code and original study content: MIT, © Zina El Nahel.
