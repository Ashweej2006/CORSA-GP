import { Client as ColyseusClient, type Room } from 'colyseus.js';
import type { TrackId } from '../engine/track';
import {
  getActiveTestDriveToken,
  getEngineClassForBike,
  getWsBaseUrl,
  resolveBackendBike,
  type EngineClassLabel,
} from './api';

export type MultiplayerPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface MultiplayerRiderSnapshot {
  sessionId: string;
  userId: string;
  username: string;
  bikeId: string;
  bikeSlug: string;
  gridSlot: number;
  ready: boolean;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  leanAngle: number;
  pitch: number;
  speedKmh: number;
  rpm: number;
  wheelieState: number;
  currentLap: number;
  currentSector: number;
  trackProgress: number;
  lastLapTimeMs: number;
  bestLapTimeMs: number;
  totalRaceTimeMs: number;
  finishPosition: number;
  finished: boolean;
  creditsAwarded: number;
}

export interface MultiplayerStanding {
  sessionId: string;
  userId: string;
  username: string;
  bikeSlug: string;
  position: number;
  finished: boolean;
  lapsCompleted: number;
  bestLapTimeMs: number;
  totalRaceTimeMs: number;
  creditsAwarded: number;
  totalCredits: number;
}

export interface MultiplayerRoomSnapshot {
  roomId: string;
  phase: MultiplayerPhase;
  engineClass: EngineClassLabel;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  roomCode: string;
  totalLaps: number;
  countdownSeconds: number;
  raceElapsedMs: number;
  localSessionId: string;
  riders: MultiplayerRiderSnapshot[];
  standings: MultiplayerStanding[] | null;
}

export interface OutgoingTelemetry {
  x: number;
  y: number;
  z: number;
  yaw: number;
  leanAngle: number;
  pitch: number;
  speedKmh: number;
  rpm: number;
  wheelieState: number;
  trackProgress: number;
  currentSector: number;
}

const SLUG_TO_FRONTEND_ID: Record<string, string> = {
  'aprilia-rs125-gp': 'gp-125',
  'yamaha-r3-cup': 'ss-300',
  'triumph-daytona-675r': 'moto2-600',
  'thruxton-650-cafe': 'cafe-650',
  'ducati-gp26-factory': 'motogp-1000',
  'tiger-1200-rally-adv': 'adv-1200',
  'hayabusa-1300r-hyper': 'hyper-1300',
};

const ENGINE_CLASS_TO_ROOM_NAME: Record<EngineClassLabel, string> = {
  '100-150cc': 'race_100-150cc',
  '250-400cc': 'race_250-400cc',
  '600-750cc': 'race_600-750cc',
  '1000cc': 'race_1000cc',
  '1300cc+': 'race_1300cc_plus',
};

export function mapSlugToFrontendBikeId(slug: string, fallback = 'gp-125'): string {
  return SLUG_TO_FRONTEND_ID[slug] ?? fallback;
}

export class MultiplayerSessionManager {
  private client: ColyseusClient | null = null;
  private room: Room<any> | null = null;
  private standings: MultiplayerStanding[] | null = null;
  private lastTelemetrySentAt = 0;
  private listeners = new Set<(snap: MultiplayerRoomSnapshot | null) => void>();

  public subscribe(cb: (snap: MultiplayerRoomSnapshot | null) => void): () => void {
    this.listeners.add(cb);
    cb(this.getSnapshot());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const cb of this.listeners) {
      cb(snap);
    }
  }

  public isConnected(): boolean {
    return this.room !== null;
  }

  public getSnapshot(): MultiplayerRoomSnapshot | null {
    if (!this.room) return null;
    const state = this.room.state as Record<string, any> | undefined;
    if (!state) return null;

    const riders: MultiplayerRiderSnapshot[] = [];
    if (state.riders && typeof state.riders.forEach === 'function') {
      state.riders.forEach((r: Record<string, any>) => {
        riders.push({
          sessionId: String(r.sessionId ?? ''),
          userId: String(r.userId ?? ''),
          username: String(r.username ?? ''),
          bikeId: mapSlugToFrontendBikeId(String(r.bikeSlug ?? ''), 'gp-125'),
          bikeSlug: String(r.bikeSlug ?? ''),
          gridSlot: Number(r.gridSlot ?? 0),
          ready: Boolean(r.ready),
          connected: Boolean(r.connected ?? true),
          x: Number(r.x ?? 0),
          y: Number(r.y ?? 0),
          z: Number(r.z ?? 0),
          yaw: Number(r.yaw ?? 0),
          leanAngle: Number(r.leanAngle ?? 0),
          pitch: Number(r.pitch ?? 0),
          speedKmh: Number(r.speedKmh ?? 0),
          rpm: Number(r.rpm ?? 0),
          wheelieState: Number(r.wheelieState ?? 0),
          currentLap: Number(r.currentLap ?? 1),
          currentSector: Number(r.currentSector ?? 0),
          trackProgress: Number(r.trackProgress ?? 0),
          lastLapTimeMs: Number(r.lastLapTimeMs ?? 0),
          bestLapTimeMs: Number(r.bestLapTimeMs ?? 0),
          totalRaceTimeMs: Number(r.totalRaceTimeMs ?? 0),
          finishPosition: Number(r.finishPosition ?? 0),
          finished: Boolean(r.finished),
          creditsAwarded: Number(r.creditsAwarded ?? 0),
        });
      });
    }

    riders.sort((a, b) => a.gridSlot - b.gridSlot);

    return {
      roomId: this.room.roomId,
      phase: (state.phase as MultiplayerPhase) ?? 'lobby',
      engineClass: (state.engineClass as EngineClassLabel) ?? '100-150cc',
      trackId: (state.trackId as TrackId) ?? 'technical-gp',
      weather: state.weather === 'heavy_rain' ? 'wet' : 'dry',
      roomCode: String(state.roomCode ?? ''),
      totalLaps: Number(state.totalLaps ?? 3),
      countdownSeconds: Number(state.countdownSeconds ?? 0),
      raceElapsedMs: Number(state.raceElapsedMs ?? 0),
      localSessionId: this.room.sessionId,
      riders,
      standings: this.standings,
    };
  }

  public async joinPublicMatchmaking(params: {
    token: string;
    frontendBikeId: string;
    trackId: TrackId;
    weather: 'dry' | 'wet';
    totalLaps?: number;
  }): Promise<MultiplayerRoomSnapshot> {
    await this.leave();

    const resolved = await resolveBackendBike(params.frontendBikeId);
    if (!resolved) {
      throw new Error('Backend bike catalog unavailable. Start backend server first.');
    }

    const engineClass = getEngineClassForBike(params.frontendBikeId);
    const roomName = ENGINE_CLASS_TO_ROOM_NAME[engineClass];
    const testDriveToken = getActiveTestDriveToken(params.frontendBikeId);

    const client = new ColyseusClient(getWsBaseUrl());
    this.client = client;
    const room = await client.joinOrCreate(roomName, {
      token: params.token,
      bikeId: resolved.backendId,
      ...(testDriveToken ? { testDriveToken } : {}),
      trackId: params.trackId,
      weather: params.weather === 'wet' ? 'heavy_rain' : 'dry',
      totalLaps: params.totalLaps ?? 3,
    });

    await this.attachRoom(room);
    return this.getSnapshot()!;
  }

  public async createPrivateRoom(params: {
    token: string;
    frontendBikeId: string;
    trackId: TrackId;
    weather: 'dry' | 'wet';
    roomCode?: string;
    totalLaps?: number;
  }): Promise<MultiplayerRoomSnapshot> {
    await this.leave();

    const resolved = await resolveBackendBike(params.frontendBikeId);
    if (!resolved) {
      throw new Error('Backend bike catalog unavailable. Start backend server first.');
    }

    const engineClass = getEngineClassForBike(params.frontendBikeId);
    const testDriveToken = getActiveTestDriveToken(params.frontendBikeId);

    const client = new ColyseusClient(getWsBaseUrl());
    this.client = client;
    const room = await client.create('race_private', {
      token: params.token,
      bikeId: resolved.backendId,
      ...(testDriveToken ? { testDriveToken } : {}),
      engineClass,
      trackId: params.trackId,
      weather: params.weather === 'wet' ? 'heavy_rain' : 'dry',
      totalLaps: params.totalLaps ?? 3,
      ...(params.roomCode?.trim() ? { roomCode: params.roomCode.trim().toUpperCase() } : {}),
    });

    await this.attachRoom(room);
    return this.getSnapshot()!;
  }

  public async joinPrivateRoom(params: {
    token: string;
    frontendBikeId: string;
    roomCode: string;
  }): Promise<MultiplayerRoomSnapshot> {
    await this.leave();

    const resolved = await resolveBackendBike(params.frontendBikeId);
    if (!resolved) {
      throw new Error('Backend bike catalog unavailable. Start backend server first.');
    }

    const testDriveToken = getActiveTestDriveToken(params.frontendBikeId);
    const client = new ColyseusClient(getWsBaseUrl());
    this.client = client;

    const room = await client.join('race_private', {
      token: params.token,
      bikeId: resolved.backendId,
      ...(testDriveToken ? { testDriveToken } : {}),
      roomCode: params.roomCode.trim().toUpperCase(),
    });

    await this.attachRoom(room);
    return this.getSnapshot()!;
  }

  private attachRoom(room: Room<any>): Promise<void> {
    this.room = room;
    this.standings = null;

    const initialStateReady = new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      room.onStateChange.once(() => {
        this.emit();
        done();
      });
      setTimeout(done, 1500);
    });

    room.onStateChange(() => {
      this.emit();
    });

    room.onMessage('welcome', () => {
      this.emit();
    });

    room.onMessage('race_start', () => {
      this.emit();
    });

    room.onMessage('rider_finished', () => {
      this.emit();
    });

    room.onMessage('race_results', (payload: { standings?: MultiplayerStanding[] }) => {
      if (Array.isArray(payload?.standings)) {
        this.standings = payload.standings;
      }
      this.emit();
    });

    room.onMessage('lap_rejected', () => {
      this.emit();
    });

    room.onLeave(() => {
      this.room = null;
      this.client = null;
      this.emit();
    });

    return initialStateReady;
  }

  public setReady(ready: boolean): void {
    this.room?.send('ready', { ready });
  }

  public forceStart(): void {
    this.room?.send('force_start');
  }

  public sendTelemetry20Hz(data: OutgoingTelemetry): void {
    if (!this.room) return;
    const now = performance.now();
    if (now - this.lastTelemetrySentAt < 48) return;
    this.lastTelemetrySentAt = now;
    this.room.send('telemetry', data);
  }

  public sendSectorCheckpoint(sector: number): void {
    this.room?.send('sector_checkpoint', { sector });
  }

  public sendLapComplete(lapTimeMs: number): void {
    this.room?.send('lap_complete', { lapTimeMs: Math.round(lapTimeMs) });
  }

  public async leave(): Promise<void> {
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.standings = null;
      try {
        await r.leave();
      } catch {
        // Ignore close errors
      }
      this.emit();
    }
    this.client = null;
  }
}

export const multiplayerManager = new MultiplayerSessionManager();
