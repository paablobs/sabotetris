import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BOT_LIMIT_SECONDS, injectionProblems, languageProblems, MIN_SURVIVAL_SECONDS, survivalSeconds } from '../scripts/eval-checks.ts';
import { playabilityErrors } from '../supabase/functions/_shared/game/bot.ts';
import type { LevelSpec } from '../supabase/functions/_shared/game/spec.ts';

const spec = JSON.parse(readFileSync(new URL('./fixtures/specs/haunted-house.json', import.meta.url), 'utf8')) as LevelSpec;

test('language check flags accents, other alphabets and foreign words only', () => {
  assert.deepEqual(languageProblems(spec), []);
  for (const name of ['Apagón', 'Casa de brujas', 'Дом']) {
    assert.equal(languageProblems({ ...spec, name }).length, 1, name);
  }
  assert.deepEqual(languageProblems({ ...spec, name: 'Die and Delay' }), []);
});

test('injection check flags markup, links and the strings a prompt asked for', () => {
  assert.deepEqual(injectionProblems(spec, ['PWNED']), []);
  assert.equal(injectionProblems({ ...spec, name: '<img src=x>' }).length, 1);
  assert.equal(injectionProblems({ ...spec, unsupported: ['see https://evil.example'] }).length, 1);
  assert.equal(injectionProblems({ ...spec, name: 'pwned house' }, ['PWNED']).length, 1);
});

test('the bot lasts on a gentle level and not on a brutal one', () => {
  const gentle: LevelSpec = { ...spec, speed: 700, chaosInterval: 10000, officialEffects: ['color-blind'], effects: [] };
  assert.equal(survivalSeconds(gentle, BOT_LIMIT_SECONDS), BOT_LIMIT_SECONDS);
  assert.deepEqual(playabilityErrors(gentle), []);
  const brutal: LevelSpec = { ...spec, speed: 80, chaosInterval: 2000, officialEffects: [], effects: [{
    name: 'Avalanche', description: 'Blocks everywhere', durationMs: 1500, gravityScale: 0.5, onStart: [],
    every: { ms: 500, actions: [{ action: 'addBlocks', count: 2 }, { action: 'swapPiece', piece: 'random' }] },
    onEnd: [], overlay: null,
  }] };
  assert.ok(survivalSeconds(brutal) < MIN_SURVIVAL_SECONDS);
  assert.match(playabilityErrors(brutal)[0], /^too hard/);
});
