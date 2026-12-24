/** LevelSpec: a level described as data. It is the only thing a generator may produce;
 * this interpreter turns it into an ordinary mod pack, so no foreign code ever runs.
 * Limits are deliberately stricter than the harness ones: a spec must be playable. */
import { builtinEffectIds, validateModPack } from './content.ts';
import type { DrawContext, DrawView, ModApi, ModEffect, ModPack } from './content.ts';
import { effectId } from './chaos.ts';
import { PIECE_TYPES } from './pieces.ts';
import type { TetrominoType } from './types.ts';

type PieceChoice = TetrominoType | 'random';
export type ActionSpec =
  | { action: 'move'; direction: 'left' | 'right' | 'down' | 'random'; cells: number }
  | { action: 'rotate' | 'hardDrop' | 'riseBoard' | 'mirrorBoard' }
  | { action: 'swapPiece' | 'forceNext'; piece: PieceChoice }
  | { action: 'lockControls' | 'reverseControls' | 'hideNext'; ms: number }
  | { action: 'addBlocks' | 'removeBlocks' | 'clearRows'; count: number };
export type OverlayKind = 'blackout' | 'fog' | 'spotlight';

export interface EffectSpec {
  name: string;
  description: string;
  /** null for an instant effect. */
  durationMs: number | null;
  /** 1 leaves gravity alone; below 1 is faster. */
  gravityScale: number;
  onStart: ActionSpec[];
  every: { ms: number; actions: ActionSpec[] } | null;
  onEnd: ActionSpec[];
  overlay: OverlayKind | null;
}

export interface LevelSpec {
  name: string;
  speed: number;
  chaosInterval: number;
  backgroundColor: string;
  officialEffects: string[];
  effects: EffectSpec[];
  /** Parts of the request the vocabulary cannot express, to tell the player. */
  unsupported: string[];
}

export type ParsedSpec = { ok: true; spec: LevelSpec } | { ok: false; errors: string[] };

const MAX_EFFECTS = 4;
const MAX_ACTIONS = 4;
/** Safe to repeat many times in a row. Drops, rises and control locks are not. */
const REPEATABLE: ActionSpec['action'][] = ['move', 'rotate', 'swapPiece', 'forceNext', 'mirrorBoard', 'addBlocks', 'removeBlocks'];

export function officialEffectIds(): string[] {
  // Space Invader needs the hardcore presentation.
  return builtinEffectIds().filter(id => id !== 'space-invader');
}

/** Checks untrusted input field by field. Unknown keys are errors. */
export function parseLevelSpec(input: unknown): ParsedSpec {
  const errors: string[] = [];
  const fail = (at: string, message: string) => { errors.push(`${at}: ${message}`); };
  const record = (value: unknown, at: string, keys: string[]): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail(at, 'must be an object');
      return {};
    }
    for (const key of Object.keys(value)) if (!keys.includes(key)) fail(at, `unknown field "${key}"`);
    return value as Record<string, unknown>;
  };
  const list = (value: unknown, at: string, max: number): unknown[] => {
    if (Array.isArray(value) && value.length <= max) return value;
    fail(at, `must be a list of at most ${max}`);
    return [];
  };
  const text = (value: unknown, at: string, max: number) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max) fail(at, `needs 1-${max} characters`);
  };
  const number = (value: unknown, at: string, min: number, max: number, integer = true) => {
    if (typeof value !== 'number' || !(value >= min && value <= max) || (integer && !Number.isInteger(value))) {
      fail(at, `must be ${integer ? 'an integer' : 'a number'} from ${min} to ${max}`);
    }
  };
  const oneOf = (value: unknown, at: string, options: readonly unknown[]) => {
    if (!options.includes(value)) fail(at, `must be one of ${options.join(', ')}`);
  };

  const action = (value: unknown, at: string, repeated: boolean) => {
    const name = (value as { action?: unknown } | null)?.action;
    const fields: Record<ActionSpec['action'], string[]> = {
      move: ['direction', 'cells'], rotate: [], hardDrop: [], riseBoard: [], mirrorBoard: [],
      swapPiece: ['piece'], forceNext: ['piece'], lockControls: ['ms'], reverseControls: ['ms'], hideNext: ['ms'],
      addBlocks: ['count'], removeBlocks: ['count'], clearRows: ['count'],
    };
    if (typeof name !== 'string' || !Object.hasOwn(fields, name)) return fail(at, `unknown action "${String(name)}"`);
    const kind = name as ActionSpec['action'];
    const a = record(value, at, ['action', ...fields[kind]]);
    if (repeated && !REPEATABLE.includes(kind)) fail(at, `"${kind}" cannot go inside every`);
    if (kind === 'move') {
      oneOf(a.direction, `${at}.direction`, ['left', 'right', 'down', 'random']);
      number(a.cells, `${at}.cells`, 1, 4);
    }
    if (kind === 'swapPiece' || kind === 'forceNext') oneOf(a.piece, `${at}.piece`, [...PIECE_TYPES, 'random']);
    if (kind === 'lockControls') number(a.ms, `${at}.ms`, 500, 1500);
    if (kind === 'reverseControls' || kind === 'hideNext') number(a.ms, `${at}.ms`, 500, 4000);
    if (kind === 'addBlocks') number(a.count, `${at}.count`, 1, repeated ? 2 : 6);
    if (kind === 'removeBlocks') number(a.count, `${at}.count`, 1, 6);
    if (kind === 'clearRows') number(a.count, `${at}.count`, 1, 3);
  };
  const actions = (value: unknown, at: string, repeated = false) => {
    const items = list(value, at, MAX_ACTIONS);
    items.forEach((item, index) => action(item, `${at}[${index}]`, repeated));
    return items.length;
  };

  const spec = record(input, 'spec', ['name', 'speed', 'chaosInterval', 'backgroundColor', 'officialEffects', 'effects', 'unsupported']);
  text(spec.name, 'name', 24);
  number(spec.speed, 'speed', 80, 1000);
  number(spec.chaosInterval, 'chaosInterval', 2000, 10000);
  if (typeof spec.backgroundColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(spec.backgroundColor)) {
    fail('backgroundColor', 'must be #rrggbb');
  }
  const official = list(spec.officialEffects, 'officialEffects', officialEffectIds().length);
  official.forEach((id, index) => oneOf(id, `officialEffects[${index}]`, officialEffectIds()));
  list(spec.unsupported, 'unsupported', 5).forEach((item, index) => text(item, `unsupported[${index}]`, 80));

  const effects = list(spec.effects, 'effects', MAX_EFFECTS);
  if (!effects.length && !official.length) fail('effects', 'the level needs at least one effect');
  const names = new Set<string>();
  effects.forEach((value, index) => {
    const at = `effects[${index}]`;
    const e = record(value, at, ['name', 'description', 'durationMs', 'gravityScale', 'onStart', 'every', 'onEnd', 'overlay']);
    text(e.name, `${at}.name`, 20);
    text(e.description, `${at}.description`, 60);
    if (typeof e.name === 'string') {
      const id = effectId(e.name);
      if (names.has(id) || officialEffectIds().includes(id)) fail(`${at}.name`, 'is already taken');
      names.add(id);
    }
    number(e.gravityScale, `${at}.gravityScale`, 0.5, 3, false);
    if (e.overlay !== null) oneOf(e.overlay, `${at}.overlay`, ['blackout', 'fog', 'spotlight']);
    const started = actions(e.onStart, `${at}.onStart`);
    const ended = actions(e.onEnd, `${at}.onEnd`);
    if (e.every !== null) {
      const every = record(e.every, `${at}.every`, ['ms', 'actions']);
      number(every.ms, `${at}.every.ms`, 500, 4000);
      if (!actions(every.actions, `${at}.every.actions`, true)) fail(`${at}.every.actions`, 'cannot be empty');
    }
    if (e.durationMs === null) {
      if (e.every !== null || ended || e.overlay !== null || e.gravityScale !== 1) {
        fail(at, 'every, onEnd, overlay and gravityScale need durationMs');
      }
      if (!started) fail(at, 'does nothing');
    } else {
      number(e.durationMs, `${at}.durationMs`, 500, 8000);
      // A gap before the next chaos roll, so re-triggering can never make it permanent.
      if (typeof e.durationMs === 'number' && typeof spec.chaosInterval === 'number' && e.durationMs > spec.chaosInterval - 500) {
        fail(`${at}.durationMs`, 'must end at least 500ms before chaosInterval');
      }
      if (!started && !ended && e.every === null && e.overlay === null && e.gravityScale === 1) fail(at, 'does nothing');
    }
  });

  return errors.length ? { ok: false, errors } : { ok: true, spec: input as LevelSpec };
}

function pick<T>(api: ModApi, items: readonly T[]): T {
  return items[Math.floor(api.random() * items.length)];
}

function cells(api: ModApi): [number, number][] {
  return Array.from({ length: api.rows * api.cols }, (_, i) => [Math.floor(i / api.cols), i % api.cols]);
}

function readBoard(api: ModApi): (string | null)[][] {
  return Array.from({ length: api.rows }, (_, r) => Array.from({ length: api.cols }, (_, c) => api.getCell(r, c) ?? null));
}

function writeBoard(api: ModApi, board: (string | null)[][]): void {
  for (const [r, c] of cells(api)) api.setCell(r, c, board[r][c]);
}

function run(api: ModApi, a: ActionSpec): void {
  switch (a.action) {
    case 'move': {
      const direction = a.direction === 'random' ? pick(api, ['left', 'right'] as const) : a.direction;
      for (let i = 0; i < a.cells; i++) {
        if (!api.movePiece(direction === 'down' ? 1 : 0, direction === 'left' ? -1 : direction === 'right' ? 1 : 0)) break;
      }
      break;
    }
    case 'rotate': api.rotatePiece(); break;
    case 'hardDrop': api.panicDrop(); break;
    case 'riseBoard': api.shiftBoardUp(); break;
    case 'swapPiece': api.swapPiece(a.piece === 'random' ? pick(api, PIECE_TYPES) : a.piece); break;
    case 'forceNext': api.forceNextPieceType(a.piece === 'random' ? pick(api, PIECE_TYPES) : a.piece); break;
    case 'lockControls': api.setIgnoreInput(a.ms); break;
    case 'reverseControls': api.setReverseInput(a.ms); break;
    case 'hideNext': api.setNextPieceHidden(a.ms); break;
    case 'mirrorBoard': writeBoard(api, readBoard(api).map(row => row.reverse())); break;
    case 'clearRows': {
      const kept = readBoard(api).slice(0, api.rows - a.count);
      writeBoard(api, [...Array.from({ length: a.count }, () => Array<string | null>(api.cols).fill(null)), ...kept]);
      break;
    }
    case 'addBlocks':
      for (let i = 0; i < a.count; i++) {
        const col = Math.floor(api.random() * api.cols);
        let row = 0;
        while (row < api.rows && api.getCell(row, col) === null) row++;
        api.setCell(row - 1, col, '#777777');
      }
      break;
    case 'removeBlocks':
      for (let i = 0; i < a.count; i++) {
        const filled = cells(api).filter(([r, c]) => api.getCell(r, c) !== null);
        if (!filled.length) break;
        const [r, c] = pick(api, filled);
        api.setCell(r, c, null);
      }
      break;
  }
}

function overlay(kind: OverlayKind): (ctx: DrawContext, view: DrawView) => void {
  return (context, view) => {
    // The server type-checks this file without DOM types and never calls it.
    const ctx = context as { fillStyle: string; fillRect(x: number, y: number, width: number, height: number): void };
    ctx.fillStyle = kind === 'fog' ? 'rgba(200, 210, 220, 0.4)' : kind === 'blackout' ? 'rgba(0, 0, 0, 0.93)' : '#000000';
    if (kind === 'fog') return ctx.fillRect(0, view.height / 2, view.width, view.height / 2);
    if (kind === 'blackout' || !view.piece) return ctx.fillRect(0, 0, view.width, view.height);
    // Spotlight: darken the four rectangles around the falling piece.
    const rows = view.piece.cells.map(([row]) => row);
    const cols = view.piece.cells.map(([, col]) => col);
    const top = Math.max(0, (Math.min(...rows) - 2) * view.cellSize);
    const bottom = Math.min(view.height, (Math.max(...rows) + 3) * view.cellSize);
    const left = Math.max(0, (Math.min(...cols) - 2) * view.cellSize);
    const right = Math.min(view.width, (Math.max(...cols) + 3) * view.cellSize);
    ctx.fillRect(0, 0, view.width, top);
    ctx.fillRect(0, bottom, view.width, view.height - bottom);
    ctx.fillRect(0, top, left, bottom - top);
    ctx.fillRect(right, top, view.width - right, bottom - top);
  };
}

function compileEffect(spec: EffectSpec, index: number): ModEffect {
  const slug = spec.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const effect: ModEffect = {
    id: `fx-${index + 1}${slug ? `-${slug}` : ''}`,
    name: spec.name,
    description: spec.description,
    start(api, memory) {
      memory.next = spec.every?.ms;
      spec.onStart.forEach(a => run(api, a));
    },
  };
  if (spec.durationMs === null) return effect;
  effect.durationMs = spec.durationMs;
  effect.gravityScale = spec.gravityScale;
  const every = spec.every;
  if (every) {
    effect.tick = (api, memory, elapsedMs) => {
      if (elapsedMs < (memory.next as number)) return;
      memory.next = (memory.next as number) + every.ms;
      every.actions.forEach(a => run(api, a));
    };
  }
  if (spec.onEnd.length) effect.end = api => spec.onEnd.forEach(a => run(api, a));
  if (spec.overlay) effect.draw = overlay(spec.overlay);
  return effect;
}

/** A parsed spec becomes a single endless level. */
export function compileLevelSpec(spec: LevelSpec, id = 'generated'): ModPack {
  const effects = spec.effects.map(compileEffect);
  return {
    id,
    name: spec.name,
    effects,
    levels: [{
      level: 1, name: spec.name, speed: spec.speed, chaosInterval: spec.chaosInterval, scoreMultiplier: 1,
      backgroundColor: spec.backgroundColor, maxScore: Infinity,
      effects: [...spec.officialEffects, ...effects.map(effect => effect.id)],
    }],
  };
}

/** Parse and compile in one step, for mods written as a spec. */
export function specMod(id: string, input: unknown): ModPack {
  const parsed = parseLevelSpec(input);
  if (!parsed.ok) throw new Error(`invalid level spec:\n${parsed.errors.join('\n')}`);
  const pack = compileLevelSpec(parsed.spec, id);
  const errors = validateModPack(pack);
  if (errors.length) throw new Error(errors.join('\n'));
  return pack;
}
