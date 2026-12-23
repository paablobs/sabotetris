import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkModPack } from '../supabase/functions/_shared/game/check.ts';
import { resolveContent } from '../supabase/functions/_shared/game/content.ts';
import { compileLevelSpec, officialEffectIds, parseLevelSpec, specMod } from '../supabase/functions/_shared/game/spec.ts';
import type { ActionSpec, EffectSpec, LevelSpec } from '../supabase/functions/_shared/game/spec.ts';
import { GameSimulation } from '../supabase/functions/_shared/game/simulation.ts';
import { COLS, ROWS } from '../supabase/functions/_shared/game/types.ts';
import { SEED } from './fixtures/replays.ts';

const haunted = JSON.parse(readFileSync(new URL('./fixtures/specs/haunted-house.json', import.meta.url), 'utf8')) as LevelSpec;
const effect = (extra: Partial<EffectSpec>): EffectSpec => ({ name: 'Probe', description: 'Probe', durationMs: null,
  gravityScale: 1, onStart: [], every: null, onEnd: [], overlay: null, ...extra });
const spec = (extra: Partial<LevelSpec>): LevelSpec => ({ name: 'Test', speed: 500, chaosInterval: 9000,
  backgroundColor: '#000000', officialEffects: [], effects: [], unsupported: [], ...extra });
const errorsOf = (input: unknown) => {
  const parsed = parseLevelSpec(input);
  return parsed.ok ? '' : parsed.errors.join('\n');
};
function trigger(actions: ActionSpec[], prepare: (game: GameSimulation) => void = () => {}): GameSimulation {
  const mod = specMod('test', spec({ effects: [effect({ onStart: actions })] }));
  const game = new GameSimulation(SEED, 'softcore', resolveContent(mod));
  prepare(game);
  game.triggerEffect('fx-1-probe');
  return game;
}

test('a handwritten spec passes the harness', () => {
  assert.deepEqual(checkModPack(specMod('haunted-house', haunted)), []);
});

test('every action and overlay passes the harness', () => {
  const groups: ActionSpec[][] = [
    [{ action: 'move', direction: 'down', cells: 4 }, { action: 'rotate' }, { action: 'hardDrop' }, { action: 'riseBoard' }],
    [{ action: 'mirrorBoard' }, { action: 'swapPiece', piece: 'I' }, { action: 'forceNext', piece: 'random' }, { action: 'lockControls', ms: 500 }],
    [{ action: 'reverseControls', ms: 4000 }, { action: 'hideNext', ms: 500 }, { action: 'addBlocks', count: 6 }, { action: 'removeBlocks', count: 6 }],
    [{ action: 'clearRows', count: 3 }],
  ];
  const overlays = ['blackout', 'fog', 'spotlight'] as const;
  const mod = specMod('all', spec({ effects: groups.map((onStart, i) => effect({ name: `Group ${i}`, onStart,
    durationMs: 2000, overlay: overlays[i % 3], every: { ms: 500, actions: [{ action: 'addBlocks', count: 2 }] } })) }));
  assert.deepEqual(checkModPack(mod), []);
});

test('the compiled level offers exactly the listed effects', () => {
  const [level] = compileLevelSpec(haunted).levels!;
  assert.deepEqual(level.effects, ['locked-controls', 'color-blind', 'fx-1-power-cut', 'fx-2-poltergeist']);
  assert.ok(!officialEffectIds().includes('space-invader'));
});

test('actions change the board as described', () => {
  const floor = (game: GameSimulation) => { game.grid[ROWS - 1][0] = '#ffffff'; };
  assert.equal(trigger([{ action: 'mirrorBoard' }], floor).grid[ROWS - 1][COLS - 1], '#ffffff');
  assert.equal(trigger([{ action: 'clearRows', count: 1 }], floor).grid[ROWS - 1][0], null);
  const blocks = (game: GameSimulation) => game.grid.flat().filter(Boolean).length;
  assert.equal(blocks(trigger([{ action: 'addBlocks', count: 3 }])), 3);
  assert.equal(blocks(trigger([{ action: 'removeBlocks', count: 6 }], floor)), 0);
});

test('every repeats on schedule and onEnd runs once', () => {
  const mod = specMod('test', spec({ effects: [effect({ durationMs: 2000,
    every: { ms: 500, actions: [{ action: 'addBlocks', count: 1 }] }, onEnd: [{ action: 'addBlocks', count: 1 }] })] }));
  const game = new GameSimulation(SEED, 'softcore', resolveContent(mod));
  game.triggerEffect('fx-1-probe');
  for (let tick = 0; tick < 110; tick++) game.step();
  assert.equal(game.activeEffects().length, 0);
  assert.equal(game.grid.flat().filter(cell => cell === '#777777').length, 5);
});

test('untrusted input is rejected with reasons', () => {
  for (const input of [null, [], 'level', 42]) assert.match(errorsOf(input), /must be an object/);
  const bad = (extra: object, expected: RegExp) => assert.match(errorsOf({ ...spec({ officialEffects: ['quake'] }), ...extra }), expected);
  bad({ code: 'alert(1)' }, /unknown field "code"/);
  bad({ speed: 1 }, /speed/);
  bad({ chaosInterval: NaN }, /chaosInterval/);
  bad({ backgroundColor: 'red' }, /#rrggbb/);
  bad({ officialEffects: ['space-invader'] }, /must be one of/);
  bad({ officialEffects: [] }, /at least one effect/);
  bad({ effects: Array(5).fill(effect({})) }, /at most 4/);
  const one = (extra: object, expected: RegExp) => bad({ effects: [{ ...effect({ onStart: [{ action: 'rotate' }] }), ...extra }] }, expected);
  one({ start: 'x' }, /unknown field "start"/);
  one({ name: 'Quake' }, /already taken/);
  one({ onStart: [{ action: 'constructor' }] }, /unknown action/);
  one({ onStart: [{ action: 'rotate', ms: 1 }] }, /unknown field "ms"/);
  one({ onStart: [{ action: 'lockControls', ms: 60000 }] }, /ms/);
  one({ onStart: Array(5).fill({ action: 'rotate' }) }, /at most 4/);
  one({ onStart: [] }, /does nothing/);
  one({ overlay: 'blackout' }, /need durationMs/);
  one({ durationMs: 8000, gravityScale: 0.01 }, /gravityScale/);
  one({ durationMs: 1000, every: { ms: 500, actions: [{ action: 'hardDrop' }] } }, /cannot go inside every/);
  bad({ chaosInterval: 3000, effects: [effect({ durationMs: 3000, overlay: 'fog' })] }, /before chaosInterval/);
  assert.throws(() => specMod('test', {}), /invalid level spec/);
});

test('accented effect names still give plain ids', () => {
  const parsed = parseLevelSpec({ ...haunted, effects: [{ ...haunted.effects[0], name: 'Apagón' }] });
  assert.ok(parsed.ok);
  assert.ok(compileLevelSpec(parsed.spec).levels![0].effects.includes('fx-1-apagon'));
});
