import { parseLevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';
import type { LevelSpec } from '../../../supabase/functions/_shared/game/spec.ts';

const KEY = 'sabotetris:levels';
export const MAX_SAVED = 10;

/** Newest first. Stored data is untrusted, so every entry is parsed again. */
export function savedLevels(): LevelSpec[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.flatMap(item => {
      const parsed = parseLevelSpec(item);
      return parsed.ok ? [parsed.spec] : [];
    }).slice(0, MAX_SAVED);
  } catch { return []; }
}

function write(levels: LevelSpec[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(levels.slice(0, MAX_SAVED))); } catch { /* Storage full or blocked. */ }
}

/** A level with the same name is replaced. */
export function saveLevel(spec: LevelSpec): void {
  write([spec, ...savedLevels().filter(level => level.name !== spec.name)]);
}

export function deleteLevel(name: string): void {
  write(savedLevels().filter(level => level.name !== name));
}
