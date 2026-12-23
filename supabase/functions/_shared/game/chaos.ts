import type { GameState, ChaosEffect, TetrominoType } from './types.ts';

export function effectId(name: string): string {
  return name.toLowerCase().replace(/ /g, '-');
}

interface LeveledEffect {
  id: string;
  minLevel: number;
  effect: ChaosEffect;
}

/**
 * ChaosEngine is the core sabotage system.
 * It applies random chaos effects to the active piece at timed intervals.
 * The effect pool grows with the level: 3 effects at level 1, one new effect per
 * level afterwards (12 effects total at level 10).
 */
export class ChaosEngine {
  private effects: LeveledEffect[] = [];
  private gameState: GameState;
  private level: number;
  private mode: 'softcore' | 'hardcore';

  private readonly random: () => number;

  constructor(level: number, gameState: GameState, mode: 'softcore' | 'hardcore', random: () => number) {
    this.random = random;
    this.level = level;
    this.gameState = gameState;
    this.mode = mode;
    this.registerDefaultEffects();
  }

  setLevel(level: number): void {
    this.level = level;
  }

  setMode(mode: 'softcore' | 'hardcore'): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'hardcore') {
      if (!this.effects.some(e => e.effect instanceof SpaceInvaderEffect)) {
        this.effects.push(leveled(1, new SpaceInvaderEffect()));
      }
    } else {
      this.effects = this.effects.filter(e => !(e.effect instanceof SpaceInvaderEffect));
    }
  }

  /**
   * Register additional effects at runtime for extensibility.
   */
  registerEffect(effect: ChaosEffect, minLevel = 1, id = effectId(effect.name)): void {
    this.effects.push({ id, minLevel, effect });
  }

  removeAll(): void {
    this.effects = [];
  }

  find(id: string): ChaosEffect | undefined {
    return this.effects.find(e => e.id === id)?.effect;
  }

  ids(): string[] {
    return this.effects.map(e => e.id);
  }

  /**
   * Pick and execute a random chaos effect from the currently-available pool.
   * Returns the effect that was applied or null if no effects registered.
   */
  applyRandomEffect(pool?: readonly string[]): ChaosEffect | null {
    const available = this.effects.filter(e => pool ? pool.includes(e.id) : e.minLevel <= this.level);
    if (available.length === 0) return null;
    const picked = available[Math.floor(this.random() * available.length)];
    picked.effect.execute(this.gameState);
    return picked.effect;
  }

  private registerDefaultEffects(): void {
    this.effects = [
      leveled(1, new PanicDropEffect()),
      leveled(1, new LockedControlsEffect()),
      leveled(1, new MagneticDriftEffect(this.random)),
      leveled(2, new GreasedGripEffect()),
      leveled(3, new SlipperyFingersEffect()),
      leveled(4, new SpinningOutEffect()),
      leveled(5, new GravitySurgeEffect()),
      leveled(6, new ReversePolarityEffect()),
      leveled(7, new PhantomLockEffect()),
      leveled(8, new ColorBlindEffect()),
      leveled(9, new FamineEffect(this.random)),
      leveled(10, new QuakeEffect()),
    ];
    if (this.mode === 'hardcore') {
      this.effects.push(leveled(1, new SpaceInvaderEffect()));
    }
  }
}

function leveled(minLevel: number, effect: ChaosEffect): LeveledEffect {
  return { id: effectId(effect.name), minLevel, effect };
}

class GreasedGripEffect implements ChaosEffect {
  readonly name = 'Greased Grip';
  readonly description = 'Piece slips left!';
  execute(state: GameState): void {
    state.movePiece(0, -1);
  }
}

class SlipperyFingersEffect implements ChaosEffect {
  readonly name = 'Slippery Fingers';
  readonly description = 'Piece slides right!';
  execute(state: GameState): void {
    state.movePiece(0, 1);
  }
}

class SpinningOutEffect implements ChaosEffect {
  readonly name = 'Spinning Out';
  readonly description = 'Piece rotates!';
  execute(state: GameState): void {
    state.rotatePiece();
  }
}

class GravitySurgeEffect implements ChaosEffect {
  readonly name = 'Gravity Surge';
  readonly description = 'Piece accelerates down!';

  execute(state: GameState): void {
    const intensity = Math.min(5, 1 + Math.floor(state.getLevel() / 2));
    for (let i = 0; i < intensity; i++) {
      if (!state.movePiece(1, 0)) break;
    }
  }
}

class LockedControlsEffect implements ChaosEffect {
  readonly name = 'Locked Controls';
  readonly description = 'Input locked!';

  execute(state: GameState): void {
    const duration = Math.min(3000, 1500 + state.getLevel() * 150);
    state.setIgnoreInput(duration);
  }
}

class ReversePolarityEffect implements ChaosEffect {
  readonly name = 'Reverse Polarity';
  readonly description = 'Controls reversed!';

  execute(state: GameState): void {
    const duration = Math.min(4000, 2000 + state.getLevel() * 200);
    state.setReverseInput(duration);
  }
}

class PanicDropEffect implements ChaosEffect {
  readonly name = 'Panic Drop';
  readonly description = 'Piece drops to bottom!';
  execute(state: GameState): void {
    state.panicDrop();
  }
}

class MagneticDriftEffect implements ChaosEffect {
  private readonly random: () => number;
  constructor(random: () => number) { this.random = random; }
  readonly name = 'Magnetic Drift';
  readonly description = 'Piece drifts sideways!';
  execute(state: GameState): void {
    const direction = this.random() > 0.5 ? -1 : 1;
    state.movePiece(0, direction);
  }
}

const PIECE_TYPES: TetrominoType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

class PhantomLockEffect implements ChaosEffect {
  readonly name = 'Phantom Lock';
  readonly description = 'A phantom block appears on the board!';
  execute(state: GameState): void {
    state.lockPhantomCell();
  }
}

class ColorBlindEffect implements ChaosEffect {
  readonly name = 'Color Blind';
  readonly description = 'Next piece hidden from view!';
  execute(state: GameState): void {
    state.setNextPieceHidden(3000);
  }
}

class FamineEffect implements ChaosEffect {
  private readonly random: () => number;
  constructor(random: () => number) { this.random = random; }
  readonly name = 'Famine';
  readonly description = 'The same piece type repeats!';
  execute(state: GameState): void {
    const t = PIECE_TYPES[Math.floor(this.random() * PIECE_TYPES.length)];
    state.forceNextPieceType(t);
  }
}

class QuakeEffect implements ChaosEffect {
  readonly name = 'Quake';
  readonly description = 'The board shifts up!';
  execute(state: GameState): void {
    state.shiftBoardUp();
  }
}

class SpaceInvaderEffect implements ChaosEffect {
  readonly name = 'Space Invader';
  readonly description = 'An invader appears and shoots at your board!';
  execute(state: GameState): void {
    state.spawnSpaceInvader();
  }
}
