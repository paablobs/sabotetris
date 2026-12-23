import type { ScoreEntry } from '../../types/index.ts';

const STORAGE_KEY = 'sabotetris_ranking';
const MAX_ENTRIES = 20;
const MAX_PLAYER_NAME_LENGTH = 10;
const MAX_DATE_LENGTH = 64;
const HARDCORE_LEVEL = 11;
const OFFICIAL_MAX_LEVEL = 10;

/**
 * RankingService manages the top-score leaderboard stored in localStorage.
 * Keeps up to 20 entries per mode, without changing the legacy storage key.
 */
export class RankingService {
  private readonly storageKey: string;
  private readonly maxLevel: number;

  /** Mod packs keep their own table so custom scores never mix with official ones. */
  constructor(mod?: { id: string; maxLevel: number }) {
    this.storageKey = mod ? `${STORAGE_KEY}:mod:${mod.id}` : STORAGE_KEY;
    this.maxLevel = mod?.maxLevel ?? OFFICIAL_MAX_LEVEL;
  }

  getRanking(mode?: 'softcore' | 'hardcore'): ScoreEntry[] {
    try {
      const data = localStorage.getItem(this.storageKey);
      if (!data) return [];
      const parsed: unknown = JSON.parse(data);
      if (!Array.isArray(parsed)) return [];
      const entries = parsed.filter(value => isScoreEntry(value, this.maxLevel)).map(normalizeEntry);
      const sorted = entries.sort((a, b) => b.score - a.score);
      const bounded = ['softcore', 'hardcore'].flatMap(current =>
        sorted.filter(entry => entry.mode === current).slice(0, MAX_ENTRIES));
      return bounded.filter(entry => !mode || entry.mode === mode).sort((a, b) => b.score - a.score);
    } catch {
      return [];
    }
  }

  addEntry(entry: ScoreEntry): boolean {
    if (!isScoreEntry(entry, this.maxLevel)) return false;
    const entries = this.getRanking();
    // Backward-compat: entries without mode default to softcore
    const normalized = entry.mode ? entry : { ...entry, mode: 'softcore' as const };
    entries.push(normalized);
    entries.sort((a, b) => b.score - a.score);
    const trimmed = ['softcore', 'hardcore'].flatMap(mode =>
      entries.filter(item => item.mode === mode).slice(0, MAX_ENTRIES));
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(trimmed));
      return true;
    } catch { return false; }
  }

  isHighScore(score: number, mode: 'softcore' | 'hardcore' = 'softcore'): boolean {
    const entries = this.getRanking(mode);
    if (entries.length < MAX_ENTRIES) return true;
    const minScore = Math.min(...entries.map(e => e.score));
    return score > minScore;
  }

  clear(): void {
    localStorage.removeItem(this.storageKey);
  }
}

function isScoreEntry(value: unknown, maxLevel: number): value is ScoreEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<ScoreEntry>;
  return (
    typeof entry.playerName === 'string' &&
    entry.playerName.trim().length > 0 &&
    entry.playerName.length <= MAX_PLAYER_NAME_LENGTH &&
    /^[-a-zA-Z0-9 .,]+$/.test(entry.playerName) &&
    typeof entry.score === 'number' && Number.isSafeInteger(entry.score) && entry.score >= 0 &&
    typeof entry.level === 'number' && Number.isInteger(entry.level) &&
    entry.level >= 1 &&
    (entry.mode === 'hardcore' ? entry.level === HARDCORE_LEVEL : entry.level <= maxLevel) &&
    typeof entry.date === 'string' &&
    entry.date.trim().length > 0 && entry.date.length <= MAX_DATE_LENGTH &&
    (entry.mode === undefined || entry.mode === 'softcore' || entry.mode === 'hardcore')
  );
}

function normalizeEntry(entry: ScoreEntry): ScoreEntry {
  return entry.mode ? entry : { ...entry, mode: 'softcore' };
}
