import { getBikeById, type BikeSpec } from '../data/bikes';
import {
  compressGhostSamples,
  decompressGhostSamples,
  type CompressedGhostSample,
  type GhostSample,
} from '../engine/ghost';
import {
  hydrateBikePricesFromServer,
  type AuthUser,
  type PlayerProgressState,
} from '../engine/progression';
import type { PhysicsAssists, SectorRecord } from '../engine/physics';
import type { TrackId } from '../engine/track';
import type { GraphicsMode } from '../engine/AutoOptimize';

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  offline?: boolean;
  status?: number;
  error?: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
  bonusCredits?: number;
}

export interface GarageResponse {
  credits: number;
  ownedBikeIds: string[];
  testDrivesRemaining: Record<string, number>;
}

export interface RunSubmissionPayload {
  lapTimeSec: number;
  bikeId: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  assistsUsed: {
    autoShift: boolean;
    tc: boolean;
    abs: boolean;
  };
  sectorTimes: SectorRecord;
  maxSpeedKmh: number;
  ghostTelemetry: CompressedGhostSample[];
}

export interface RunSubmissionResponse {
  runId: string;
  creditsAwarded?: number;
  totalCredits?: number;
  rank?: number;
}

export interface LeaderboardEntry {
  runId: string;
  rank: number;
  username: string;
  bikeId: string;
  bikeClass: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  lapTimeSec: number;
  maxSpeedKmh: number;
  assistsUsed?: Partial<PhysicsAssists>;
  hasGhost?: boolean;
  isLocal?: boolean;
}

export interface GhostFetchResponse {
  runId: string;
  username?: string;
  lapTimeSec: number;
  bikeId: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  ghostTelemetry: CompressedGhostSample[];
}

export interface FeedbackPayload {
  category: 'physics' | 'graphics' | 'controls' | 'bug' | 'general';
  rating: number;
  message: string;
  webglRenderer: string;
  userAgent: string;
  graphicsPreset: GraphicsMode;
  resolution?: string;
}

export type EngineClassLabel = '100-150cc' | '250-400cc' | '600-750cc' | '1000cc' | '1300cc+';

interface BackendBikeDto {
  id: string;
  slug: string;
  name: string;
  engineClass: EngineClassLabel;
  displacementCc: number;
  priceCredits: number;
  physicsJson: {
    torqueCurve: Array<{ rpm: number; torqueNm: number }>;
    massKg: number;
    wheelbaseM: number;
    maxLeanDeg: number;
    frontBrakeNm: number;
    rearBrakeNm: number;
    gearRatios: number[];
    dragCoeff: number;
    tireGripMu: number;
  };
}

interface BackendGarageDto {
  credits: number;
  bikes: Array<{
    bikeId: string;
    slug: string;
    name: string;
    engineClass: EngineClassLabel;
    displacementCc: number;
    priceCredits: number;
    unlocked: boolean;
    testDrivesUsed: number;
    remainingTestDrives: number;
    unlockedAt: string | null;
  }>;
}

interface BackendRunResponseDto {
  run: {
    id: string;
    bikeId: string;
    trackId: string;
    weather: 'dry' | 'heavy_rain';
    lapTimeMs: number;
  };
  rewards: {
    baseCredits: number;
    personalBestBonus: number;
    totalAwarded: number;
    isPersonalBest: boolean;
    totalCredits: number;
  };
}

interface BackendLeaderboardResponseDto {
  trackId: string;
  bikeClass: EngineClassLabel;
  weather: 'dry' | 'heavy_rain';
  source: 'redis' | 'postgres';
  entries: Array<{
    rank: number;
    runId: string;
    userId: string;
    username: string;
    bikeId: string;
    bikeSlug: string;
    bikeName: string;
    lapTimeMs: number;
    maxSpeedKmh: number;
    assistsUsed: Record<string, boolean>;
    createdAt: string;
  }>;
}

interface BackendGhostFrame {
  t: number;
  p: [number, number, number];
  q?: [number, number, number, number];
  v?: number;
  lean?: number;
}

const ENGINE_CLASS_TO_FRONTEND_ID: Record<EngineClassLabel, string> = {
  '100-150cc': 'gp-125',
  '250-400cc': 'ss-300',
  '600-750cc': 'moto2-600',
  '1000cc': 'motogp-1000',
  '1300cc+': 'hyper-1300',
};

const BACKEND_SLUG_TO_FRONTEND_ID: Record<string, string> = {
  'aprilia-rs125-gp': 'gp-125',
  'yamaha-r3-cup': 'ss-300',
  'triumph-daytona-675r': 'moto2-600',
  'thruxton-650-cafe': 'cafe-650',
  'ducati-gp26-factory': 'motogp-1000',
  'tiger-1200-rally-adv': 'adv-1200',
  'hayabusa-1300r-hyper': 'hyper-1300',
};

const FRONTEND_ID_TO_ENGINE_CLASS: Record<string, EngineClassLabel> = {
  'gp-125': '100-150cc',
  'ss-300': '250-400cc',
  'moto2-600': '600-750cc',
  'cafe-650': '600-750cc',
  'motogp-1000': '1000cc',
  'adv-1200': '1000cc',
  'hyper-1300': '1300cc+',
};

const ALL_ENGINE_CLASSES: EngineClassLabel[] = [
  '100-150cc',
  '250-400cc',
  '600-750cc',
  '1000cc',
  '1300cc+',
];

const DEFAULT_API_BASE_URL = 'http://localhost:4000';
const REQUEST_TIMEOUT_MS = 3500;
const TEST_DRIVE_TOKENS_KEY = 'corsa_gp_test_drive_tokens_v1';

const backendBikesByFrontendId = new Map<string, BackendBikeDto>();
const frontendIdByBackendId = new Map<string, string>();
let catalogLoadPromise: Promise<void> | null = null;

export function getApiBaseUrl(): string {
  const override = (globalThis as Record<string, unknown>).__CORSA_API_BASE_URL__;
  if (typeof override === 'string' && override.trim().length > 0) {
    return override.trim().replace(/\/+$/, '');
  }
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return (envUrl && envUrl.trim().length > 0 ? envUrl.trim() : DEFAULT_API_BASE_URL).replace(
    /\/+$/,
    '',
  );
}

export function getWsBaseUrl(): string {
  const httpUrl = getApiBaseUrl();
  if (httpUrl.startsWith('https://')) {
    return `wss://${httpUrl.slice('https://'.length)}`;
  }
  if (httpUrl.startsWith('http://')) {
    return `ws://${httpUrl.slice('http://'.length)}`;
  }
  return httpUrl;
}

export function captureWebGLRendererString(): string {
  if (typeof document === 'undefined') return 'Unknown WebGL Renderer';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'WebGL Unavailable';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const vendor = ext
      ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '')
      : String(gl.getParameter(gl.VENDOR) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return vendor && renderer ? `${vendor} — ${renderer}` : renderer || 'WebGL Default Renderer';
  } catch {
    return 'WebGL Probe Blocked';
  }
}

function saveTestDriveToken(frontendBikeId: string, token: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const raw = sessionStorage.getItem(TEST_DRIVE_TOKENS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[frontendBikeId] = token;
    sessionStorage.setItem(TEST_DRIVE_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveTestDriveToken(frontendBikeId: string): string | undefined {
  if (typeof sessionStorage === 'undefined') return undefined;
  try {
    const raw = sessionStorage.getItem(TEST_DRIVE_TOKENS_KEY);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[frontendBikeId];
  } catch {
    return undefined;
  }
}

export function getEngineClassForBike(frontendBikeId: string): EngineClassLabel {
  const cached = backendBikesByFrontendId.get(frontendBikeId);
  if (cached) return cached.engineClass;
  return FRONTEND_ID_TO_ENGINE_CLASS[frontendBikeId] ?? '100-150cc';
}

function toBackendWeather(weather: 'dry' | 'wet'): 'dry' | 'heavy_rain' {
  return weather === 'wet' ? 'heavy_rain' : 'dry';
}

function toFrontendWeather(weather: 'dry' | 'heavy_rain'): 'dry' | 'wet' {
  return weather === 'heavy_rain' ? 'wet' : 'dry';
}

function extractErrorMessage(json: unknown, status: number): string {
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object') {
      const errObj = obj.error as Record<string, unknown>;
      if (typeof errObj.message === 'string') return errObj.message;
    }
    if (typeof obj.error === 'string') return obj.error;
    if (typeof obj.message === 'string') return obj.message;
  }
  return `Server error (${status})`;
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }

    if (!res.ok) {
      return { ok: false, status: res.status, error: extractErrorMessage(json, res.status) };
    }

    return { ok: true, status: res.status, data: json as T };
  } catch (err) {
    clearTimeout(timeout);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      offline: true,
      error: isAbort
        ? 'Backend server timed out — continuing in local Guest Mode.'
        : 'Backend unreachable — continuing in local Guest Mode.',
    };
  }
}

function registerBackendCatalog(bikes: BackendBikeDto[]): Partial<BikeSpec>[] {
  const patches: Partial<BikeSpec>[] = [];
  const priceMap: Record<string, number> = {};

  for (const dto of bikes) {
    const frontendId =
      BACKEND_SLUG_TO_FRONTEND_ID[dto.slug] ?? ENGINE_CLASS_TO_FRONTEND_ID[dto.engineClass];
    if (!frontendId) continue;

    backendBikesByFrontendId.set(frontendId, dto);
    frontendIdByBackendId.set(dto.id, frontendId);
    priceMap[frontendId] = dto.priceCredits;

    const torqueCurve: Array<[number, number]> = dto.physicsJson.torqueCurve.map((pt) => [
      pt.rpm,
      pt.torqueNm,
    ]);

    let peakTorqueNm = 0;
    let peakTorqueRpm = 0;
    let peakHp = 0;
    let peakHpRpm = 0;
    for (const [rpm, nm] of torqueCurve) {
      if (nm > peakTorqueNm) {
        peakTorqueNm = nm;
        peakTorqueRpm = rpm;
      }
      const hp = (nm * rpm) / 7127;
      if (hp > peakHp) {
        peakHp = hp;
        peakHpRpm = rpm;
      }
    }

    const baseBike = getBikeById(frontendId);
    const gearRatios =
      dto.physicsJson.gearRatios.length === 6
        ? (dto.physicsJson.gearRatios as [number, number, number, number, number, number])
        : baseBike.gearRatios;

    patches.push({
      id: frontendId,
      name: dto.name,
      displacementCc: dto.displacementCc,
      dryWeightKg: dto.physicsJson.massKg,
      wheelbaseM: dto.physicsJson.wheelbaseM,
      maxLeanDeg: dto.physicsJson.maxLeanDeg,
      dragCoefficient: dto.physicsJson.dragCoeff,
      tireGripDry: dto.physicsJson.tireGripMu,
      gearRatios,
      torqueCurve,
      ...(peakTorqueNm > 0 ? { peakTorqueNm: Number(peakTorqueNm.toFixed(1)), peakTorqueRpm } : {}),
      ...(peakHp > 0 ? { peakHorsepower: Math.round(peakHp), peakHpRpm } : {}),
    });
  }

  hydrateBikePricesFromServer(priceMap);
  return patches;
}

export async function ensureBikeCatalog(): Promise<void> {
  if (backendBikesByFrontendId.size >= 7) return;
  if (!catalogLoadPromise) {
    catalogLoadPromise = corsaApi
      .fetchBikes()
      .then(() => undefined)
      .finally(() => {
        catalogLoadPromise = null;
      });
  }
  await catalogLoadPromise;
}

export async function resolveBackendBike(
  frontendBikeId: string,
): Promise<{ backendId: string; slug: string; engineClass: EngineClassLabel } | null> {
  await ensureBikeCatalog();
  const dto = backendBikesByFrontendId.get(frontendBikeId);
  if (!dto) return null;
  return {
    backendId: dto.id,
    slug: dto.slug,
    engineClass: dto.engineClass,
  };
}

function mapBackendGarageToFrontend(dto: BackendGarageDto): GarageResponse {
  const ownedBikeIds: string[] = [];
  const testDrivesRemaining: Record<string, number> = {};

  for (const item of dto.bikes) {
    const frontendId =
      frontendIdByBackendId.get(item.bikeId) ?? ENGINE_CLASS_TO_FRONTEND_ID[item.engineClass];
    if (!frontendId) continue;
    if (item.unlocked) {
      ownedBikeIds.push(frontendId);
    }
    testDrivesRemaining[frontendId] = item.remainingTestDrives;
  }

  return {
    credits: dto.credits,
    ownedBikeIds: Array.from(new Set(['gp-125', ...ownedBikeIds])),
    testDrivesRemaining,
  };
}

function buildSectorTimesMs(lapTimeMs: number, sectors?: SectorRecord): [number, number, number] {
  const s1 = sectors?.s1 && sectors.s1 > 0 ? Math.round(sectors.s1 * 1000) : null;
  const s2 = sectors?.s2 && sectors.s2 > 0 ? Math.round(sectors.s2 * 1000) : null;
  const s3 = sectors?.s3 && sectors.s3 > 0 ? Math.round(sectors.s3 * 1000) : null;

  if (s1 && s2 && s3) {
    const delta = lapTimeMs - (s1 + s2 + s3);
    if (Math.abs(delta) <= 500 && s3 + delta > 0) {
      return [s1, s2, s3 + delta];
    }
  }

  const base = Math.floor(lapTimeMs / 3);
  const rem = lapTimeMs - base * 3;
  return [base, base, base + rem];
}

function toBackendGhostFrames(samples: CompressedGhostSample[]): BackendGhostFrame[] {
  if (!samples || samples.length === 0) return [];
  const raw: GhostSample[] = decompressGhostSamples(samples);
  return raw.map((s) => ({
    t: Math.round(s.t * 1000),
    p: [Number(s.x.toFixed(3)), Number(s.y.toFixed(3)), Number(s.z.toFixed(3))],
    q: [0, Number(Math.sin(s.yaw / 2).toFixed(4)), 0, Number(Math.cos(s.yaw / 2).toFixed(4))],
    lean: Number(s.lean.toFixed(4)),
  }));
}

function fromBackendGhostFrames(frames: BackendGhostFrame[]): CompressedGhostSample[] {
  const samples: GhostSample[] = frames.map((f) => {
    const qy = f.q?.[1] ?? 0;
    const qw = f.q?.[3] ?? 1;
    const yaw = 2 * Math.atan2(qy, qw);
    return {
      t: f.t > 1000 ? f.t / 1000 : f.t,
      x: f.p[0],
      y: f.p[1],
      z: f.p[2],
      yaw,
      lean: f.lean ?? 0,
      pitch: 0,
    };
  });
  return compressGhostSamples(samples);
}

export const corsaApi = {
  /** POST /api/auth/register */
  async register(payload: {
    username: string;
    email: string;
    password: string;
  }): Promise<ApiResult<AuthResponse>> {
    const res = await apiFetch<{ token: string; user: AuthUser & { credits?: number } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: payload,
      },
    );
    if (!res.ok || !res.data) return res as ApiResult<AuthResponse>;
    return {
      ok: true,
      status: res.status,
      data: {
        token: res.data.token,
        user: res.data.user,
        bonusCredits: 50,
      },
    };
  },

  /** POST /api/auth/login */
  login(payload: { email: string; password: string }): Promise<ApiResult<AuthResponse>> {
    return apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: payload,
    });
  },

  /** POST /api/auth/migrate-guest */
  async migrateGuest(
    token: string,
    progress: Pick<PlayerProgressState, 'credits' | 'ownedBikeIds' | 'bestLaps'>,
  ): Promise<ApiResult<GarageResponse>> {
    await ensureBikeCatalog();

    const unlockedBikeSlugs: string[] = [];
    for (const frontendId of progress.ownedBikeIds) {
      const dto = backendBikesByFrontendId.get(frontendId);
      if (dto) unlockedBikeSlugs.push(dto.slug);
    }

    const bestRuns = Object.entries(progress.bestLaps)
      .map(([key, sec]) => {
        const [trackId, bikeId, weatherRaw] = key.split('::');
        const dto = bikeId ? backendBikesByFrontendId.get(bikeId) : undefined;
        if (!dto || !trackId || !sec || sec <= 0) return null;
        const lapTimeMs = Math.round(sec * 1000);
        return {
          bikeId: dto.id,
          bikeSlug: dto.slug,
          trackId,
          weather: toBackendWeather(weatherRaw === 'wet' ? 'wet' : 'dry'),
          lapTimeMs,
          sectorTimesMs: buildSectorTimesMs(lapTimeMs),
          maxSpeedKmh: getBikeById(bikeId!).displacementCc >= 999 ? 310 : 140,
          assistsUsed: { abs: true, tractionControl: false, autoShift: true },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const migrationId =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('corsa_gp_guest_migration_id') ||
          (() => {
            const id = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            localStorage.setItem('corsa_gp_guest_migration_id', id);
            return id;
          })()
        : undefined;

    const migRes = await apiFetch('/api/auth/migrate-guest', {
      method: 'POST',
      token,
      body: {
        migrationId,
        guestCredits: Math.max(0, Math.round(progress.credits)),
        unlockedBikeSlugs,
        bestRuns,
      },
    });

    if (!migRes.ok) {
      return migRes as ApiResult<GarageResponse>;
    }

    return corsaApi.fetchGarage(token);
  },

  /** GET /api/bikes */
  async fetchBikes(): Promise<ApiResult<Partial<BikeSpec>[]>> {
    const res = await apiFetch<{ bikes: BackendBikeDto[] }>('/api/bikes', { method: 'GET' });
    if (!res.ok || !res.data || !Array.isArray(res.data.bikes)) {
      return res as unknown as ApiResult<Partial<BikeSpec>[]>;
    }
    const patches = registerBackendCatalog(res.data.bikes);
    return {
      ok: true,
      status: res.status,
      data: patches,
    };
  },

  /** GET /api/garage */
  async fetchGarage(token: string): Promise<ApiResult<GarageResponse>> {
    await ensureBikeCatalog();
    const res = await apiFetch<BackendGarageDto>('/api/garage', { method: 'GET', token });
    if (!res.ok || !res.data) return res as unknown as ApiResult<GarageResponse>;
    return {
      ok: true,
      status: res.status,
      data: mapBackendGarageToFrontend(res.data),
    };
  },

  /** POST /api/garage/unlock */
  async unlockBike(token: string, frontendBikeId: string): Promise<ApiResult<GarageResponse>> {
    const resolved = await resolveBackendBike(frontendBikeId);
    if (!resolved) {
      return { ok: false, offline: true, error: 'Backend bike catalog unavailable' };
    }

    const res = await apiFetch('/api/garage/unlock', {
      method: 'POST',
      token,
      body: { bikeId: resolved.backendId },
    });
    if (!res.ok) return res as ApiResult<GarageResponse>;

    return corsaApi.fetchGarage(token);
  },

  /** POST /api/garage/test-drive */
  async requestTestDrive(
    token: string,
    frontendBikeId: string,
  ): Promise<
    ApiResult<{
      bikeId: string;
      testDriveToken: string;
      testDrivesRemaining: Record<string, number>;
    }>
  > {
    const resolved = await resolveBackendBike(frontendBikeId);
    if (!resolved) {
      return { ok: false, offline: true, error: 'Backend bike catalog unavailable' };
    }

    const res = await apiFetch<{
      bikeId: string;
      testDriveToken: string;
      testDrivesUsed: number;
      remainingTestDrives: number;
    }>('/api/garage/test-drive', {
      method: 'POST',
      token,
      body: { bikeId: resolved.backendId },
    });

    if (!res.ok || !res.data) {
      return res as unknown as ApiResult<{
        bikeId: string;
        testDriveToken: string;
        testDrivesRemaining: Record<string, number>;
      }>;
    }

    saveTestDriveToken(frontendBikeId, res.data.testDriveToken);

    return {
      ok: true,
      status: res.status,
      data: {
        bikeId: frontendBikeId,
        testDriveToken: res.data.testDriveToken,
        testDrivesRemaining: {
          [frontendBikeId]: res.data.remainingTestDrives,
        },
      },
    };
  },

  /** POST /api/runs */
  async submitRun(
    payload: RunSubmissionPayload,
    token?: string | null,
  ): Promise<ApiResult<RunSubmissionResponse>> {
    if (!token) {
      return { ok: false, offline: false, status: 401, error: 'Sign in to submit verified runs' };
    }
    const resolved = await resolveBackendBike(payload.bikeId);
    if (!resolved) {
      return { ok: false, offline: true, error: 'Backend bike catalog unavailable' };
    }

    const lapTimeMs = Math.max(1000, Math.round(payload.lapTimeSec * 1000));
    const sectorTimesMs = buildSectorTimesMs(lapTimeMs, payload.sectorTimes);
    const ghostFrames = toBackendGhostFrames(payload.ghostTelemetry);
    const testDriveToken = getActiveTestDriveToken(payload.bikeId);

    const res = await apiFetch<BackendRunResponseDto>('/api/runs', {
      method: 'POST',
      token,
      body: {
        bikeId: resolved.backendId,
        trackId: payload.trackId,
        weather: toBackendWeather(payload.weather),
        lapTimeMs,
        sectorTimesMs,
        maxSpeedKmh: Math.max(1, Number(payload.maxSpeedKmh.toFixed(2))),
        assistsUsed: {
          abs: payload.assistsUsed.abs,
          tractionControl: payload.assistsUsed.tc,
          autoShift: payload.assistsUsed.autoShift,
        },
        ...(testDriveToken ? { testDriveToken } : {}),
        ...(ghostFrames.length > 0 ? { ghostFrames } : {}),
      },
    });

    if (!res.ok || !res.data) return res as unknown as ApiResult<RunSubmissionResponse>;

    return {
      ok: true,
      status: res.status,
      data: {
        runId: res.data.run.id,
        creditsAwarded: res.data.rewards.totalAwarded,
        totalCredits: res.data.rewards.totalCredits,
      },
    };
  },

  /** GET /api/leaderboards?trackId=&bikeClass=&weather= */
  async fetchLeaderboards(query: {
    trackId: TrackId;
    bikeClass?: string;
    weather: 'dry' | 'wet';
  }): Promise<ApiResult<LeaderboardEntry[]>> {
    await ensureBikeCatalog();

    const weatherParam = toBackendWeather(query.weather);
    const classesToFetch: EngineClassLabel[] =
      query.bikeClass && query.bikeClass !== 'all'
        ? [
            FRONTEND_ID_TO_ENGINE_CLASS[query.bikeClass] ??
              (ALL_ENGINE_CLASSES.includes(query.bikeClass as EngineClassLabel)
                ? (query.bikeClass as EngineClassLabel)
                : '100-150cc'),
          ]
        : ALL_ENGINE_CLASSES;

    const results = await Promise.all(
      classesToFetch.map((cls) => {
        const params = new URLSearchParams({
          trackId: query.trackId,
          bikeClass: cls,
          weather: weatherParam,
          limit: '50',
        });
        return apiFetch<BackendLeaderboardResponseDto>(
          `/api/leaderboards?${params.toString()}`,
          { method: 'GET' },
        );
      }),
    );

    const anyOk = results.find((r) => r.ok && r.data);
    if (!anyOk) {
      return results[0] as unknown as ApiResult<LeaderboardEntry[]>;
    }

    const merged: LeaderboardEntry[] = [];
    for (const r of results) {
      if (!r.ok || !r.data) continue;
      const clsLabel = r.data.bikeClass;
      const defaultFrontendId = ENGINE_CLASS_TO_FRONTEND_ID[clsLabel] ?? 'gp-125';
      for (const e of r.data.entries) {
        const frontendBikeId = frontendIdByBackendId.get(e.bikeId) ?? defaultFrontendId;
        merged.push({
          runId: e.runId,
          rank: e.rank,
          username: e.username,
          bikeId: frontendBikeId,
          bikeClass: getBikeById(frontendBikeId).shortName,
          trackId: query.trackId,
          weather: toFrontendWeather(r.data.weather),
          lapTimeSec: e.lapTimeMs / 1000,
          maxSpeedKmh: e.maxSpeedKmh,
          assistsUsed: {
            autoShift: Boolean(e.assistsUsed.autoShift),
            tc: Boolean(e.assistsUsed.tractionControl),
            abs: Boolean(e.assistsUsed.abs),
          },
          hasGhost: true,
        });
      }
    }

    merged.sort((a, b) => a.lapTimeSec - b.lapTimeSec);
    return {
      ok: true,
      status: 200,
      data: merged.map((entry, idx) => ({ ...entry, rank: idx + 1 })),
    };
  },

  /** GET /api/ghosts/:runId */
  async fetchGhost(
    runId: string,
    meta?: Pick<LeaderboardEntry, 'username' | 'lapTimeSec' | 'bikeId' | 'trackId' | 'weather'>,
  ): Promise<ApiResult<GhostFetchResponse>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(`${getApiBaseUrl()}/api/ghosts/${encodeURIComponent(runId)}`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        let json: unknown = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        return { ok: false, status: res.status, error: extractErrorMessage(json, res.status) };
      }

      const frames = (await res.json()) as BackendGhostFrame[];
      const headerMs = Number(res.headers.get('X-Run-Lap-Time-Ms') || 0);
      const lapTimeSec =
        headerMs > 0 ? headerMs / 1000 : (meta?.lapTimeSec ?? 120);

      return {
        ok: true,
        status: res.status,
        data: {
          runId,
          username: meta?.username,
          lapTimeSec,
          bikeId: meta?.bikeId ?? 'gp-125',
          trackId: meta?.trackId ?? 'technical-gp',
          weather: meta?.weather ?? 'dry',
          ghostTelemetry: Array.isArray(frames) ? fromBackendGhostFrames(frames) : [],
        },
      };
    } catch (err) {
      clearTimeout(timeout);
      return {
        ok: false,
        offline: true,
        error: err instanceof Error ? err.message : 'Failed to fetch ghost',
      };
    }
  },

  /** POST /api/feedback */
  submitFeedback(
    payload: FeedbackPayload,
    token?: string | null,
  ): Promise<ApiResult<{ id: string }>> {
    return apiFetch<{ id: string }>('/api/feedback', {
      method: 'POST',
      token,
      body: {
        rating: payload.rating,
        message: `[${payload.category}] ${payload.message}${payload.resolution ? ` (${payload.resolution})` : ''}`,
        buildVersion: '1.0.0',
        gpuRenderer: payload.webglRenderer,
        browserInfo: payload.userAgent.slice(0, 255),
        graphicsPreset: payload.graphicsPreset,
      },
    });
  },
};
