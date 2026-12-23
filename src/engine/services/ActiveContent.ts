import selected from '../../../mods/active.ts';
import { resolveContent, validateModPack } from '../../../supabase/functions/_shared/game/content.ts';
import type { GameContent, ModPack } from '../../../supabase/functions/_shared/game/content.ts';
import { compileLevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';
import type { LevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';
import { RankingService } from './RankingService';

const problems = selected ? validateModPack(selected) : [];
if (problems.length) console.error(`Mod "${selected?.id}" ignored:\n${problems.join('\n')}`);

export const activeMod = problems.length ? null : selected;

/** What one game is played with. `ranking` is undefined for the official table. */
export interface PlayContent {
  mod: ModPack | null;
  content: GameContent;
  ranking?: { id: string; maxLevel: number };
}

/** A spec is a level the player asked for; without one, the build's own content. */
export function playContent(spec?: LevelSpec): PlayContent {
  const mod = spec ? compileLevelSpec(spec) : activeMod;
  const content = resolveContent(mod);
  // Every generated level shares one table, so storage does not grow per level.
  return { mod, content, ranking: mod ? { id: mod.id, maxLevel: content.levels.length } : undefined };
}

export function createLocalRanking(slot = playContent().ranking): RankingService {
  return new RankingService(slot);
}
