import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { checkModPack } from '../supabase/functions/_shared/game/check.ts';
import template from '../mods/_template/index.ts';
import example from '../mods/example/index.ts';
import { resolveContent, validateModPack } from '../supabase/functions/_shared/game/content.ts';
import type { ModEffect, ModPack } from '../supabase/functions/_shared/game/content.ts';
import { GameSimulation } from '../supabase/functions/_shared/game/simulation.ts';
import { INPUT } from '../supabase/functions/_shared/game/protocol.ts';
import { COLS, ROWS } from '../supabase/functions/_shared/game/types.ts';
import { RankingService } from '../src/engine/services/RankingService.ts';
import { SEED } from './fixtures/replays.ts';

const effect = (extra: Partial<ModEffect>): ModEffect => ({ id: 'probe', name: 'Probe', description: 'Probe', start: () => {}, ...extra });
const pack = (extra: Partial<ModPack>): ModPack => ({ id: 'test', name: 'Test', effects: [effect({})], ...extra });
const game = (mod: ModPack) => new GameSimulation(SEED, 'softcore', resolveContent(mod));

test('every mod folder and the template pass the harness', async () => {
  const root = new URL('../mods/', import.meta.url);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const { default: mod } = await import(new URL(`${entry.name}/index.ts`, root).href) as { default: ModPack };
    assert.equal(mod.id, entry.name);
    assert.deepEqual(checkModPack(mod), [], entry.name);
  }
  assert.deepEqual(checkModPack({ ...template, id: 'from-template' }), []);
});

test('validation explains broken packs', () => {
  const errors = validateModPack(pack({
    effects: [effect({ id: 'quake' }), effect({ tick: () => {} })],
    levels: [{ level: 2, speed: 0, chaosInterval: 0, scoreMultiplier: 0, backgroundColor: 'red', maxScore: 0, effects: ['nope'] }],
  })).join('\n');
  for (const expected of ['already taken', 'need durationMs', 'level must be 1', 'speed', 'chaosInterval',
    'scoreMultiplier', 'backgroundColor', 'maxScore', 'unknown effect "nope"']) assert.match(errors, new RegExp(expected));
});

test('harness rejects ambient randomness, hidden state and crashes', () => {
  let leaked = 0;
  const failing = (start: ModEffect['start']) => checkModPack(pack({ effects: [effect({ start })] })).join('\n');
  assert.match(failing(() => { Math.random(); }), /Math\.random is not allowed/);
  assert.match(failing(api => { api.setCell(ROWS - 1, leaked++ % COLS, '#ffffff'); }), /not deterministic/);
  assert.match(failing(() => { throw new Error('boom'); }), /boom/);
});

test('timed effects run start, tick and end once, restart their timer, and scale gravity', () => {
  const log: string[] = [];
  const slow = effect({ durationMs: 60, gravityScale: 20, start: () => log.push('start'),
    tick: () => log.push('tick'), end: () => log.push('end') });
  const run = game(pack({ effects: [slow] }));
  run.triggerEffect('probe');
  run.step();
  run.triggerEffect('probe');
  for (let i = 0; i < 4; i++) run.step();
  assert.deepEqual(log, ['start', 'tick', 'tick', 'tick', 'tick', 'end']);
  assert.equal(run.activeEffects().length, 0);
});

test('custom campaigns advance, run onEnter and end level-bound effects', () => {
  const level = { speed: 700, chaosInterval: 5000, scoreMultiplier: 1, backgroundColor: '#000000' };
  const log: string[] = [];
  const run = game(pack({
    effects: [effect({ durationMs: Infinity, start: () => log.push('enter'), end: () => log.push('leave') })],
    levels: [{ ...level, level: 1, maxScore: 1, onEnter: ['probe'] }, { ...level, level: 2, maxScore: Infinity }],
  }));
  run.step([INPUT.hardDrop]);
  assert.equal(run.levels.getLevel(), 2);
  assert.deepEqual(log, ['enter', 'leave']);
});

test('the mod api cannot bury the falling piece and only hands out copies', () => {
  const run = game(pack({ effects: [effect({ start(api) {
    const piece = api.getPiece()!;
    const [row, col] = piece.cells[0];
    assert.equal(api.setCell(row, col, '#ffffff'), false);
    assert.equal(api.setCell(-1, 0, '#ffffff'), false);
    assert.throws(() => api.setCell(ROWS - 1, 0, 'red'), /invalid_color/);
    piece.cells[0][0] = 99;
    assert.equal(api.getPiece()!.cells[0][0], row);
    assert.equal(api.swapPiece('O'), true);
  } })] }));
  run.triggerEffect('probe');
  assert.equal(run.currentPiece!.type, 'O');
});

test('level pools and builtinEffects control which effects exist', () => {
  assert.deepEqual(game(pack({ builtinEffects: false })).effectIds(), ['probe']);
  assert.ok(game(example).effectIds().includes('quake'));
});

test('modded scores live in their own table and may exceed level 10', () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  } });
  const modded = new RankingService({ id: 'long', maxLevel: 15 });
  assert.equal(modded.addEntry({ playerName: 'A', score: 1, level: 15, date: 'today' }), true);
  assert.equal(modded.getRanking().length, 1);
  assert.equal(new RankingService().getRanking().length, 0);
  assert.equal(new RankingService().addEntry({ playerName: 'A', score: 1, level: 15, date: 'today' }), false);
});
