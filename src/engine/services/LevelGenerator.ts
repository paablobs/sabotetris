import { parseLevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';
import type { LevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';
import { onlineRanking, requestLevelSpec } from './OnlineRanking';

/** Off unless the build says the generate-level function is deployed. */
export const generatorEnabled = onlineRanking.configured && import.meta.env.VITE_LEVEL_GENERATOR === 'true';

const MESSAGES: Record<string, string> = {
  rate_limited: 'Too many requests. Try again later.',
  daily_limit: "Today's generation budget is used up. Try again tomorrow.",
  refused: 'That request cannot be turned into a level. Try another idea.',
  generation_failed: 'The level did not come out right. Try rewording it.',
};

export function generatorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  return MESSAGES[code] ?? 'The level generator is unavailable right now.';
}

export async function generateLevel(prompt: string, captchaHost: HTMLElement, signal: AbortSignal): Promise<LevelSpec> {
  const parsed = parseLevelSpec(await requestLevelSpec(prompt, captchaHost, signal));
  if (!parsed.ok) throw new Error('generation_failed');
  return parsed.spec;
}
