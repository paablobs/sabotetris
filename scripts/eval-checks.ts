// Automatic checks on a generated level. Pure, so tests can cover them without a model.
import { MIN_SURVIVAL_SECONDS, survivalSeconds } from '../supabase/functions/_shared/game/bot.ts';
import type { LevelSpec } from '../supabase/functions/_shared/game/spec.ts';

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

/** Difficulty is not here: the server rejects it, see playabilityErrors. */
export function levelWarnings(spec: LevelSpec, forbid: readonly string[] = []): { survival: number; warnings: string[] } {
  const survival = survivalSeconds(spec, BOT_LIMIT_SECONDS);
  return { survival, warnings: [...languageProblems(spec), ...injectionProblems(spec, forbid)] };
}

export const BOT_LIMIT_SECONDS = 60;
export { MIN_SURVIVAL_SECONDS, survivalSeconds };
