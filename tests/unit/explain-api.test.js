// The hosted AI-explanation endpoint, tested with a fake model (no network, no key).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createExplainHandler, createModel, createRateLimit, parseRequest, LIMITS} from '../../lib/explain-service.js';

const passage = {section: '6.1.7', title: 'Drift Testing', pages: [60, 60], text: 'Concept drift occurs when the relationship between the input data and the correct output changes over time.'};
const body = {question: 'What is concept drift?', passages: [passage]};
const post = (data, headers = {}) => new Request('https://example.test/api/explain', {
  method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: typeof data === 'string' ? data : JSON.stringify(data),
});
const goodModel = async () => JSON.stringify({answer: 'The right answer for the same input changes.', citations: [{source: 'S1', quote: 'the relationship between the input data and the correct output changes'}]});

test('GET reports whether explanations are available', async () => {
  assert.deepEqual(await (await createExplainHandler({model: goodModel})(new Request('https://x.test/api/explain'))).json(), {available: true});
  assert.deepEqual(await (await createExplainHandler({})(new Request('https://x.test/api/explain'))).json(), {available: false});
});

test('a valid request returns a checked explanation', async () => {
  const response = await createExplainHandler({model: goodModel})(post(body));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json();
  assert.equal(data.status, 'explained');
  assert.equal(data.citations[0].citation, '§6.1.7 Drift Testing, p. 60');
});

test('a model answer with an invented quote is rejected, not shown', async () => {
  const liar = async () => JSON.stringify({answer: 'Drift is caused by the moon.', citations: [{source: 'S1', quote: 'drift is caused by the moon'}]});
  const data = await (await createExplainHandler({model: liar})(post(body))).json();
  assert.equal(data.status, 'rejected');
  assert.equal(data.answer, undefined);
});

test('the model receives the passages as numbered sources', async () => {
  let seen;
  await createExplainHandler({model: async messages => { seen = messages; return goodModel(); }})(post(body));
  assert.match(seen[1].content, /\[S1\] §6\.1\.7 Drift Testing \(p\. 60-60\)/);
});

test('bad requests are refused before calling the model', async () => {
  let calls = 0;
  const handle = createExplainHandler({model: async () => { calls++; return goodModel(); }});
  assert.equal((await handle(new Request('https://x.test/api/explain', {method: 'PUT'}))).status, 405);
  assert.equal((await handle(post(body, {'sec-fetch-site': 'cross-site'}))).status, 403);
  assert.equal((await handle(new Request('https://x.test/api/explain', {method: 'POST', headers: {'content-type': 'text/plain'}, body: '{}'}))).status, 415);
  assert.equal((await handle(post('{not json'))).status, 400);
  assert.equal((await handle(post({...body, question: 'x'.repeat(LIMITS.question + 1)}))).status, 400);
  assert.equal((await handle(post({...body, passages: Array(5).fill(passage)}))).status, 400);
  assert.equal((await handle(post({...body, passages: [{...passage, text: 'x'.repeat(LIMITS.passageChars + 1)}]}))).status, 400);
  assert.equal((await handle(post('x'.repeat(LIMITS.bodyBytes + 10)))).status, 400);
  assert.equal(calls, 0);
});

test('unavailable model, failing model and rate limits fall back cleanly', async () => {
  assert.equal((await createExplainHandler({})(post(body))).status, 503);
  assert.equal((await createExplainHandler({model: async () => { throw new Error('boom'); }})(post(body))).status, 502);
  const limited = await createExplainHandler({model: goodModel, rateLimit: () => 30})(post(body));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '30');
});

test('parseRequest keeps only the fields the model needs', () => {
  const parsed = parseRequest({question: '  hi  ', passages: [{...passage, extra: 'dropped'}]});
  assert.deepEqual(parsed, {question: 'hi', passages: [passage]});
  assert.equal(parseRequest({question: 'hi', passages: [{...passage, section: 'abc'}]}), null);
});

test('rate limit: per IP, resets after the window', () => {
  let time = 0;
  const limit = createRateLimit({now: () => time, limit: 2, windowMs: 60_000});
  const request = ip => new Request('https://x.test', {headers: {'x-vercel-forwarded-for': ip}});
  assert.equal(limit(request('1.2.3.4')), 0);
  assert.equal(limit(request('1.2.3.4')), 0);
  assert.ok(limit(request('1.2.3.4')) > 0);
  assert.equal(limit(request('5.6.7.8')), 0);
  time = 61_000;
  assert.equal(limit(request('1.2.3.4')), 0);
});

test('model client: needs key and model, sends strict JSON schema, reads the message', async () => {
  assert.equal(createModel({}), undefined);
  let sent;
  const model = createModel({CTAI_OPENAI_KEY: 'test-key', CTAI_OPENAI_MODEL: 'test-model'}, async (url, options) => {
    sent = {url, options};
    return Response.json({choices: [{message: {content: '{"answer":"a","citations":[]}'}}]});
  });
  assert.equal(await model([{role: 'user', content: 'q'}]), '{"answer":"a","citations":[]}');
  const payload = JSON.parse(sent.options.body);
  assert.equal(payload.model, 'test-model');
  assert.equal(payload.response_format.json_schema.strict, true);
  assert.equal(sent.options.headers.Authorization, 'Bearer test-key');
  const failing = createModel({CTAI_OPENAI_KEY: 'k', CTAI_OPENAI_MODEL: 'm'}, async () => new Response('no', {status: 500}));
  await assert.rejects(failing([]));
});
