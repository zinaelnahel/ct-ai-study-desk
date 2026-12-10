// The built-in "Ask" index: searches this app's own lessons and glossary, so no PDF is needed.
// Each result carries the syllabus section and page that its lesson cites.
import {createIndex} from './retrieval.js';

const sentence = text => (/[.!?]$/.test(text) ? text : `${text}.`);

export function createStudyIndex(lessons, glossary) {
  const chunks = lessons.map(lesson => {
    const terms = glossary.filter(item => item.lo === lesson.lo).map(item => `${item.term[0].toUpperCase()}${item.term.slice(1)}${item.short ? ` (${item.short})` : ''}: ${item.definition}`);
    const section = lesson.lo.replace('AI-', '');
    return {
      id: lesson.lo, section, title: lesson.title, chapter: section.split('.')[0], examinable: true,
      pages: [lesson.cite.page, lesson.cite.page], lesson, terms,
      text: [lesson.plain, ...lesson.points, ...terms, lesson.example, lesson.remember].map(sentence).join(' '),
    };
  });
  const abbreviations = Object.fromEntries(glossary.filter(item => item.short).map(item => [item.short.toLowerCase(), item.term]));
  return createIndex(chunks, {abbreviations});
}
