import { DEFAULT_GRAPHICS_SETTINGS, type GraphicsSettings } from './AutoOptimize';
import type { CompressedGhostPayload } from './ghost';
import type { PhysicsAssists } from './physics';
import type { TrackId } from './track';
import type { CameraMode } from '../scene/cameraRig';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  isLocalFallback?: boolean;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export interface PersistedUserSettings {
  graphics: GraphicsSettings;
  assists: PhysicsAssists;
  cameraMode: CameraMode;
  trackId: TrackId;
  muted: boolean;
}

export interface PlayerProgressState {
  credits: number;
  ownedBikeIds: string[];
  /** Remaining free test drives per locked bike (2 granted for signed-in accounts) */
  testDrivesRemaining: Record<string, number>;
  /** Personal best lap time (sec) keyed by `${trackId}::${bikeId}::${weather}` */
  bestLaps: Record<string, number>;
  /** Compressed personal best ghost keyed by `${trackId}::${bikeId}::${weather}` */
  bestGhosts: Record<string, CompressedGhostPayload>;
  settings: PersistedUserSettings;
  auth: AuthSession | null;
}

export interface RunRewardSummary {
  cleanLapCredits: number;
  completedLapCredits: number;
  personalBestBonus: number;
  sessionBonus: number;
  totalCredits: number;
}

export const BIKE_PRICES: Record<string, number> = {
  'gp-125': 0,        // Starter Guest bike
  'ss-300': 250,      // 300cc Supersport
  'moto2-600': 600,   // 600cc Moto2
  'cafe-650': 450,    // 650cc Cafe Racer
  'motogp-1000': 1250,// 1000cc MotoGP Prototype
  'adv-1200': 950,    // 1200cc Adventure
  'hyper-1300': 1600, // 1300cc Hyperbike
};

export const SIGNUP_BONUS_CREDITS = 50;
export const DEFAULT_FREE_TEST_DRIVES = 2;

const STORAGE_PROGRESS_KEY = 'corsa_gp_progress_v2';
const LEGACY_BEST_LAPS_KEY = 'corsa_gp_best_laps_v1';

export function makeRunKey(trackId: TrackId, bikeId: string, weather: 'dry' | 'wet'): string {
  return `${trackId}::${bikeId}::${weather}`;
}

export function getBikePrice(bikeId: string): number {
  return BIKE_PRICES[bikeId] ?? 500;
}

export function hydrateBikePricesFromServer(prices: Record<string, number>): void {
  for (const [bikeId, price] of Object.entries(prices)) {
    if (typeof price === 'number' && Number.isFinite(price) && price >= 0) {
      BIKE_PRICES[bikeId] = Math.round(price);
    }
  }
}

export function createDefaultProgress(): PlayerProgressState {
  return {
    credits: 0,
    ownedBikeIds: ['gp-125'],
    testDrivesRemaining: {
      'ss-300': DEFAULT_FREE_TEST_DRIVES,
      'moto2-600': DEFAULT_FREE_TEST_DRIVES,
      'cafe-650': DEFAULT_FREE_TEST_DRIVES,
      'motogp-1000': DEFAULT_FREE_TEST_DRIVES,
      'adv-1200': DEFAULT_FREE_TEST_DRIVES,
      'hyper-1300': DEFAULT_FREE_TEST_DRIVES,
    },
    bestLaps: {},
    bestGhosts: {},
    settings: {
      graphics: { ...DEFAULT_GRAPHICS_SETTINGS },
      assists: {
        autoShift: true,
        abs: true,
        tc: false,
        wetMode: false,
      },
      cameraMode: 'helmet',
      trackId: 'technical-gp',
      muted: false,
    },
    auth: null,
  };
}

const VALID_TRACK_IDS: TrackId[] = [
  'technical-gp',
  'valley-speed',
  'sakura-suzuka',
  'desert-dunes',
  'alpine-glacier',
];

export function loadProgressFromStorage(): PlayerProgressState {
  const fallback = createDefaultProgress();
  if (typeof localStorage === 'undefined') return fallback;

  try {
    const raw = localStorage.getItem(STORAGE_PROGRESS_KEY);
    if (!raw) {
      // Migrate any v1 personal bests cleanly
      const legacyRaw = localStorage.getItem(LEGACY_BEST_LAPS_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Record<string, number>;
        for (const [bikeId, sec] of Object.entries(legacy)) {
          if (typeof sec === 'number' && Number.isFinite(sec)) {
            fallback.bestLaps[makeRunKey('technical-gp', bikeId, 'dry')] = sec;
          }
        }
      }
      return fallback;
    }

    const parsed = JSON.parse(raw) as Partial<PlayerProgressState>;
    const owned = Array.isArray(parsed.ownedBikeIds)
      ? Array.from(new Set(['gp-125', ...parsed.ownedBikeIds]))
      : ['gp-125'];

    const parsedTrackId = parsed.settings?.trackId;
    const validTrackId: TrackId =
      parsedTrackId && VALID_TRACK_IDS.includes(parsedTrackId) ? parsedTrackId : 'technical-gp';

    return {
      credits: typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) ? Math.max(0, Math.round(parsed.credits)) : 0,
      ownedBikeIds: owned,
      testDrivesRemaining: {
        ...fallback.testDrivesRemaining,
        ...(parsed.testDrivesRemaining ?? {}),
      },
      bestLaps: parsed.bestLaps && typeof parsed.bestLaps === 'object' ? parsed.bestLaps : {},
      bestGhosts: parsed.bestGhosts && typeof parsed.bestGhosts === 'object' ? parsed.bestGhosts : {},
      settings: {
        graphics: {
          ...fallback.settings.graphics,
          ...(parsed.settings?.graphics ?? {}),
        },
        assists: {
          ...fallback.settings.assists,
          ...(parsed.settings?.assists ?? {}),
        },
        cameraMode: parsed.settings?.cameraMode === 'chase' ? 'chase' : 'helmet',
        trackId: validTrackId,
        muted: Boolean(parsed.settings?.muted),
      },
      auth: parsed.auth && parsed.auth.token && parsed.auth.user ? parsed.auth : null,
    };
  } catch {
    return fallback;
  }
}

export function saveProgressToStorage(state: PlayerProgressState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(state));
  } catch {
    // If quota exceeded due to ghosts, trim oldest ghosts and retry
    try {
      const trimmed: PlayerProgressState = {
        ...state,
        bestGhosts: Object.fromEntries(Object.entries(state.bestGhosts).slice(-4)),
      };
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage failures
    }
  }
}

/**
 * Pure reward calculator for completing laps and setting personal bests.
 */
export function calculateRunRewards(params: {
  completedLaps: number;
  cleanLaps: number;
  isNewPersonalBest: boolean;
  sessionCompleted: boolean;
  wetMode: boolean;
}): RunRewardSummary {
  const cleanLaps = Math.max(0, Math.min(params.completedLaps, params.cleanLaps));
  const penalizedLaps = Math.max(0, params.completedLaps - cleanLaps);
  const weatherMult = params.wetMode ? 1.25 : 1.0;

  const cleanLapCredits = Math.round(cleanLaps * 50 * weatherMult);
  const completedLapCredits = Math.round(penalizedLaps * 20 * weatherMult);
  const personalBestBonus = params.isNewPersonalBest ? Math.round(80 * weatherMult) : 0;
  const sessionBonus = params.sessionCompleted ? Math.round(60 * weatherMult) : 0;

  return {
    cleanLapCredits,
    completedLapCredits,
    personalBestBonus,
    sessionBonus,
    totalCredits: cleanLapCredits + completedLapCredits + personalBestBonus + sessionBonus,
  };
}

/**
 * Pure helper to unlock a bike locally with credits.
 */
export function unlockBikeLocally(
  state: PlayerProgressState,
  bikeId: string,
): { ok: boolean; nextState: PlayerProgressState; error?: string } {
  if (state.ownedBikeIds.includes(bikeId)) {
    return { ok: true, nextState: state };
  }
  const price = getBikePrice(bikeId);
  if (state.credits < price) {
    return {
      ok: false,
      nextState: state,
      error: `Need ${price - state.credits} more credits to unlock this bike.`,
    };
  }
  return {
    ok: true,
    nextState: {
      ...state,
      credits: state.credits - price,
      ownedBikeIds: [...state.ownedBikeIds, bikeId],
    },
  };
}

/**
 * Pure helper to consume 1 of the 2 free test drives on a locked bike (signed-in accounts only).
 */
export function consumeTestDriveLocally(
  state: PlayerProgressState,
  bikeId: string,
): { ok: boolean; remaining: number; nextState: PlayerProgressState; error?: string } {
  if (!state.auth) {
    return {
      ok: false,
      remaining: 0,
      nextState: state,
      error: 'Sign up or sign in to unlock 2 Free Test Drives on every locked bike.',
    };
  }
  if (state.ownedBikeIds.includes(bikeId)) {
    return { ok: true, remaining: 0, nextState: state };
  }
  const remaining = state.testDrivesRemaining[bikeId] ?? DEFAULT_FREE_TEST_DRIVES;
  if (remaining <= 0) {
    return {
      ok: false,
      remaining: 0,
      nextState: state,
      error: 'No free test drives remaining for this bike. Unlock it with credits!',
    };
  }
  const nextRemaining = remaining - 1;
  return {
    ok: true,
    remaining: nextRemaining,
    nextState: {
      ...state,
      testDrivesRemaining: {
        ...state.testDrivesRemaining,
        [bikeId]: nextRemaining,
      },
    },
  };
}

export function getBestLapForCombo(
  bestLaps: Record<string, number>,
  trackId: TrackId,
  bikeId: string,
  weather: 'dry' | 'wet',
): number | undefined {
  return bestLaps[makeRunKey(trackId, bikeId, weather)];
}
