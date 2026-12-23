/** Automated verdict for a mod pack: static validation plus headless games that
 * force every effect, watch invariants and confirm determinism. */
import { resolveContent, validateModPack } from '../supabase/functions/_shared/game/content.ts';
import type { DrawContext, GameContent, ModPack } from '../supabase/functions/_shared/game/content.ts';
import { GameSimulation } from '../supabase/functions/_shared/game/simulation.ts';
import { seededRandom } from '../supabase/functions/_shared/game/random.ts';
import { INPUT } from '../supabase/functions/_shared/game/protocol.ts';
import type { GameMode, InputAction } from '../supabase/functions/_shared/game/protocol.ts';
import { COLS, ROWS, CELL_SIZE, BOARD_WIDTH, BOARD_HEIGHT } from '../supabase/functions/_shared/game/types.ts';

const SEEDS = ['0123456789abcdeffedcba9876543210', 'a1b2c3d4e5f60718293a4b5c6d7e8f90', '00000001000000020000000300000004'];
const TICKS = 1500; // 30 seconds of play.
const ACTIONS: InputAction[] = [INPUT.left, INPUT.right, INPUT.rotate, INPUT.hardDrop, INPUT.softStep];

/** Accepts any property read, call or assignment, so draw hooks run headless. */
function fakeContext(): DrawContext {
  const stub: unknown = new Proxy(function () {}, {
    get: (_target, key) => key === Symbol.toPrimitive ? () => 0 : stub,
    set: () => true,
    apply: () => stub,
  });
  return stub as DrawContext;
}

function assertHealthy(game: GameSimulation): void {
  const gridOk = game.grid.length === ROWS && game.grid.every(row => row.length === COLS &&
    row.every(cell => cell === null || typeof cell === 'string'));
  if (!gridOk) throw new Error('the board is corrupted');
  if (!Number.isFinite(game.score)) throw new Error('the score is not finite');
}

function draw(game: GameSimulation): void {
  const p = game.currentPiece;
  for (const running of game.activeEffects()) {
    running.effect.draw?.(fakeContext(), {
      width: BOARD_WIDTH, height: BOARD_HEIGHT, cellSize: CELL_SIZE,
      elapsedMs: running.elapsedMs, remainingMs: running.remainingMs, memory: running.memory,
      piece: p && { type: p.type, color: p.color, row: p.row, col: p.col, cells: [[p.row, p.col]] },
    });
  }
}

const snapshot = (game: GameSimulation) => JSON.stringify([game.grid, game.currentPiece, game.nextPieceType,
  game.score, game.ticks, game.gameOver, game.activeEffects().map(a => [a.effect.id, a.remainingMs])]);

function play(content: GameContent, seed: string, mode: GameMode, level: number, forced: string[]): string {
  const game = new GameSimulation(seed, mode, content);
  if (mode === 'softcore') game.jumpToLevel(level);
  const input = seededRandom(seed);
  for (let tick = 0; tick < TICKS && !game.gameOver; tick++) {
    if (forced.length && tick % 40 === 0) game.triggerEffect(forced[(tick / 40) % forced.length]);
    game.step(tick % 12 === 0 ? [ACTIONS[Math.floor(input() * ACTIONS.length)]] : []);
    assertHealthy(game);
    if (tick % 25 === 0) draw(game);
  }
  return snapshot(game);
}

/** Effects must get randomness from api.random() and time from tick(). */
function withoutAmbientInputs<T>(run: () => T): T {
  const random = Math.random;
  const now = Date.now;
  const perf = performance.now;
  const forbid = (name: string) => () => { throw new Error(`${name} is not allowed, use api.random() or elapsedMs`); };
  Math.random = forbid('Math.random');
  Date.now = forbid('Date.now');
  performance.now = forbid('performance.now');
  try { return run(); } finally {
    Math.random = random;
    Date.now = now;
    performance.now = perf;
  }
}

/** Returns human-readable problems; an empty array means the pack passed. */
export function checkModPack(pack: ModPack): string[] {
  const errors = validateModPack(pack);
  if (errors.length) return errors;
  const content = resolveContent(pack);
  const scenario = (label: string, run: () => void) => {
    try { withoutAmbientInputs(run); } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const twice = (seed: string, mode: GameMode, level: number, forced: string[]) => {
    if (play(content, seed, mode, level, forced) !== play(content, seed, mode, level, forced)) {
      throw new Error('not deterministic: keep state in `memory`, not in module variables');
    }
  };
  for (const effect of content.effects) {
    scenario(`effect "${effect.id}"`, () => {
      for (const seed of SEEDS) twice(seed, 'softcore', 1, [effect.id]);
    });
  }
  content.levels.forEach((_, index) => {
    scenario(`level ${index + 1}`, () => twice(SEEDS[index % SEEDS.length], 'softcore', index + 1, []));
  });
  scenario('hardcore', () => twice(SEEDS[0], 'hardcore', content.hardcore.level, []));
  return errors;
}
