/** Content contract for levels and chaos effects. Official rules use OFFICIAL_CONTENT;
 * mod packs (see mods/AGENTS.md) are resolved into the same shape on the client. */
import { LEVELS, HARDCORE_LEVEL } from './levels.ts';
import { effectId, ChaosEngine } from './chaos.ts';
import type { CellColor, GameState, LevelDef, TetrominoType } from './types.ts';

/** Everything a mod effect may do to a running game. */
export interface ModApi extends GameState {
  readonly cols: number;
  readonly rows: number;
  /** Seeded generator. The only source of randomness an effect may use. */
  random(): number;
  /** Placed blocks only; `undefined` when out of bounds. */
  getCell(row: number, col: number): CellColor | undefined;
  /** Color is `#rrggbb` or null. Returns false out of bounds or over the falling piece. */
  setCell(row: number, col: number, color: CellColor): boolean;
  /** Copy of the falling piece; `cells` are absolute [row, col] pairs. */
  getPiece(): { type: TetrominoType; color: string; row: number; col: number; cells: [number, number][] } | null;
  /** Turn the falling piece into another type. False if it does not fit. */
  swapPiece(type: TetrominoType): boolean;
}

/** Per-effect, per-game scratch space. Module variables would leak between games. */
export type EffectMemory = Record<string, unknown>;

// Resolves to CanvasRenderingContext2D in the browser without requiring DOM types on the server.
export type DrawContext = typeof globalThis extends { CanvasRenderingContext2D: { prototype: infer C } } ? C : unknown;

export interface DrawView {
  /** The canvas origin is the board's top-left corner and drawing is clipped to the board. */
  width: number;
  height: number;
  cellSize: number;
  elapsedMs: number;
  remainingMs: number;
  memory: Readonly<EffectMemory>;
  piece: ReturnType<ModApi['getPiece']>;
}

export interface ModEffect {
  /** Unique kebab-case id, used by level `effects` and `onEnter`. */
  id: string;
  /** Shown in the side panel when it triggers. */
  name: string;
  description: string;
  /** First level whose random pool includes it (default 1). */
  unlockLevel?: number;
  /** Omit for an instant effect. `Infinity` lasts until the game ends (or the level, via `onEnter`). */
  durationMs?: number;
  /** While active, multiplies the gravity interval: below 1 is faster, above 1 slower. */
  gravityScale?: number;
  /** Runs when triggered. Re-triggering a running effect only restarts its timer. */
  start?(api: ModApi, memory: EffectMemory): void;
  /** Runs every 20ms while active. */
  tick?(api: ModApi, memory: EffectMemory, elapsedMs: number): void;
  end?(api: ModApi, memory: EffectMemory): void;
  /** Visual only, every frame while active. Must not change game state or memory. */
  draw?(ctx: DrawContext, view: DrawView): void;
}

export interface ModPack {
  /** Must match the folder name under mods/. */
  id: string;
  name: string;
  /** Replaces the whole campaign. Omit to keep the official levels. */
  levels?: LevelDef[];
  /** Replaces the hardcore level (its `level` stays 11). */
  hardcore?: LevelDef;
  effects?: ModEffect[];
  /** Set false to remove the official chaos effects from the pool (default true). */
  builtinEffects?: boolean;
}

export interface GameContent {
  levels: LevelDef[];
  hardcore: LevelDef;
  effects: ModEffect[];
  builtinEffects: boolean;
}

export interface ActiveEffect {
  readonly effect: ModEffect;
  readonly memory: EffectMemory;
  elapsedMs: number;
  remainingMs: number;
  levelBound: boolean;
}

export const OFFICIAL_CONTENT: GameContent = {
  levels: LEVELS, hardcore: HARDCORE_LEVEL, effects: [], builtinEffects: true,
};

export function resolveContent(pack: ModPack | null): GameContent {
  if (!pack) return OFFICIAL_CONTENT;
  return {
    levels: pack.levels ?? LEVELS,
    hardcore: pack.hardcore ?? HARDCORE_LEVEL,
    effects: pack.effects ?? [],
    builtinEffects: pack.builtinEffects ?? true,
  };
}

export function builtinEffectIds(): string[] {
  const unused = {} as GameState;
  return new ChaosEngine(1, unused, 'hardcore', () => 0).ids();
}

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// The 140px side panel cannot fit a longer name.
const MAX_EFFECT_NAME = 20;

/** Static checks. An empty array means the pack is well formed. */
export function validateModPack(pack: ModPack): string[] {
  const errors: string[] = [];
  const check = (ok: boolean, message: string) => { if (!ok) errors.push(message); };
  const number = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min;

  check(ID.test(pack.id ?? ''), `pack id "${pack.id}" must be kebab-case`);
  check(!!pack.name?.trim(), 'pack name is required');

  const builtins = builtinEffectIds();
  const custom = new Set<string>();
  for (const effect of pack.effects ?? []) {
    const at = `effect "${effect.id}"`;
    check(ID.test(effect.id ?? ''), `${at}: id must be kebab-case`);
    check(!custom.has(effect.id) && !builtins.includes(effect.id), `${at}: id is already taken`);
    custom.add(effect.id);
    check(!!effect.name?.trim() && effect.name.length <= MAX_EFFECT_NAME, `${at}: name needs 1-${MAX_EFFECT_NAME} characters`);
    check(!builtins.includes(effectId(effect.name ?? '')), `${at}: name copies an official effect`);
    check(!!effect.description?.trim(), `${at}: description is required`);
    check(effect.unlockLevel === undefined || (Number.isInteger(effect.unlockLevel) && effect.unlockLevel >= 1), `${at}: unlockLevel must be a positive integer`);
    const timed = effect.durationMs !== undefined;
    check(!timed || effect.durationMs === Infinity || number(effect.durationMs, 20), `${at}: durationMs must be at least 20`);
    check(timed || !(effect.tick || effect.end || effect.draw || effect.gravityScale !== undefined), `${at}: tick, end, draw and gravityScale need durationMs`);
    check(effect.gravityScale === undefined || (number(effect.gravityScale, 0.05) && effect.gravityScale <= 20), `${at}: gravityScale must be between 0.05 and 20`);
    check(!!(effect.start || effect.tick || effect.end || effect.draw || effect.gravityScale !== undefined), `${at}: does nothing`);
  }

  const known = new Set([...custom, ...(pack.builtinEffects === false ? [] : builtins)]);
  const level = (def: LevelDef, expected: number, at: string) => {
    check(def.level === expected, `${at}: level must be ${expected}`);
    check(number(def.speed, 20), `${at}: speed (gravity ms) must be at least 20`);
    check(number(def.chaosInterval, 500), `${at}: chaosInterval must be at least 500ms`);
    check(number(def.scoreMultiplier, 1) && Number.isInteger(def.scoreMultiplier), `${at}: scoreMultiplier must be a positive integer`);
    check(/^#[0-9a-fA-F]{6}$/.test(def.backgroundColor ?? ''), `${at}: backgroundColor must be #rrggbb`);
    check(def.maxScore === Infinity || number(def.maxScore, 1), `${at}: maxScore must be positive or Infinity`);
    for (const id of [...(def.effects ?? []), ...(def.onEnter ?? [])]) check(known.has(id), `${at}: unknown effect "${id}"`);
  };
  if (pack.levels) {
    check(pack.levels.length > 0, 'levels cannot be empty');
    pack.levels.forEach((def, index) => level(def, index + 1, `level ${index + 1}`));
  } else {
    check(pack.hardcore !== undefined || custom.size > 0, 'pack changes nothing: add levels or effects');
  }
  if (pack.hardcore) level(pack.hardcore, HARDCORE_LEVEL.level, 'hardcore');
  return errors;
}
