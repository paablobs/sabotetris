// A simple player, used to reject levels nobody could play. Pure and deterministic.
import { resolveContent } from './content.ts';
import { isValidPosition, rotateMatrix } from './helpers.ts';
import { INPUT, TICK_MS } from './protocol.ts';
import type { InputAction } from './protocol.ts';
import { GameSimulation } from './simulation.ts';
import { compileLevelSpec } from './spec.ts';
import type { LevelSpec } from './spec.ts';
import { COLS, ROWS } from './types.ts';
import type { Grid } from './types.ts';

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

/** One input every 200ms, roughly a focused human. */
const BOT_TICKS_PER_ACTION = 10;
export const MIN_SURVIVAL_SECONDS = 30;
const SEEDS = ['1', '2', '3'];

function play(content: ReturnType<typeof resolveContent>, seed: string, seconds: number): number {
  const game = new GameSimulation(seed.repeat(32), 'softcore', content);
  const limit = seconds * 1000 / TICK_MS;
  while (!game.gameOver && game.ticks < limit) {
    const action = game.ticks % BOT_TICKS_PER_ACTION === 0 ? botAction(game) : null;
    game.step(action === null ? [] : [action]);
  }
  return game.ticks * TICK_MS / 1000;
}

/** Median seconds the bot survives over three seeds, up to `limit`.
 * It ignores what overlays and hidden previews do to a person, so it flags
 * levels that are too hard; surviving does not prove a level is fair. */
export function survivalSeconds(spec: LevelSpec, limit = MIN_SURVIVAL_SECONDS): number {
  const content = resolveContent(compileLevelSpec(spec));
  return SEEDS.map(seed => play(content, seed, limit)).sort((a, b) => a - b)[1];
}

export function playabilityErrors(spec: LevelSpec): string[] {
  const survival = survivalSeconds(spec);
  return survival < MIN_SURVIVAL_SECONDS
    ? [`too hard: a test player lasted ${Math.round(survival)}s of ${MIN_SURVIVAL_SECONDS}s; raise speed or chaosInterval, or use gentler effects`]
    : [];
}
