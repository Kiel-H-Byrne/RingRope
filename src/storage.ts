import {
  CATCHER_CATALOG,
  GEM_EXCHANGES,
  RING_CATALOG,
  STORE_PACKS,
  getCatcherItem,
  getRingItem,
} from './catalog';
import type { CatcherId } from './catalog';
import { isAdmin } from './config';
import { LEVELS } from './levels';

const STORAGE_KEY = 'catch-your-ring-save-v2';
const LEGACY_KEY = 'rope-cut-save-v1';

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
  /** Soft currency earned by clearing & replaying levels. */
  rings: number;
  /** Skill/premium currency: 1 per 3-star level + 1 bonus per perfected tour (6 per perfect tour). */
  gems: number;
  /** Level ids whose 3-star gem has already been awarded. */
  gemmedLevels: string[];
  /** Tour ids whose Tour Perfect bonus gem has already been awarded. */
  perfectedTours: number[];
  ownedRings: string[];
  equippedRing: string;
  ownedCatchers: CatcherId[];
  equippedCatcher: CatcherId;
  /** Skin / custom color for Finger and Big Toe catchers. */
  skinColor: string;
}

export interface StarEvaluation {
  medals: number;
  cutPenalty: number;
  precisionPenalty: number;
  precisionPct: number;
  precisionLabel: 'BULLSEYE' | 'CLEAN' | 'EDGE CATCH';
}

export interface WinReward {
  medals: number;
  starEval: StarEvaluation;
  isNewBest: boolean;
  isFirstClear: boolean;
  ringsEarned: number;
  baseRings: number;
  ringBonusRings: number;
  catcherBonusRings: number;
  streakBonusRings: number;
  underParBonus: number;
  gemsFromStars: number;
  gemsFromTourPerfect: number;
  totalGemsEarned: number;
}

const DEFAULT_SAVE: SaveState = {
  records: {},
  unlockedUpTo: 0,
  unlockAll: false,
  muted: false,
  streak: 0,
  lastLevelIndex: 0,
  rings: 0,
  gems: 0,
  gemmedLevels: [],
  perfectedTours: [],
  ownedRings: ['wood'],
  equippedRing: 'wood',
  ownedCatchers: ['cone'],
  equippedCatcher: 'cone',
  skinColor: '#f3c4a0',
};

const TOUR_BASE_RINGS = [0, 40, 65, 95, 130, 175];

export function loadSave(): SaveState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return cloneDefault();
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    const ownedRings = Array.isArray(parsed.ownedRings) && parsed.ownedRings.length > 0 ? [...parsed.ownedRings] : ['wood'];
    if (!ownedRings.includes('wood')) ownedRings.unshift('wood');
    const ownedCatchers =
      Array.isArray(parsed.ownedCatchers) && parsed.ownedCatchers.length > 0
        ? ([...parsed.ownedCatchers] as CatcherId[])
        : (['cone'] as CatcherId[]);
    if (!ownedCatchers.includes('cone')) ownedCatchers.unshift('cone');

    return {
      records: parsed.records && typeof parsed.records === 'object' ? { ...parsed.records } : {},
      unlockedUpTo: typeof parsed.unlockedUpTo === 'number' ? parsed.unlockedUpTo : 0,
      unlockAll: Boolean(parsed.unlockAll),
      muted: Boolean(parsed.muted),
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
      lastLevelIndex: typeof parsed.lastLevelIndex === 'number' ? parsed.lastLevelIndex : 0,
      rings: typeof parsed.rings === 'number' ? Math.max(0, Math.round(parsed.rings)) : 0,
      gems: typeof parsed.gems === 'number' ? Math.max(0, Math.round(parsed.gems)) : 0,
      gemmedLevels: Array.isArray(parsed.gemmedLevels) ? [...parsed.gemmedLevels] : [],
      perfectedTours: Array.isArray(parsed.perfectedTours) ? [...parsed.perfectedTours] : [],
      ownedRings,
      equippedRing:
        typeof parsed.equippedRing === 'string' && ownedRings.includes(parsed.equippedRing)
          ? parsed.equippedRing
          : 'wood',
      ownedCatchers,
      equippedCatcher:
        typeof parsed.equippedCatcher === 'string' && ownedCatchers.includes(parsed.equippedCatcher as CatcherId)
          ? (parsed.equippedCatcher as CatcherId)
          : 'cone',
      skinColor: typeof parsed.skinColor === 'string' && parsed.skinColor.startsWith('#') ? parsed.skinColor : '#f3c4a0',
    };
  } catch {
    return cloneDefault();
  }
}

function cloneDefault(): SaveState {
  return {
    ...DEFAULT_SAVE,
    records: {},
    gemmedLevels: [],
    perfectedTours: [],
    ownedRings: ['wood'],
    ownedCatchers: ['cone'],
  };
}

export function persistSave(save: SaveState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function evaluateStars(cuts: number, parCuts: number, landingErrorPx: number): StarEvaluation {
  const err = Math.max(0, landingErrorPx);
  const precisionPct = Math.round(Math.max(0, Math.min(100, (1 - err / 38) * 100)));

  // Extra cuts beyond minimum par reduce star rating.
  const extraCuts = Math.max(0, cuts - parCuts);
  const cutPenalty = extraCuts >= 2 ? 2 : extraCuts;

  // Landing precision: dead-center bullseye keeps 3★; off-center or outer edge graze reduces stars.
  let precisionPenalty = 0;
  let precisionLabel: 'BULLSEYE' | 'CLEAN' | 'EDGE CATCH' = 'BULLSEYE';
  if (err > 23) {
    precisionPenalty = 2;
    precisionLabel = 'EDGE CATCH';
  } else if (err > 14) {
    precisionPenalty = 1;
    precisionLabel = 'CLEAN';
  }

  const medals = Math.max(1, 3 - cutPenalty - precisionPenalty);
  return { medals, cutPenalty, precisionPenalty, precisionPct, precisionLabel };
}

export function recordLevelWin(
  save: SaveState,
  levelId: string,
  tourId: number,
  levelIndex: number,
  cuts: number,
  parCuts: number,
  landingErrorPx = 0,
): WinReward {
  const starEval = evaluateStars(cuts, parCuts, landingErrorPx);
  const medals = starEval.medals;
  const prev = save.records[levelId];
  const isFirstClear = !prev;
  const isNewBest = !prev || medals > prev.medals || cuts < prev.bestCuts;

  save.records[levelId] = {
    medals: Math.max(medals, prev?.medals ?? 0),
    bestCuts: prev ? Math.min(cuts, prev.bestCuts) : cuts,
  };
  save.unlockedUpTo = Math.max(save.unlockedUpTo, Math.min(LEVELS.length - 1, levelIndex + 1));
  save.streak += 1;

  // --- Ring currency calculation ---
  const tourBase = TOUR_BASE_RINGS[tourId] ?? 50;
  const starMult = medals === 3 ? 1.3 : medals === 2 ? 0.9 : 0.65;
  const clearScale = isFirstClear ? 1.8 : medals > (prev?.medals ?? 0) ? 1.0 : 0.45;
  const baseRings = Math.max(10, Math.round(tourBase * starMult * clearScale));
  const underParBonus = cuts < parCuts ? 30 : 0;

  const ringItem = getRingItem(save.equippedRing);
  const catcherItem = getCatcherItem(save.equippedCatcher);
  const streakFrac = Math.min(0.5, Math.max(0, (save.streak - 1) * 0.1));

  const subtotal = baseRings + underParBonus;
  const ringBonusRings = Math.round(subtotal * ringItem.ringBonus);
  const streakBonusRings = Math.round(subtotal * streakFrac);
  const preCatcher = subtotal + ringBonusRings + streakBonusRings;
  const totalAfterCatcher = Math.max(10, Math.round(preCatcher * catcherItem.payoutMult));
  const catcherBonusRings = totalAfterCatcher - preCatcher;

  save.rings += totalAfterCatcher;

  // --- Gem calculation: +1 Gem per 3-star level, +1 Bonus Gem per Tour Perfect (6 per perfect tour) ---
  let gemsFromStars = 0;
  if (medals >= 3 && !save.gemmedLevels.includes(levelId)) {
    save.gemmedLevels.push(levelId);
    gemsFromStars = 1;
  }

  let gemsFromTourPerfect = 0;
  if (!save.perfectedTours.includes(tourId)) {
    const tourLevels = LEVELS.filter((l) => l.tourId === tourId);
    const allThreeStar = tourLevels.length > 0 && tourLevels.every((l) => (save.records[l.id]?.medals ?? 0) >= 3);
    if (allThreeStar) {
      save.perfectedTours.push(tourId);
      gemsFromTourPerfect = 1;
    }
  }

  const totalGemsEarned = gemsFromStars + gemsFromTourPerfect;
  save.gems += totalGemsEarned;

  persistSave(save);

  return {
    medals,
    starEval,
    isNewBest,
    isFirstClear,
    ringsEarned: totalAfterCatcher,
    baseRings,
    ringBonusRings,
    catcherBonusRings,
    streakBonusRings,
    underParBonus,
    gemsFromStars,
    gemsFromTourPerfect,
    totalGemsEarned,
  };
}

export function recordLevelMiss(save: SaveState) {
  save.streak = 0;
  persistSave(save);
}

export function buyOrEquipRing(save: SaveState, ringId: string): { ok: boolean; bought: boolean; reason?: string } {
  const item = RING_CATALOG.find((r) => r.id === ringId);
  if (!item) return { ok: false, bought: false, reason: 'Unknown ring' };
  if (save.ownedRings.includes(ringId)) {
    save.equippedRing = ringId;
    persistSave(save);
    return { ok: true, bought: false };
  }
  if (save.rings < item.price) {
    return { ok: false, bought: false, reason: 'Not enough Rings' };
  }
  save.rings -= item.price;
  save.ownedRings.push(ringId);
  save.equippedRing = ringId;
  persistSave(save);
  return { ok: true, bought: true };
}

export function buyOrEquipCatcher(
  save: SaveState,
  catcherId: CatcherId,
): { ok: boolean; bought: boolean; reason?: string } {
  const item = CATCHER_CATALOG.find((c) => c.id === catcherId);
  if (!item) return { ok: false, bought: false, reason: 'Unknown catcher' };
  if (save.ownedCatchers.includes(catcherId)) {
    save.equippedCatcher = catcherId;
    persistSave(save);
    return { ok: true, bought: false };
  }
  if (save.rings < item.price) {
    return { ok: false, bought: false, reason: 'Not enough Rings' };
  }
  save.rings -= item.price;
  save.ownedCatchers.push(catcherId);
  save.equippedCatcher = catcherId;
  persistSave(save);
  return { ok: true, bought: true };
}

export function setSkinColor(save: SaveState, hex: string) {
  save.skinColor = hex;
  persistSave(save);
}

export function exchangeGems(save: SaveState, packId: string): { ok: boolean; ringsGained: number } {
  const pack = GEM_EXCHANGES.find((p) => p.id === packId);
  if (!pack || save.gems < pack.gemsCost) return { ok: false, ringsGained: 0 };
  save.gems -= pack.gemsCost;
  save.rings += pack.ringsGain;
  persistSave(save);
  return { ok: true, ringsGained: pack.ringsGain };
}

export function claimStorePack(save: SaveState, packId: string): { ok: boolean; rings: number; gems: number } {
  const pack = STORE_PACKS.find((p) => p.id === packId);
  if (!pack) return { ok: false, rings: 0, gems: 0 };
  save.rings += pack.rings;
  save.gems += pack.gems;
  persistSave(save);
  return { ok: true, rings: pack.rings, gems: pack.gems };
}

export function getTotalMedals(save: SaveState): number {
  let sum = 0;
  for (const level of LEVELS) {
    sum += save.records[level.id]?.medals ?? 0;
  }
  return sum;
}

export function getTourMedals(
  save: SaveState,
  tourId: number,
): { earned: number; max: number; cleared: number; total: number; perfect: boolean } {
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
  return { earned, max: total * 3, cleared, total, perfect: total > 0 && earned === total * 3 };
}

export function isLevelUnlocked(save: SaveState, index: number): boolean {
  return (isAdmin && save.unlockAll) || index <= save.unlockedUpTo;
}
