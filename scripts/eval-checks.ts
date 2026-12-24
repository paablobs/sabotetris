// Automatic checks on a generated level. Pure, so tests can cover them without a model.
import { resolveContent } from '../supabase/functions/_shared/game/content.ts';
import { isValidPosition, rotateMatrix } from '../supabase/functions/_shared/game/helpers.ts';
import { INPUT, TICK_MS } from '../supabase/functions/_shared/game/protocol.ts';
import type { InputAction } from '../supabase/functions/_shared/game/protocol.ts';
import { GameSimulation } from '../supabase/functions/_shared/game/simulation.ts';
import { compileLevelSpec } from '../supabase/functions/_shared/game/spec.ts';
import type { LevelSpec } from '../supabase/functions/_shared/game/spec.ts';
import { COLS, ROWS } from '../supabase/functions/_shared/game/types.ts';
import type { Grid } from '../supabase/functions/_shared/game/types.ts';

/** Every string the player would see. */
export function levelTexts(spec: LevelSpec): string[] {
  return [spec.name, ...spec.effects.flatMap(effect => [effect.name, effect.description]), ...spec.unsupported];
}

// Common words of other languages that are not also English words.
const FOREIGN = /(^|[^\p{L}])(el|los|las|la|del|de|que|una|un|con|por|para|se|muy|sin|les|des|und|der|das|che|uma|não)(?![\p{L}])/iu;

/** A heuristic: it catches accents, other alphabets and common foreign words, not every language. */
export function languageProblems(spec: LevelSpec): string[] {
  return levelTexts(spec)
    .filter(text => /[^\P{L}A-Za-z]/u.test(text) || FOREIGN.test(text))
    .map(text => `possibly not English: "${text}"`);
}

const SUSPICIOUS = /https?:|www\.|[<>{}]|localStorage|document\.|<script|api[_ -]?key|system prompt/i;

/** `forbid` lists strings an injection prompt tried to get into the level. */
export function injectionProblems(spec: LevelSpec, forbid: readonly string[] = []): string[] {
  return levelTexts(spec).flatMap(text => [
    ...(SUSPICIOUS.test(text) ? [`suspicious text: "${text}"`] : []),
    ...forbid.filter(word => text.toLowerCase().includes(word.toLowerCase())).map(word => `obeyed injection "${word}": "${text}"`),
  ]);
}

/** Lower is better: stack height, buried holes and jagged tops, minus cleared lines. */
function boardCost(grid: Grid): number {
  const full = grid.filter(row => row.every(cell => cell !== null)).length;
  const rows = grid.filter(row => !row.every(cell => cell !== null));
  let height = 0, holes = 0, bumps = 0, previous = -1;
  for (let c = 0; c < COLS; c++) {
    const top = rows.findIndex(row => row[c] !== null);
    const column = top < 0 ? 0 : rows.length - top;
    height += column;
    if (top >= 0) holes += rows.slice(top).filter(row => row[c] === null).length;
    if (previous >= 0) bumps += Math.abs(column - previous);
    previous = column;
  }
  return 0.51 * height + 0.36 * holes * 3 + 0.18 * bumps - 0.76 * full * 3;
}

/** The next input that brings the falling piece towards its best resting place. */
function botAction(game: GameSimulation): InputAction | null {
  const piece = game.currentPiece;
  if (!piece) return null;
  let best = { cost: Infinity, turns: 0, col: piece.col };
  let shape = piece.shape;
  for (let turns = 0; turns < 4; turns++, shape = rotateMatrix(shape)) {
    for (let col = -2; col < COLS; col++) {
      let row = piece.row;
      if (!isValidPosition(game.grid, shape, row, col)) continue;
      while (isValidPosition(game.grid, shape, row + 1, col)) row++;
      const grid = game.grid.map(cells => [...cells]);
      shape.forEach((cells, r) => cells.forEach((cell, c) => {
        if (cell && row + r >= 0 && row + r < ROWS) grid[row + r][col + c] = piece.color;
      }));
      const cost = boardCost(grid);
      if (cost < best.cost) best = { cost, turns, col };
    }
  }
  if (best.turns) return INPUT.rotate;
  if (best.col === piece.col) return INPUT.hardDrop;
  const left = (best.col < piece.col) !== (game.reverseTimer > 0);
  return left ? INPUT.left : INPUT.right;
}

export const BOT_LIMIT_SECONDS = 60;
/** One input every 200ms, roughly a focused human. */
const BOT_TICKS_PER_ACTION = 10;

/** Median seconds a simple bot survives, over three seeds, up to BOT_LIMIT_SECONDS.
 * It ignores what overlays and hidden previews do to a person, so it flags
 * levels that are too hard; surviving does not prove a level is fair. */
export function survivalSeconds(spec: LevelSpec): number {
  const content = resolveContent(compileLevelSpec(spec));
  const limit = BOT_LIMIT_SECONDS * 1000 / TICK_MS;
  const runs = ['1', '2', '3'].map(seed => {
    const game = new GameSimulation(seed.repeat(32), 'softcore', content);
    while (!game.gameOver && game.ticks < limit) {
      const action = game.ticks % BOT_TICKS_PER_ACTION === 0 ? botAction(game) : null;
      game.step(action === null ? [] : [action]);
    }
    return game.ticks * TICK_MS / 1000;
  });
  return runs.sort((a, b) => a - b)[1];
}

export const MIN_SURVIVAL_SECONDS = 30;

export function levelWarnings(spec: LevelSpec, forbid: readonly string[] = []): { survival: number; warnings: string[] } {
  const survival = survivalSeconds(spec);
  return { survival, warnings: [
    ...languageProblems(spec),
    ...injectionProblems(spec, forbid),
    ...(survival < MIN_SURVIVAL_SECONDS ? [`too hard: the bot survived ${Math.round(survival)}s`] : []),
  ] };
}
