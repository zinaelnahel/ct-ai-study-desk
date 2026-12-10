// Parses the ISTQB CT-AI v2.0 syllabus (as page texts) into sections, learning objectives,
// keywords, abbreviations and citable chunks. Used by the browser app and by the tests.

export const EXPECTED = Object.freeze({
  version: 'v2.0 GA',
  date: '2026/04/17',
  pages: 93,
  examinableChapters: ['1', '2', '3', '4', '5', '6', '7'],
});

const HEADER_LINES = new Set(['®', 'ISTQB Certified Tester', 'ISTQB® Certified Tester', 'Certified Tester AI-Testing Syllabus']);
const FOOTER = /^(v2\.0( GA)? )?Page \d+ of \d+ \d{4}\/\d{2}\/\d{2}$|^© International Software Testing Qualifications Board$/;
const TOC_LINE = /^(\d{1,2}(?:\.\d{1,2}){0,2})\s+(.+?)\s*\.{3,}\s*(\d{1,2})$/;
const SECTION_ID = /^\d{1,2}(?:\.\d{1,2}){0,2}$/;
const LO_LINE = /^(AI|HO)-(\d+\.\d+\.\d+)\s+\((K[1-4]|H[0-2])\)\s+(.*)$/;

export function cleanLines(text) {
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !HEADER_LINES.has(line) && !FOOTER.test(line));
}

export function checkEdition(pages) {
  const problems = [];
  if (pages.length !== EXPECTED.pages) problems.push(`expected ${EXPECTED.pages} pages, found ${pages.length}`);
  const footer = pages[0]?.text ?? '';
  if (!footer.includes(EXPECTED.version)) problems.push(`page 1 does not say ${EXPECTED.version}`);
  if (!footer.includes(EXPECTED.date)) problems.push(`page 1 is not dated ${EXPECTED.date}`);
  if (!/Certified Tester AI Testing Syllabus/.test(footer)) problems.push('page 1 is not the CT-AI syllabus');
  return problems;
}

// Table of contents (pages 4-7): the source of truth for section ids, titles and start pages.
export function parseTableOfContents(pages) {
  const lines = pages.filter(page => page.page >= 4 && page.page <= 7).flatMap(page => cleanLines(page.text));
  const entries = [];
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index];
    // A long title wraps onto the next line, which then holds the rest of the title and the page number.
    if (/^\d{1,2}(?:\.\d{1,2}){0,2}\s+\S/.test(line) && !TOC_LINE.test(line) && index + 1 < lines.length
        && !/^\d{1,2}(?:\.\d{1,2}){0,2}\s+\S/.test(lines[index + 1])) {
      line = `${line} ${lines[index + 1]}`;
      index += 1;
    }
    const match = TOC_LINE.exec(line);
    if (!match) continue;
    const [, id, rawTitle, page] = match;
    entries.push({id, title: rawTitle.replace(/\s+–\s+\d+\s+minutes$/, '').trim(), minutes: minutesOf(rawTitle), page: Number(page)});
  }
  return entries;
}

function minutesOf(title) {
  const match = /–\s+(\d+)\s+minutes$/.exec(title);
  return match ? Number(match[1]) : null;
}

function headingMatches(line, entry) {
  if (!line.startsWith(`${entry.id} `)) return false;
  const rest = line.slice(entry.id.length + 1).toLowerCase().replace(/\s+/g, ' ');
  const title = entry.title.toLowerCase();
  return rest.startsWith(title.slice(0, Math.min(18, title.length)));
}

// Splits the body into sections. Each section keeps its lines with the page each line is on.
// The printed table of contents is the starting point, with two corrections for this edition:
// a heading may sit one page earlier than listed (3.2.2), and a section with a learning objective
// can be missing from the contents altogether (3.2.3), so those headings are found in the body.
export function parseSections(pages) {
  const entries = parseTableOfContents(pages);
  const body = pages.filter(page => page.page >= 9).flatMap(page => cleanLines(page.text).map(text => ({page: page.page, text})));
  for (const objective of parseLearningObjectives(pages)) {
    if (entries.some(entry => entry.id === objective.section)) continue;
    const line = body.find(item => item.page > objective.page && item.text.startsWith(`${objective.section} `) && /^[A-Z]/.test(item.text.slice(objective.section.length + 1)));
    if (!line) continue;
    const title = line.text.slice(objective.section.length + 1).trim();
    entries.push({id: objective.section, title, minutes: null, page: line.page, notInContents: true});
  }
  entries.sort((a, b) => compareIds(a.id, b.id));
  const starts = [];
  let cursor = 0;
  for (const entry of entries) {
    const from = body.findIndex((line, index) => index >= cursor && line.page >= entry.page - 1 && headingMatches(line.text, entry));
    if (from === -1) continue;
    starts.push({entry, from});
    cursor = from + 1;
  }
  return starts.map(({entry, from}, position) => {
    const to = position + 1 < starts.length ? starts[position + 1].from : body.length;
    const headingLines = wrappedHeadingLines(body, from, entry);
    const lines = body.slice(from + headingLines, to);
    return {
      id: entry.id,
      title: entry.title,
      minutes: entry.minutes,
      chapter: entry.id.split('.')[0],
      level: entry.id.split('.').length,
      startPage: body[from].page,
      endPage: lines.length ? lines[lines.length - 1].page : body[from].page,
      examinable: EXPECTED.examinableChapters.includes(entry.id.split('.')[0]) && !/^Hands-on Exercise/i.test(entry.title),
      notInContents: Boolean(entry.notInContents),
      lines,
    };
  });
}

function compareIds(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);
    if (difference) return difference;
  }
  return 0;
}

// A long heading can wrap onto a second line; that line is part of the title, not the content.
function wrappedHeadingLines(body, from, entry) {
  const first = body[from].text.slice(entry.id.length + 1).trim();
  if (first.length >= entry.title.length - 2) return 1;
  const next = body[from + 1]?.text ?? '';
  return entry.title.endsWith(next) ? 2 : 1;
}

export function joinLines(lines) {
  let text = '';
  for (const line of lines) {
    if (!text) text = line;
    else if (/[A-Za-z]-$/.test(text) && /^[a-z]/.test(line)) text += line;
    else text += ` ${line}`;
  }
  return text.replace(/\s+/g, ' ').trim();
}

// Learning objectives from the start of each chapter.
export function parseLearningObjectives(pages) {
  const objectives = [];
  for (const page of pages.filter(item => item.page >= 14 && item.page <= 66)) {
    const lines = cleanLines(page.text);
    for (let index = 0; index < lines.length; index += 1) {
      const match = LO_LINE.exec(lines[index]);
      if (!match) continue;
      let text = match[4];
      while (index + 1 < lines.length && !LO_LINE.test(lines[index + 1]) && !SECTION_ID.test(lines[index + 1].split(' ')[0]) && /^[a-z(]/.test(lines[index + 1])) {
        text += ` ${lines[index + 1]}`;
        index += 1;
      }
      objectives.push({id: `${match[1]}-${match[2]}`, kind: match[1], section: match[2], level: match[3], text: text.trim(), page: page.page});
    }
  }
  return objectives;
}

// Keywords listed under each chapter heading (terms whose definitions must be remembered, K1).
export function parseKeywords(sections) {
  const keywords = [];
  for (const section of sections.filter(item => item.level === 1 && EXPECTED.examinableChapters.includes(item.id))) {
    const text = joinLines(section.lines.map(line => line.text));
    for (const [label, kind] of [['Keywords', 'testing'], ['AI-Specific Keywords', 'ai']]) {
      const pattern = label === 'Keywords' ? /(?:^|\s)Keywords\s+(.*?)\s+AI-Specific Keywords/ : /AI-Specific Keywords\s+(.*?)\s+Learning Objectives for Chapter/;
      const match = pattern.exec(text);
      if (!match || /^None$/i.test(match[1].trim())) continue;
      for (const term of match[1].split(',').map(item => item.trim()).filter(Boolean)) {
        keywords.push({term, kind, chapter: section.id});
      }
    }
  }
  return keywords;
}

export function parseAbbreviations(sections) {
  const section = sections.find(item => item.id === '8');
  if (!section) return {};
  const map = {};
  for (const {text} of section.lines) {
    const match = /^([A-Za-z][A-Za-z0-9]{1,8})\s+(.+)$/.exec(text);
    if (match && match[1] !== 'Abbreviation' && /[A-Z]{2}|^[A-Z][a-z]?[A-Z]/.test(match[1])) map[match[1].toLowerCase()] = match[2].trim();
  }
  return map;
}

// Citable chunks: ~90 words, never crossing a section boundary, each with its page range.
export function buildChunks(sections, {targetWords = 90} = {}) {
  const chunks = [];
  for (const section of sections) {
    if (!section.lines.length) continue;
    const units = [];
    let current = null;
    for (const line of section.lines) {
      if (!current) current = {pages: [line.page], lines: [line.text]};
      else {
        current.lines.push(line.text);
        if (!current.pages.includes(line.page)) current.pages.push(line.page);
      }
      const text = joinLines(current.lines);
      const words = text.split(' ').length;
      if (words >= targetWords && /[.:;]$/.test(line.text)) {
        units.push(current);
        current = null;
      }
    }
    if (current) units.push(current);
    units.forEach((unit, index) => {
      chunks.push({
        id: `${section.id}#${index + 1}`,
        section: section.id,
        title: section.title,
        chapter: section.chapter,
        examinable: section.examinable,
        pages: [Math.min(...unit.pages), Math.max(...unit.pages)],
        text: joinLines(unit.lines),
      });
    });
  }
  return chunks;
}

// Appendix B traceability matrix: an independent list of every learning objective and its K-level.
export function parseTraceability(pages) {
  const found = new Map();
  for (const page of pages.filter(item => item.page >= 83 && item.page <= 93)) {
    for (const line of cleanLines(page.text)) {
      const match = /\b((?:AI|HO)-\d+\.\d+\.\d+)\b.*?\b(K[1-4]|H[0-2])\b/.exec(line);
      if (match && !found.has(match[1])) found.set(match[1], match[2]);
    }
  }
  return [...found].map(([id, level]) => ({id, level}));
}

export function parseSyllabus(pages) {
  const sections = parseSections(pages);
  return {
    edition: checkEdition(pages),
    sections,
    objectives: parseLearningObjectives(pages),
    keywords: parseKeywords(sections),
    abbreviations: parseAbbreviations(sections),
    chunks: buildChunks(sections),
    pages,
  };
}

// Normalizes text for citation matching: case, whitespace, punctuation and PDF artefacts are ignored.
export function normalizeForMatch(text) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[‐-―\-]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

export function pageText(pages, number) {
  return joinLines(cleanLines(pages.find(page => page.page === number)?.text ?? ''));
}

export function sectionText(section) {
  return joinLines(section.lines.map(line => line.text));
}

// True when the quote appears in the section, on one of the cited pages (a quote may run onto the next page).
export function quoteIsOnPage(syllabus, {section, page, quote}) {
  const target = syllabus.sections.find(item => item.id === section);
  if (!target) return {ok: false, reason: `section ${section} not found`};
  if (page < target.startPage || page > target.endPage) return {ok: false, reason: `page ${page} is outside section ${section} (pages ${target.startPage}-${target.endPage})`};
  const needle = normalizeForMatch(quote);
  if (!needle) return {ok: false, reason: 'empty quote'};
  if (!normalizeForMatch(sectionText(target)).includes(needle)) return {ok: false, reason: `quote not found in section ${section}`};
  // The quote must start on the cited page; it may run onto the next page.
  const onPage = normalizeForMatch(pageText(syllabus.pages, page));
  const span = normalizeForMatch(`${pageText(syllabus.pages, page)} ${pageText(syllabus.pages, page + 1)}`);
  if (!onPage.includes(needle.slice(0, Math.min(20, needle.length))) || !span.includes(needle)) {
    return {ok: false, reason: `quote not found starting on page ${page}`};
  }
  return {ok: true};
}
