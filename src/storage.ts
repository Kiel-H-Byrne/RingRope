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
  underParClaimed?: boolean;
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
  prevMedals: number;
  starEval: StarEvaluation;
  isNewBest: boolean;
  isFirstClear: boolean;
  improvedStars: boolean;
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

    const validLevelIds = new Set(LEVELS.map((l) => l.id));
    const cleanRecords: Record<string, LevelRecord> = {};
    if (parsed.records && typeof parsed.records === 'object') {
      for (const [id, rec] of Object.entries(parsed.records)) {
        if (!validLevelIds.has(id) || !rec || typeof rec !== 'object') continue;
        cleanRecords[id] = {
          medals: Math.max(1, Math.min(3, Math.round(Number(rec.medals) || 1))),
          bestCuts: Math.max(1, Math.round(Number(rec.bestCuts) || 1)),
          underParClaimed: Boolean(rec.underParClaimed),
        };
      }
    }

    const gemmedLevels = Array.isArray(parsed.gemmedLevels)
      ? [...new Set(parsed.gemmedLevels.filter((id): id is string => typeof id === 'string' && validLevelIds.has(id)))]
      : [];
    const perfectedTours = Array.isArray(parsed.perfectedTours)
      ? [
          ...new Set(
            parsed.perfectedTours.filter(
              (t): t is number => typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= 5,
            ),
          ),
        ]
      : [];

    return {
      records: cleanRecords,
      unlockedUpTo:
        typeof parsed.unlockedUpTo === 'number'
          ? Math.max(0, Math.min(LEVELS.length - 1, Math.floor(parsed.unlockedUpTo)))
          : 0,
      unlockAll: Boolean(parsed.unlockAll),
      muted: Boolean(parsed.muted),
      streak: typeof parsed.streak === 'number' ? Math.max(0, Math.floor(parsed.streak)) : 0,
      lastLevelIndex:
        typeof parsed.lastLevelIndex === 'number'
          ? Math.max(0, Math.min(LEVELS.length - 1, Math.floor(parsed.lastLevelIndex)))
          : 0,
      rings: typeof parsed.rings === 'number' ? Math.max(0, Math.round(parsed.rings)) : 0,
      gems: typeof parsed.gems === 'number' ? Math.max(0, Math.round(parsed.gems)) : 0,
      gemmedLevels,
      perfectedTours,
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
      skinColor: typeof parsed.skinColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.skinColor) ? parsed.skinColor : '#f3c4a0',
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

/** Star payout multipliers applied on first clear only. */
const FIRST_CLEAR_STAR_MULT = [0, 1.0, 1.55, 2.25];

export function recordLevelWin(
  save: SaveState,
  levelId: string,
  tourId: number,
  levelIndex: number,
  rawCuts: number,
  parCuts: number,
  landingErrorPx = 0,
  runRingId = save.equippedRing,
  runCatcherId: CatcherId = save.equippedCatcher,
): WinReward {
  const cuts = Math.max(1, Math.round(rawCuts));
  const starEval = evaluateStars(cuts, parCuts, landingErrorPx);
  const medals = starEval.medals;
  const prev = save.records[levelId];
  const prevMedals = prev?.medals ?? 0;
  const isFirstClear = !prev;
  const improvedStars = medals > prevMedals;
  const isNewBest = isFirstClear || improvedStars || cuts < prev.bestCuts;

  const earnedUnderParNow = isFirstClear && cuts < parCuts;

  save.records[levelId] = {
    medals: Math.max(medals, prevMedals),
    bestCuts: prev ? Math.min(cuts, prev.bestCuts) : cuts,
    underParClaimed: Boolean(prev?.underParClaimed || earnedUnderParNow),
  };
  save.unlockedUpTo = Math.max(save.unlockedUpTo, Math.min(LEVELS.length - 1, levelIndex + 1));

  // Streak only advances on first clear (prevents replay streak farming).
  if (isFirstClear) {
    save.streak += 1;
  }

  // --- Ring currency calculation ---
  // Rings are earned ONLY on the first time a level is cleared.
  // Retrying a level earns 0 Rings — the sole exception on retry is earning the 3-Star Gem (+ Tour Perfect Gem).
  const tourBase = TOUR_BASE_RINGS[tourId] ?? 50;
  const baseRings = isFirstClear
    ? Math.max(10, Math.round(tourBase * (FIRST_CLEAR_STAR_MULT[medals] ?? 1)))
    : 0;
  const underParBonus = earnedUnderParNow ? 30 : 0;

  let ringBonusRings = 0;
  let streakBonusRings = 0;
  let catcherBonusRings = 0;
  let totalRingsEarned = 0;

  const subtotal = baseRings + underParBonus;
  if (subtotal > 0) {
    // Use the Ring & Catcher locked in at the start of the run (prevents mid-fall equipment swapping).
    const ringItem = getRingItem(runRingId);
    const catcherItem = getCatcherItem(runCatcherId);
    const streakFrac = Math.min(0.5, Math.max(0, (save.streak - 1) * 0.1));

    ringBonusRings = Math.round(subtotal * ringItem.ringBonus);
    streakBonusRings = Math.round(subtotal * streakFrac);
    const preCatcher = subtotal + ringBonusRings + streakBonusRings;
    totalRingsEarned = Math.max(1, Math.round(preCatcher * catcherItem.payoutMult));
    catcherBonusRings = totalRingsEarned - preCatcher;
    save.rings += totalRingsEarned;
  }

  // --- Gem calculation: +1 Gem per 3-star level (once), +1 Bonus Gem per Tour Perfect (once) = 6 per perfect tour ---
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
    prevMedals,
    starEval,
    isNewBest,
    isFirstClear,
    improvedStars,
    ringsEarned: totalRingsEarned,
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

/** Grants a demo store pack only in admin/dev mode; production requires a real payment checkout integration. */
export function claimStorePack(
  save: SaveState,
  packId: string,
): { ok: boolean; rings: number; gems: number; reason?: string } {
  if (!isAdmin) {
    return { ok: false, rings: 0, gems: 0, reason: 'Store checkout is not enabled yet in production.' };
  }
  const pack = STORE_PACKS.find((p) => p.id === packId);
  if (!pack) return { ok: false, rings: 0, gems: 0, reason: 'Unknown pack' };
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

/**
 * Conflict-free merge between a local browser save and a remote Supabase cloud save.
 * Preserves best stars/cuts, union of unlocked items/gems, and highest currency balance
 * (or prefers `preferRemoteBalances` right after a server-side Stripe webhook credit).
 */
export function mergeSaves(local: SaveState, remote: Partial<SaveState>, preferRemoteBalances = false): SaveState {
  const validLevelIds = new Set(LEVELS.map((l) => l.id));
  const mergedRecords: Record<string, LevelRecord> = { ...local.records };

  if (remote.records && typeof remote.records === 'object') {
    for (const [id, rRec] of Object.entries(remote.records)) {
      if (!validLevelIds.has(id) || !rRec) continue;
      const lRec = mergedRecords[id];
      if (!lRec) {
        mergedRecords[id] = {
          medals: Math.max(1, Math.min(3, Math.round(Number(rRec.medals) || 1))),
          bestCuts: Math.max(1, Math.round(Number(rRec.bestCuts) || 1)),
          underParClaimed: Boolean(rRec.underParClaimed),
        };
      } else {
        mergedRecords[id] = {
          medals: Math.max(lRec.medals, Math.min(3, Math.round(Number(rRec.medals) || 1))),
          bestCuts: Math.min(lRec.bestCuts, Math.max(1, Math.round(Number(rRec.bestCuts) || lRec.bestCuts))),
          underParClaimed: Boolean(lRec.underParClaimed || rRec.underParClaimed),
        };
      }
    }
  }

  const ownedRings = [...new Set([...local.ownedRings, ...(Array.isArray(remote.ownedRings) ? remote.ownedRings : [])])];
  if (!ownedRings.includes('wood')) ownedRings.unshift('wood');

  const ownedCatchers = [
    ...new Set([
      ...local.ownedCatchers,
      ...((Array.isArray(remote.ownedCatchers) ? remote.ownedCatchers : []) as CatcherId[]),
    ]),
  ];
  if (!ownedCatchers.includes('cone')) ownedCatchers.unshift('cone');

  const gemmedLevels = [
    ...new Set([
      ...local.gemmedLevels,
      ...(Array.isArray(remote.gemmedLevels) ? remote.gemmedLevels.filter((id) => validLevelIds.has(id)) : []),
    ]),
  ];
  const perfectedTours = [
    ...new Set([
      ...local.perfectedTours,
      ...(Array.isArray(remote.perfectedTours) ? remote.perfectedTours : []),
    ]),
  ];

  const remoteRings = typeof remote.rings === 'number' ? Math.max(0, Math.round(remote.rings)) : local.rings;
  const remoteGems = typeof remote.gems === 'number' ? Math.max(0, Math.round(remote.gems)) : local.gems;

  const merged: SaveState = {
    ...local,
    records: mergedRecords,
    unlockedUpTo: Math.max(
      local.unlockedUpTo,
      typeof remote.unlockedUpTo === 'number'
        ? Math.max(0, Math.min(LEVELS.length - 1, Math.floor(remote.unlockedUpTo)))
        : 0,
    ),
    rings: preferRemoteBalances ? remoteRings : Math.max(local.rings, remoteRings),
    gems: preferRemoteBalances ? remoteGems : Math.max(local.gems, remoteGems),
    gemmedLevels,
    perfectedTours,
    ownedRings,
    equippedRing: ownedRings.includes(local.equippedRing)
      ? local.equippedRing
      : typeof remote.equippedRing === 'string' && ownedRings.includes(remote.equippedRing)
        ? remote.equippedRing
        : 'wood',
    ownedCatchers,
    equippedCatcher: ownedCatchers.includes(local.equippedCatcher)
      ? local.equippedCatcher
      : typeof remote.equippedCatcher === 'string' && ownedCatchers.includes(remote.equippedCatcher as CatcherId)
        ? (remote.equippedCatcher as CatcherId)
        : 'cone',
    skinColor:
      typeof local.skinColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(local.skinColor)
        ? local.skinColor
        : typeof remote.skinColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(remote.skinColor)
          ? remote.skinColor
          : '#f3c4a0',
  };

  return merged;
}
