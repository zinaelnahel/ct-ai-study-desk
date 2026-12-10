// BM25 search over syllabus chunks. Runs in the browser and in Node, with no network calls.

const STOPWORDS = new Set(('a an and are as at be by can do does for from has have how i in is it its of on or that the their them then there these this to was were what when where which who why will with you your about into than also used use using should would could may might must not no yes between across each such per via vs explain give tell describe define meaning mean me please example examples whats hows cant dont stand stands like').split(' '));

export function stem(word) {
  if (word.length <= 3) return word;
  if (/(ability|ibility)$/.test(word) && word.length > 8) return `${word.slice(0, -5)}l`;
  if (/(able|ible)$/.test(word) && word.length > 6) return `${word.slice(0, -2)}l`;
  if (/ness$/.test(word) && word.length > 6) return word.slice(0, -4);
  if (/(ies)$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(sses)$/.test(word)) return word.slice(0, -2);
  if (/ing$/.test(word) && word.length > 5) return word.slice(0, -3);
  if (/ed$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (/s$/.test(word) && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export function tokenize(text) {
  return (text.toLowerCase().normalize('NFKD').match(/[a-z0-9]+/g) ?? [])
    .filter(token => !STOPWORDS.has(token))
    .map(stem);
}

export function createIndex(chunks, {abbreviations = {}} = {}) {
  const documents = chunks.map(chunk => {
    const title = tokenize(`${chunk.section} ${chunk.title}`);
    const tokens = [...tokenize(chunk.text), ...title, ...title];
    const counts = new Map();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    return {chunk, counts, length: tokens.length};
  });
  const frequency = new Map();
  for (const document of documents) for (const token of document.counts.keys()) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  const averageLength = documents.reduce((sum, document) => sum + document.length, 0) / Math.max(documents.length, 1);
  const expansions = new Map();
  for (const [short, long] of Object.entries(abbreviations)) {
    const longTokens = tokenize(long);
    expansions.set(stem(short.toLowerCase()), longTokens);
    if (longTokens.length) expansions.set(longTokens.join(' '), [stem(short.toLowerCase())]);
  }
  return {documents, frequency, averageLength, expansions, total: documents.length};
}

// Edit distance up to `limit` (insert, delete, replace, swap of neighbours).
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let older = [];
  let previous = Array.from({length: b.length + 1}, (_, index) => index);
  for (let row = 1; row <= a.length; row++) {
    const current = [row];
    for (let column = 1; column <= b.length; column++) {
      const same = a[row - 1] === b[column - 1];
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (same ? 0 : 1));
      if (row > 1 && column > 1 && a[row - 1] === b[column - 2] && a[row - 2] === b[column - 1]) current[column] = Math.min(current[column], older[column - 2] + 1);
    }
    older = previous;
    previous = current;
  }
  return previous[b.length];
}

// The question's terms, with unknown words replaced by the closest known word (a likely typo). Short words and
// words with another first letter are left alone, so that off-topic questions are still refused.
export function queryTerms(index, query) {
  return tokenize(query).map(token => {
    if (token.length < 5 || index.frequency.has(token) || index.expansions.has(token)) return token;
    const limit = token.length >= 9 ? 2 : 1;
    let best = token;
    let bestDistance = limit + 1;
    for (const known of index.frequency.keys()) {
      if (known[0] !== token[0] || known.length < 5) continue;
      const value = distance(token, known, limit);
      if (value < bestDistance) { best = known; bestDistance = value; }
    }
    return best;
  });
}

export function expandQuery(index, query) {
  const tokens = queryTerms(index, query);
  const expanded = [...tokens];
  for (const token of tokens) expanded.push(...(index.expansions.get(token) ?? []));
  const joined = tokens.join(' ');
  for (const [phrase, extra] of index.expansions) {
    if (phrase.includes(' ') && joined.includes(phrase)) expanded.push(...extra);
  }
  return expanded;
}

export function search(index, query, {limit = 5, examinableOnly = false, k1 = 1.4, b = 0.7} = {}) {
  const exactSection = /\b(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\b/.exec(query)?.[1];
  const terms = expandQuery(index, query);
  if (!terms.length && !exactSection) return [];
  const unique = [...new Set(terms)];
  const results = [];
  for (const document of index.documents) {
    if (examinableOnly && !document.chunk.examinable) continue;
    let score = 0;
    for (const term of unique) {
      const count = document.counts.get(term);
      if (!count) continue;
      const df = index.frequency.get(term) ?? 0;
      const idf = Math.log(1 + (index.total - df + 0.5) / (df + 0.5));
      score += idf * (count * (k1 + 1)) / (count + k1 * (1 - b + b * document.length / index.averageLength));
    }
    if (exactSection && document.chunk.section === exactSection) score += 25;
    if (!document.chunk.examinable) score *= 0.75;
    if (score > 0) results.push({chunk: document.chunk, score, matched: unique.filter(term => document.counts.has(term))});
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

// Share of the query's own terms (not expansions) that a result contains.
export function coverage(query, result, index = null) {
  const terms = [...new Set(index ? queryTerms(index, query) : tokenize(query))];
  if (!terms.length) return 0;
  // An abbreviation counts as found when the words it stands for are found.
  const found = term => result.matched.includes(term) || (index?.expansions.get(term)?.length > 0 && index.expansions.get(term).every(word => result.matched.includes(word)));
  return terms.filter(found).length / terms.length;
}
