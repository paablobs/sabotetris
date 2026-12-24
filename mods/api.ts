/** Public surface for mod packs. Import from here, not from game internals. */
import type { ModPack } from '../supabase/functions/_shared/game/content.ts';

export type { ModPack, ModEffect, ModApi, EffectMemory, DrawView, DrawContext } from '../supabase/functions/_shared/game/content.ts';
export type { LevelDef, TetrominoType, CellColor } from '../supabase/functions/_shared/game/types.ts';
export { LEVELS as OFFICIAL_LEVELS } from '../supabase/functions/_shared/game/levels.ts';
export { PIECE_TYPES, TETROMINOES } from '../supabase/functions/_shared/game/pieces.ts';

export { specMod } from '../supabase/functions/_shared/game/spec.ts';
export type { LevelSpec, EffectSpec, ActionSpec, OverlayKind } from '../supabase/functions/_shared/game/spec.ts';

export function defineMod(pack: ModPack): ModPack {
  return pack;
}
