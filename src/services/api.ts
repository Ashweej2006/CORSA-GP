import type { BikeSpec } from '../data/bikes';
import type { CompressedGhostSample } from '../engine/ghost';
import type { AuthUser, PlayerProgressState } from '../engine/progression';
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

const DEFAULT_API_BASE_URL = 'http://localhost:4000';
const REQUEST_TIMEOUT_MS = 2600;

export function getApiBaseUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return (envUrl && envUrl.trim().length > 0 ? envUrl.trim() : DEFAULT_API_BASE_URL).replace(/\/+$/, '');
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
      const msg =
        json && typeof json === 'object' && 'error' in json
          ? String((json as { error: unknown }).error)
          : json && typeof json === 'object' && 'message' in json
            ? String((json as { message: unknown }).message)
            : `Server error (${res.status})`;
      return { ok: false, status: res.status, error: msg };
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

export const corsaApi = {
  /** POST /api/auth/register */
  register(payload: { username: string; email: string; password: string }): Promise<ApiResult<AuthResponse>> {
    return apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: payload,
    });
  },

  /** POST /api/auth/login */
  login(payload: { email: string; password: string }): Promise<ApiResult<AuthResponse>> {
    return apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: payload,
    });
  },

  /** POST /api/auth/migrate-guest */
  migrateGuest(
    token: string,
    progress: Pick<PlayerProgressState, 'credits' | 'ownedBikeIds' | 'bestLaps'>,
  ): Promise<ApiResult<GarageResponse>> {
    return apiFetch<GarageResponse>('/api/auth/migrate-guest', {
      method: 'POST',
      token,
      body: {
        credits: progress.credits,
        ownedBikeIds: progress.ownedBikeIds,
        bestLaps: progress.bestLaps,
      },
    });
  },

  /** GET /api/bikes */
  fetchBikes(): Promise<ApiResult<Partial<BikeSpec>[]>> {
    return apiFetch<Partial<BikeSpec>[]>('/api/bikes', { method: 'GET' });
  },

  /** GET /api/garage */
  fetchGarage(token: string): Promise<ApiResult<GarageResponse>> {
    return apiFetch<GarageResponse>('/api/garage', { method: 'GET', token });
  },

  /** POST /api/garage/unlock */
  unlockBike(token: string, bikeId: string): Promise<ApiResult<GarageResponse>> {
    return apiFetch<GarageResponse>('/api/garage/unlock', {
      method: 'POST',
      token,
      body: { bikeId },
    });
  },

  /** POST /api/garage/test-drive */
  requestTestDrive(
    token: string,
    bikeId: string,
  ): Promise<ApiResult<{ bikeId: string; testDrivesRemaining: Record<string, number> }>> {
    return apiFetch<{ bikeId: string; testDrivesRemaining: Record<string, number> }>(
      '/api/garage/test-drive',
      {
        method: 'POST',
        token,
        body: { bikeId },
      },
    );
  },

  /** POST /api/runs */
  submitRun(
    payload: RunSubmissionPayload,
    token?: string | null,
  ): Promise<ApiResult<RunSubmissionResponse>> {
    return apiFetch<RunSubmissionResponse>('/api/runs', {
      method: 'POST',
      token,
      body: payload,
    });
  },

  /** GET /api/leaderboards?trackId=&bikeClass=&weather= */
  fetchLeaderboards(query: {
    trackId: TrackId;
    bikeClass?: string;
    weather: 'dry' | 'wet';
  }): Promise<ApiResult<LeaderboardEntry[]>> {
    const params = new URLSearchParams({
      trackId: query.trackId,
      bikeClass: query.bikeClass ?? '',
      weather: query.weather,
    });
    return apiFetch<LeaderboardEntry[]>(`/api/leaderboards?${params.toString()}`, {
      method: 'GET',
    });
  },

  /** GET /api/ghosts/:runId */
  fetchGhost(runId: string): Promise<ApiResult<GhostFetchResponse>> {
    return apiFetch<GhostFetchResponse>(`/api/ghosts/${encodeURIComponent(runId)}`, {
      method: 'GET',
    });
  },

  /** POST /api/feedback */
  submitFeedback(
    payload: FeedbackPayload,
    token?: string | null,
  ): Promise<ApiResult<{ received: boolean }>> {
    return apiFetch<{ received: boolean }>('/api/feedback', {
      method: 'POST',
      token,
      body: payload,
    });
  },
};
