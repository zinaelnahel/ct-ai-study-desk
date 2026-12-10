// Turns search results into a cited answer.
import {search, coverage, tokenize, queryTerms} from './retrieval.js';

export const ABSTAIN = Object.freeze({minScore: 2.5, minCoverage: 0.6});

export function citationLabel(chunk) {
  const pages = chunk.pages[0] === chunk.pages[1] ? `p. ${chunk.pages[0]}` : `pp. ${chunk.pages[0]}–${chunk.pages[1]}`;
  return `§${chunk.section} ${chunk.title}, ${pages}`;
}

function splitSentences(text) {
  return text.match(/[^.!?]+(?:[.!?]+(?=\s+[A-Z(•"“0-9])|[.!?]*$)/g)?.map(item => item.trim()).filter(Boolean) ?? [text];
}

// Picks the sentences of a passage that best match the question, in their original order.
export function keySentences(query, text, max = 3) {
  const terms = new Set(tokenize(query));
  const scored = splitSentences(text).map((sentence, position) => {
    const tokens = tokenize(sentence);
    const hits = tokens.filter(token => terms.has(token)).length;
    return {sentence, position, score: hits / Math.sqrt(tokens.length + 1)};
  });
  return scored
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .sort((a, b) => a.position - b.position)
    .map(item => item.sentence);
}

// Extractive answer: only syllabus text, always with its section and page. Abstains when nothing fits.
export function answerQuestion(index, query, {limit = 3} = {}) {
  const trimmed = query.trim();
  if (!trimmed) return {status: 'abstained', reason: 'empty', passages: []};
  const results = search(index, trimmed, {limit: limit + 2});
  const best = results[0];
  if (!best || best.score < ABSTAIN.minScore || coverage(trimmed, best, index) < ABSTAIN.minCoverage) {
    return {status: 'abstained', reason: 'not-in-syllabus', passages: [], nearest: results.slice(0, 2).map(result => result.chunk)};
  }
  const passages = results.slice(0, limit).map(result => ({
    chunk: result.chunk,
    score: result.score,
    citation: citationLabel(result.chunk),
    highlights: keySentences(`${trimmed} ${queryTerms(index, trimmed).join(' ')}`, result.chunk.text),
  }));
  return {status: 'answered', passages};
}
