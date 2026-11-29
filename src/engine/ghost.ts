import type { TrackId } from './track';

export interface GhostSample {
  t: number;     // Lap time in seconds
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  pitch: number;
}

/**
 * Compact quantized tuple for efficient localStorage & backend JSON transport:
 * [tMs, xCm, yCm, zCm, yawMrad, leanMrad, pitchMrad]
 */
export type CompressedGhostSample = [number, number, number, number, number, number, number];

export interface GhostRecording {
  id: string;
  label: string;
  lapTimeSec: number;
  bikeId: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  samples: GhostSample[];
}

export interface CompressedGhostPayload {
  id: string;
  label: string;
  lapTimeSec: number;
  bikeId: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  samples: CompressedGhostSample[];
}

export const GHOST_SAMPLE_HZ = 15;
export const GHOST_SAMPLE_INTERVAL_SEC = 1 / GHOST_SAMPLE_HZ;

function shortestAngleLerp(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function compressGhostSamples(samples: GhostSample[]): CompressedGhostSample[] {
  return samples.map((s) => [
    Math.round(s.t * 1000),
    Math.round(s.x * 100),
    Math.round(s.y * 100),
    Math.round(s.z * 100),
    Math.round(s.yaw * 1000),
    Math.round(s.lean * 1000),
    Math.round(s.pitch * 1000),
  ]);
}

export function decompressGhostSamples(packed: CompressedGhostSample[]): GhostSample[] {
  return packed.map(([tMs, xCm, yCm, zCm, yawMrad, leanMrad, pitchMrad]) => ({
    t: tMs / 1000,
    x: xCm / 100,
    y: yCm / 100,
    z: zCm / 100,
    yaw: yawMrad / 1000,
    lean: leanMrad / 1000,
    pitch: pitchMrad / 1000,
  }));
}

export function compressGhostRecording(rec: GhostRecording): CompressedGhostPayload {
  return {
    id: rec.id,
    label: rec.label,
    lapTimeSec: Number(rec.lapTimeSec.toFixed(3)),
    bikeId: rec.bikeId,
    trackId: rec.trackId,
    weather: rec.weather,
    samples: compressGhostSamples(rec.samples),
  };
}

export function decompressGhostRecording(payload: CompressedGhostPayload): GhostRecording {
  return {
    id: payload.id,
    label: payload.label,
    lapTimeSec: payload.lapTimeSec,
    bikeId: payload.bikeId,
    trackId: payload.trackId,
    weather: payload.weather,
    samples: decompressGhostSamples(payload.samples),
  };
}

/**
 * Binary-search & smoothly interpolate a ghost bike's 3D pose at a given lap time.
 */
export function sampleGhostAtTime(samples: GhostSample[], lapTimeSec: number): GhostSample | null {
  const n = samples.length;
  if (n === 0) return null;
  if (n === 1 || lapTimeSec <= samples[0].t) return { ...samples[0] };
  if (lapTimeSec >= samples[n - 1].t) return { ...samples[n - 1] };

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= lapTimeSec) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(0.0001, b.t - a.t);
  const f = Math.max(0, Math.min(1, (lapTimeSec - a.t) / span));

  return {
    t: lapTimeSec,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: shortestAngleLerp(a.yaw, b.yaw, f),
    lean: a.lean + (b.lean - a.lean) * f,
    pitch: a.pitch + (b.pitch - a.pitch) * f,
  };
}

/**
 * 15 Hz telemetry sampler for recording the active lap and preserving the fastest lap ghost.
 */
export class GhostLapRecorder {
  private currentSamples: GhostSample[] = [];
  private bestLapSamples: GhostSample[] = [];
  private bestLapTimeSec: number | null = null;
  private lastSampleLapTime = -1;
  private readonly maxSamplesPerLap = 4500; // 5 minutes at 15 Hz safety cap

  public resetSession(): void {
    this.currentSamples = [];
    this.bestLapSamples = [];
    this.bestLapTimeSec = null;
    this.lastSampleLapTime = -1;
  }

  public startNewLap(): void {
    this.currentSamples = [];
    this.lastSampleLapTime = -1;
  }

  public maybeRecord(sample: GhostSample): void {
    if (this.currentSamples.length >= this.maxSamplesPerLap) return;
    if (
      this.lastSampleLapTime < 0 ||
      sample.t - this.lastSampleLapTime >= GHOST_SAMPLE_INTERVAL_SEC - 0.0005
    ) {
      this.currentSamples.push({ ...sample });
      this.lastSampleLapTime = sample.t;
    }
  }

  public commitCompletedLap(lapTimeSec: number): GhostSample[] | null {
    const completed = this.currentSamples.slice();
    this.currentSamples = [];
    this.lastSampleLapTime = -1;

    if (completed.length < 5) return null;
    if (this.bestLapTimeSec === null || lapTimeSec < this.bestLapTimeSec) {
      this.bestLapTimeSec = lapTimeSec;
      this.bestLapSamples = completed;
      return completed;
    }
    return null;
  }

  public getBestLapGhost(): { lapTimeSec: number; samples: GhostSample[] } | null {
    if (this.bestLapTimeSec === null || this.bestLapSamples.length === 0) return null;
    return {
      lapTimeSec: this.bestLapTimeSec,
      samples: this.bestLapSamples,
    };
  }

  public getCurrentSampleCount(): number {
    return this.currentSamples.length;
  }
}
