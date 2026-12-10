// Server side of the AI explanation: input limits, rate limiting, the OpenAI call and the citation check.
import {isIP} from 'node:net';
import {buildExplanationMessages, validateExplanation, EXPLANATION_SCHEMA} from '../src/answer.js';

export const LIMITS = Object.freeze({bodyBytes: 16_384, question: 400, passages: 4, passageChars: 2_500});
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

const json = (value, status = 200, headers = {}) => Response.json(value, {status, headers: {'Cache-Control': 'no-store', ...headers}});

export function createModel(env = process.env, request = fetch) {
  const apiKey = env.CTAI_OPENAI_KEY;
  const model = env.CTAI_OPENAI_MODEL;
  if (!apiKey || !model) return undefined;
  return async messages => {
    const response = await request(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`},
      body: JSON.stringify({
        model, messages, max_completion_tokens: 700,
        response_format: {type: 'json_schema', json_schema: {name: 'ctai_explanation', strict: true, schema: EXPLANATION_SCHEMA}},
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Model request failed (${response.status})`);
    const body = await response.json();
    return body.choices?.[0]?.message?.content;
  };
}

// Bounds one warm function instance; enough to stop casual abuse of the hosted key.
export function createRateLimit({now = Date.now, limit = 12, windowMs = 60_000} = {}) {
  let windowEnds = 0;
  const counts = new Map();
  return request => {
    const time = now();
    if (time >= windowEnds) {
      counts.clear();
      windowEnds = time + windowMs;
    }
    const ip = request.headers.get('x-vercel-forwarded-for') ?? '';
    const key = isIP(ip) ? ip : '';
    const count = counts.get(key) ?? 0;
    const retryAfter = Math.ceil((windowEnds - time) / 1000);
    if (count >= limit || (!counts.has(key) && counts.size >= 4096)) return retryAfter;
    counts.set(key, count + 1);
    return 0;
  };
}

async function readBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.bodyBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, {stream: true});
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}

export function parseRequest(data) {
  const question = typeof data?.question === 'string' ? data.question.trim() : '';
  if (!question || question.length > LIMITS.question) return null;
  if (!Array.isArray(data.passages) || !data.passages.length || data.passages.length > LIMITS.passages) return null;
  const passages = [];
  for (const item of data.passages) {
    const valid = item && /^\d{1,2}(\.\d{1,2}){0,2}$/.test(String(item.section)) && typeof item.title === 'string' && item.title.length <= 200
      && Array.isArray(item.pages) && item.pages.length === 2 && item.pages.every(Number.isInteger)
      && typeof item.text === 'string' && item.text.trim() && item.text.length <= LIMITS.passageChars;
    if (!valid) return null;
    passages.push({section: String(item.section), title: item.title, pages: item.pages, text: item.text});
  }
  return {question, passages};
}

export function createExplainHandler({model, rateLimit = () => 0} = {}) {
  return async request => {
    if (request.method === 'GET') return json({available: Boolean(model)});
    if (request.method !== 'POST') return json({error: 'Method not allowed'}, 405, {Allow: 'GET, POST'});
    if (request.headers.get('sec-fetch-site') === 'cross-site') return json({error: 'Same-site requests only'}, 403);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return json({error: 'Send JSON'}, 415);
    const input = parseRequest(await readBody(request));
    if (!input) return json({error: 'Send a question and up to 4 retrieved syllabus passages'}, 400);
    if (!model) return json({status: 'unavailable'}, 503);
    const retryAfter = rateLimit(request);
    if (retryAfter) return json({status: 'rate-limited'}, 429, {'Retry-After': String(retryAfter)});
    let raw;
    try {
      raw = await model(buildExplanationMessages(input.question, input.passages));
    } catch {
      return json({status: 'unavailable'}, 502);
    }
    const checked = validateExplanation(raw, input.passages);
    if (!checked.ok) return json({status: 'rejected', reason: checked.reason});
    return json({status: 'explained', answer: checked.answer, citations: checked.citations});
  };
}
