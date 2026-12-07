import { LEVELS } from './levels';

const STORAGE_KEY = 'rope-cut-save-v1';

export interface LevelRecord {
  medals: number;
  bestCuts: number;
}

export interface SaveState {
  records: Record<string, LevelRecord>;
  unlockedUpTo: number;
  unlockAll: boolean;
  muted: boolean;
  streak: number;
  lastLevelIndex: number;
}

const DEFAULT_SAVE: SaveState = {
  records: {},
  unlockedUpTo: 0,
  unlockAll: false,
  muted: false,
  streak: 0,
  lastLevelIndex: 0,
};

export function loadSave(): SaveState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, records: {} };
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    return {
      records: parsed.records && typeof parsed.records === 'object' ? { ...parsed.records } : {},
      unlockedUpTo: typeof parsed.unlockedUpTo === 'number' ? parsed.unlockedUpTo : 0,
      unlockAll: Boolean(parsed.unlockAll),
      muted: Boolean(parsed.muted),
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
      lastLevelIndex: typeof parsed.lastLevelIndex === 'number' ? parsed.lastLevelIndex : 0,
    };
  } catch {
    return { ...DEFAULT_SAVE, records: {} };
  }
}

export function persistSave(save: SaveState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function calcMedals(cuts: number, parCuts: number): number {
  if (cuts <= parCuts) return 3;
  if (cuts === parCuts + 1) return 2;
  return 1;
}

export function recordLevelWin(
  save: SaveState,
  levelId: string,
  levelIndex: number,
  cuts: number,
  parCuts: number,
): { medals: number; isNewBest: boolean } {
  const medals = calcMedals(cuts, parCuts);
  const prev = save.records[levelId];
  const isNewBest = !prev || medals > prev.medals || cuts < prev.bestCuts;
  save.records[levelId] = {
    medals: Math.max(medals, prev?.medals ?? 0),
    bestCuts: prev ? Math.min(cuts, prev.bestCuts) : cuts,
  };
  save.unlockedUpTo = Math.max(save.unlockedUpTo, Math.min(LEVELS.length - 1, levelIndex + 1));
  save.streak += 1;
  persistSave(save);
  return { medals, isNewBest };
}

export function recordLevelMiss(save: SaveState) {
  save.streak = 0;
  persistSave(save);
}

export function getTotalMedals(save: SaveState): number {
  let sum = 0;
  for (const level of LEVELS) {
    sum += save.records[level.id]?.medals ?? 0;
  }
  return sum;
}

export function getTourMedals(save: SaveState, tourId: number): { earned: number; max: number; cleared: number; total: number } {
  let earned = 0;
  let cleared = 0;
  let total = 0;
  for (const level of LEVELS) {
    if (level.tourId !== tourId) continue;
    total++;
    const rec = save.records[level.id];
    if (rec) {
      cleared++;
      earned += rec.medals;
    }
  }
  return { earned, max: total * 3, cleared, total };
}

export function isLevelUnlocked(save: SaveState, index: number): boolean {
  return save.unlockAll || index <= save.unlockedUpTo;
}
