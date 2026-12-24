import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deleteLevel, MAX_SAVED, saveLevel, savedLevels } from '../src/engine/services/SavedLevels.ts';
import type { LevelSpec } from '../supabase/functions/_shared/game/spec.ts';

const spec = JSON.parse(readFileSync(new URL('./fixtures/specs/haunted-house.json', import.meta.url), 'utf8')) as LevelSpec;

test('saved levels are bounded, replaced by name and parsed again on read', () => {
  let value: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => value, setItem: (_key: string, next: string) => { value = next; },
  } });
  for (let i = 0; i < MAX_SAVED + 2; i++) saveLevel({ ...spec, name: `Level ${i}` });
  saveLevel({ ...spec, name: 'Level 11', speed: 900 });
  assert.equal(savedLevels().length, MAX_SAVED);
  assert.equal(savedLevels()[0].speed, 900);
  deleteLevel('Level 11');
  assert.equal(savedLevels().length, MAX_SAVED - 1);
  value = JSON.stringify([{ ...spec, speed: 1 }, 'junk', spec]);
  assert.deepEqual(savedLevels(), [spec]);
  value = '{broken';
  assert.deepEqual(savedLevels(), []);
});
