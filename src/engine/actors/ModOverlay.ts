import * as ex from 'excalibur';
import { BOARD_X, BOARD_Y, BOARD_WIDTH, BOARD_HEIGHT, CELL_SIZE } from '../../types';
import type { GameSimulation } from '../../../supabase/functions/_shared/game/simulation.ts';

/** Draws the visual layer of running mod effects over the board. Read-only. */
export class ModOverlayActor extends ex.Actor {
  private readonly state: () => GameSimulation | null;

  constructor(state: () => GameSimulation | null) {
    super({ x: BOARD_X, y: BOARD_Y, width: BOARD_WIDTH, height: BOARD_HEIGHT, anchor: ex.Vector.Zero, z: 4 });
    this.state = state;
  }

  onInitialize(): void {
    this.graphics.use(new ex.Canvas({ cache: false, width: BOARD_WIDTH, height: BOARD_HEIGHT, draw: ctx => this.draw(ctx) }));
  }

  private draw(ctx: CanvasRenderingContext2D): void {
    ctx.clearRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
    const simulation = this.state();
    if (!simulation) return;
    const p = simulation.currentPiece;
    const piece = p && { type: p.type, color: p.color, row: p.row, col: p.col,
      cells: p.shape.flatMap((row, r) => row.flatMap((cell, c): [number, number][] => cell ? [[p.row + r, p.col + c]] : [])) };
    for (const { effect, memory, elapsedMs, remainingMs } of simulation.activeEffects()) {
      if (!effect.draw) continue;
      ctx.save();
      effect.draw(ctx, { width: BOARD_WIDTH, height: BOARD_HEIGHT, cellSize: CELL_SIZE, elapsedMs, remainingMs, memory, piece });
      ctx.restore();
    }
  }
}
