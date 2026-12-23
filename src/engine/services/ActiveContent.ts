import selected from '../../../mods/active.ts';
import { resolveContent, validateModPack } from '../../../supabase/functions/_shared/game/content.ts';
import { RankingService } from './RankingService';

const problems = selected ? validateModPack(selected) : [];
if (problems.length) console.error(`Mod "${selected?.id}" ignored:\n${problems.join('\n')}`);

export const activeMod = problems.length ? null : selected;
export const activeContent = resolveContent(activeMod);

export function createLocalRanking(): RankingService {
  return new RankingService(activeMod ? { id: activeMod.id, maxLevel: activeContent.levels.length } : undefined);
}
