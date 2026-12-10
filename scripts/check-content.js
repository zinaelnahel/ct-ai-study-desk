// Prints every citation in the study content that does not match the official syllabus.
import {loadSyllabusPages} from './load-syllabus.js';
import {parseSyllabus, quoteIsOnPage} from '../src/syllabus.js';
import {allChapters} from '../content/index.js';

const syllabus = parseSyllabus(await loadSyllabusPages());
let failures = 0;
for (const chapter of allChapters) {
  for (const item of [...chapter.lessons, ...chapter.questions]) {
    const result = quoteIsOnPage(syllabus, item.cite);
    if (!result.ok) { failures++; console.log(`${item.id ?? item.lo}: ${result.reason} :: ${item.cite.quote}`); }
  }
}
console.log(failures ? `${failures} citation problem(s)` : 'all citations verified');
process.exitCode = failures ? 1 : 0;
