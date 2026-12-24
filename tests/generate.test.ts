import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createGenerateHandler } from '../supabase/functions/_shared/generate.ts';
import type { GenerateDependencies } from '../supabase/functions/_shared/generate.ts';
import { createGenerator, GenerationError, levelSchema } from '../supabase/functions/_shared/model.ts';
import type { Feedback } from '../supabase/functions/_shared/model.ts';

const spec = JSON.parse(readFileSync(new URL('./fixtures/specs/haunted-house.json', import.meta.url), 'utf8')) as unknown;
const ORIGIN = 'https://paablobs.github.io';

function api(outputs: unknown[], denied: Record<string, string> = {}) {
  const calls: string[] = [];
  const feedbacks: (Feedback | undefined)[] = [];
  const deps: GenerateDependencies = {
    allowedOrigins: [ORIGIN], ipSalt: 's'.repeat(32), dailyLimit: 20,
    userId: async token => token === 'valid' ? 'user' : null,
    rpc: async name => {
      calls.push(name);
      return { data: denied[name] ? { error: denied[name] } : { allowed: true }, error: null };
    },
    generate: async (_request, feedback) => {
      feedbacks.push(feedback);
      const next = outputs.shift();
      if (next instanceof Error) throw next;
      return { spec: next, inputTokens: 1, outputTokens: 1 };
    },
  };
  return { handler: createGenerateHandler(deps), calls, feedbacks };
}
const request = (body: unknown, token = 'valid', origin = ORIGIN) => new Request('https://test/generate-level', {
  method: 'POST', headers: { origin, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body) });
const ask = { prompt: 'a haunted house' };

test('returns a validated spec and charges one model call', async () => {
  const { handler, calls } = api([spec]);
  const response = await handler(request(ask));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { spec });
  assert.deepEqual(calls, ['level_attempt', 'take_level_model_call']);
});

test('retries once with the problems, then gives up', async () => {
  const retried = api([{ name: 'broken' }, spec]);
  assert.equal((await retried.handler(request(ask))).status, 200);
  assert.ok(retried.feedbacks[1]!.errors.length > 0);
  const hopeless = api([{}, {}, spec]);
  const response = await hopeless.handler(request(ask));
  assert.equal(response.status, 422);
  assert.equal(hopeless.feedbacks.length, 2);
});

test('nothing reaches the model without a guest, quota, budget and a sane prompt', async () => {
  for (const [req, status, denied] of [
    [request(ask, 'nope'), 401, {}], [request(ask, 'valid', 'https://evil.test'), 403, {}],
    [request(ask), 429, { level_attempt: 'rate_limited' }], [request(ask), 429, { take_level_model_call: 'daily_limit' }],
    [request({ prompt: '  ' }), 400, {}], [request({ prompt: 'x'.repeat(501) }), 400, {}], [request('{oops'), 400, {}],
    [request({ prompt: 'x'.repeat(5000) }), 413, {}],
  ] as const) {
    const { handler, feedbacks } = api([spec], denied);
    assert.equal((await handler(req)).status, status);
    assert.equal(feedbacks.length, 0);
  }
});

test('refusals and provider failures expose only a code', async () => {
  const refused = api([new GenerationError('refused')]);
  assert.deepEqual(await (await refused.handler(request(ask))).json(), { error: 'refused' });
  const broken = api([new Error('sk-secret leaked in a provider message')]);
  const response = await broken.handler(request(ask));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'service_unavailable' });
});

test('model adapter asks for structured output and ignores declined text', async () => {
  const bodies: Record<string, unknown>[] = [];
  let reply: Record<string, unknown> = { stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 4 },
    content: [{ type: 'text', text: '{"half' }, { type: 'fallback' }, { type: 'thinking' }, { type: 'text', text: '{"ok":true}' }] };
  const client = { beta: { messages: { create: async (body: Record<string, unknown>) => { bodies.push(body); return reply; } } } };
  const generate = createGenerator(client as never, 'claude-opus-5-6');
  assert.deepEqual(await generate('hi'), { spec: { ok: true }, inputTokens: 3, outputTokens: 4 });
  assert.equal(bodies[0].fallbacks, 'default');
  await createGenerator(client as never, 'claude-haiku-5-5')('hi');
  assert.equal(bodies[1].fallbacks, undefined);
  for (const [stop_reason, code] of [['refusal', 'refused'], ['max_tokens', 'generation_failed']]) {
    reply = { ...reply, stop_reason };
    await assert.rejects(generate('hi'), { message: code });
  }
  // Structured outputs reject numeric and length constraints.
  assert.doesNotMatch(JSON.stringify(levelSchema()), /"(minimum|maximum|minLength|maxLength|maxItems)"/);
});

test('a level nobody could play is retried, never returned', async () => {
  const brutal = { name: 'Avalanche', speed: 80, chaosInterval: 2000, backgroundColor: '#000000', officialEffects: [], unsupported: [],
    effects: [{ name: 'Rocks', description: 'Rocks fall', durationMs: 1500, gravityScale: 0.5, onStart: [],
      every: { ms: 500, actions: [{ action: 'addBlocks', count: 2 }] }, onEnd: [], overlay: null }] };
  const retried = api([brutal, spec]);
  assert.deepEqual(await (await retried.handler(request(ask))).json(), { spec });
  assert.match(retried.feedbacks[1]!.errors[0], /^too hard/);
  const stubborn = api([brutal, brutal]);
  assert.equal((await stubborn.handler(request(ask))).status, 422);
});
