export type GraphicsMode = 'classic' | 'realistic';

export interface GraphicsFlags {
  shadows: boolean;
  wetReflections: boolean;
  roadDetailTrees: boolean;
  antialiasing: boolean;
  particles: boolean;
  skybox: boolean;
  resolutionScale: number; // 1.0 -> 0.85 -> 0.72 -> 0.60
}

export interface GraphicsSettings {
  mode: GraphicsMode;
  autoOptimize: boolean;
  targetFps: number; // 30..120, default 45
  showFpsOverlay: boolean;
}

export type OptimizationStepKey =
  | 'shadows'
  | 'wetReflections'
  | 'roadDetailTrees'
  | 'antialiasing'
  | 'resolutionScale';

export interface AutoOptimizeSnapshot {
  fps: number;
  avgFrameTimeMs: number;
  targetFps: number;
  mode: GraphicsMode;
  autoOptimize: boolean;
  flags: GraphicsFlags;
  degradationLevel: number; // 0 = full preset quality, up to 7
  lastAction: string | null;
}

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  mode: 'realistic',
  autoOptimize: true,
  targetFps: 45,
  showFpsOverlay: false,
};

export const RESOLUTION_STEPS = [1.0, 0.85, 0.72, 0.6] as const;

export function getBaseFlagsForMode(mode: GraphicsMode, isSoftwareGl = false): GraphicsFlags {
  if (mode === 'classic') {
    return {
      shadows: false,
      wetReflections: false,
      roadDetailTrees: false,
      antialiasing: false,
      particles: false,
      skybox: false,
      resolutionScale: 0.85,
    };
  }
  return {
    shadows: !isSoftwareGl,
    wetReflections: true,
    roadDetailTrees: true,
    antialiasing: !isSoftwareGl,
    particles: true,
    skybox: true,
    resolutionScale: 1.0,
  };
}

/**
 * Auto-Optimize Graphics Governor.
 *
 * Monitors a rolling window of frame deltas against a configurable Target FPS
 * (default 45 FPS, slider up to 120 FPS). When FPS drops below target, toggles
 * optimizations strictly in order before scaling down canvas resolution:
 *   1. shadows -> off
 *   2. wetReflections -> off
 *   3. roadDetailTrees -> off
 *   4. antialiasing -> off
 *   5. resolutionScale -> step down (1.0 -> 0.85 -> 0.72 -> 0.60)
 */
export class AutoOptimizeGovernor {
  private settings: GraphicsSettings;
  private isSoftwareGl: boolean;
  private baseFlags: GraphicsFlags;
  private flags: GraphicsFlags;

  private frameTimesMs: number[] = [];
  private readonly maxWindow = 45;
  private lastAdjustMs = 0;
  private lowStreakMs = 0;
  private highStreakMs = 0;
  private lastAction: string | null = null;
  private degradationLevel = 0;

  constructor(settings: GraphicsSettings = DEFAULT_GRAPHICS_SETTINGS, isSoftwareGl = false) {
    this.settings = { ...settings };
    this.isSoftwareGl = isSoftwareGl;
    this.baseFlags = getBaseFlagsForMode(settings.mode, isSoftwareGl);
    this.flags = { ...this.baseFlags };
  }

  public updateSettings(next: GraphicsSettings): boolean {
    const modeChanged = next.mode !== this.settings.mode;
    const autoTurnedOff = this.settings.autoOptimize && !next.autoOptimize;
    this.settings = {
      ...next,
      targetFps: Math.max(30, Math.min(120, Math.round(next.targetFps))),
    };

    if (modeChanged || autoTurnedOff) {
      this.baseFlags = getBaseFlagsForMode(this.settings.mode, this.isSoftwareGl);
      this.flags = { ...this.baseFlags };
      this.degradationLevel = 0;
      this.lowStreakMs = 0;
      this.highStreakMs = 0;
      this.lastAction = modeChanged
        ? `Switched to ${this.settings.mode === 'classic' ? 'Classic' : 'Realistic'} preset`
        : 'Reset graphics to preset baseline';
      return true;
    }
    return false;
  }

  public getFlags(): GraphicsFlags {
    return { ...this.flags };
  }

  public getSettings(): GraphicsSettings {
    return { ...this.settings };
  }

  /**
   * Record one rendered frame delta (in milliseconds).
   * Returns `{ changed: true }` whenever active GraphicsFlags were mutated so the
   * WebGL renderer can apply only the delta without restarting the physics loop.
   */
  public recordFrame(frameDeltaMs: number, nowMs: number): { changed: boolean; snapshot: AutoOptimizeSnapshot } {
    const clampedMs = Math.max(2, Math.min(250, frameDeltaMs));
    this.frameTimesMs.push(clampedMs);
    if (this.frameTimesMs.length > this.maxWindow) {
      this.frameTimesMs.shift();
    }

    const avgMs =
      this.frameTimesMs.reduce((sum, v) => sum + v, 0) / Math.max(1, this.frameTimesMs.length);
    const fps = Math.min(240, 1000 / Math.max(1, avgMs));

    let changed = false;
    if (this.settings.autoOptimize && this.frameTimesMs.length >= 15) {
      const target = this.settings.targetFps;
      const cooldownElapsed = nowMs - this.lastAdjustMs >= 1800;

      if (fps < target * 0.92) {
        this.lowStreakMs += clampedMs;
        this.highStreakMs = 0;
        if (cooldownElapsed && this.lowStreakMs >= 1200) {
          const action = this.stepDownOneOptimization();
          if (action) {
            this.lastAction = action;
            this.lastAdjustMs = nowMs;
            this.lowStreakMs = 0;
            this.degradationLevel += 1;
            changed = true;
          }
        }
      } else if (fps > target * 1.18 && this.degradationLevel > 0) {
        this.highStreakMs += clampedMs;
        this.lowStreakMs = 0;
        if (cooldownElapsed && this.highStreakMs >= 5000) {
          const action = this.stepUpOneOptimization();
          if (action) {
            this.lastAction = action;
            this.lastAdjustMs = nowMs;
            this.highStreakMs = 0;
            this.degradationLevel = Math.max(0, this.degradationLevel - 1);
            changed = true;
          }
        }
      } else {
        this.lowStreakMs = Math.max(0, this.lowStreakMs - clampedMs * 0.5);
        this.highStreakMs = Math.max(0, this.highStreakMs - clampedMs * 0.5);
      }
    }

    return {
      changed,
      snapshot: {
        fps: Math.round(fps),
        avgFrameTimeMs: Number(avgMs.toFixed(1)),
        targetFps: this.settings.targetFps,
        mode: this.settings.mode,
        autoOptimize: this.settings.autoOptimize,
        flags: { ...this.flags },
        degradationLevel: this.degradationLevel,
        lastAction: this.lastAction,
      },
    };
  }

  /**
   * Exact required degradation order:
   * shadows -> wetReflections -> roadDetailTrees -> antialiasing -> resolutionScale
   */
  private stepDownOneOptimization(): string | null {
    if (this.flags.shadows) {
      this.flags.shadows = false;
      return 'Auto-Optimize: Disabled shadows';
    }
    if (this.flags.wetReflections) {
      this.flags.wetReflections = false;
      return 'Auto-Optimize: Disabled wet reflections';
    }
    if (this.flags.roadDetailTrees) {
      this.flags.roadDetailTrees = false;
      this.flags.particles = false;
      return 'Auto-Optimize: Reduced trackside detail & trees';
    }
    if (this.flags.antialiasing) {
      this.flags.antialiasing = false;
      return 'Auto-Optimize: Disabled antialiasing';
    }

    const currIdx = RESOLUTION_STEPS.findIndex((s) => Math.abs(s - this.flags.resolutionScale) < 0.02);
    const nextIdx = currIdx === -1 ? 1 : currIdx + 1;
    if (nextIdx < RESOLUTION_STEPS.length) {
      this.flags.resolutionScale = RESOLUTION_STEPS[nextIdx];
      return `Auto-Optimize: Scaled resolution to ${Math.round(this.flags.resolutionScale * 100)}%`;
    }

    return null;
  }

  /**
   * Reverse ladder: restore resolution first, then AA, detail/trees, wet reflections, shadows,
   * never exceeding the active preset baseline (`baseFlags`).
   */
  private stepUpOneOptimization(): string | null {
    if (this.flags.resolutionScale < this.baseFlags.resolutionScale - 0.01) {
      const currIdx = RESOLUTION_STEPS.findIndex((s) => Math.abs(s - this.flags.resolutionScale) < 0.02);
      const prevIdx = Math.max(0, (currIdx === -1 ? RESOLUTION_STEPS.length - 1 : currIdx) - 1);
      this.flags.resolutionScale = Math.min(this.baseFlags.resolutionScale, RESOLUTION_STEPS[prevIdx]);
      return `Auto-Optimize: Restored resolution to ${Math.round(this.flags.resolutionScale * 100)}%`;
    }
    if (!this.flags.antialiasing && this.baseFlags.antialiasing) {
      this.flags.antialiasing = true;
      return 'Auto-Optimize: Restored antialiasing';
    }
    if (!this.flags.roadDetailTrees && this.baseFlags.roadDetailTrees) {
      this.flags.roadDetailTrees = true;
      this.flags.particles = this.baseFlags.particles;
      return 'Auto-Optimize: Restored trackside detail & trees';
    }
    if (!this.flags.wetReflections && this.baseFlags.wetReflections) {
      this.flags.wetReflections = true;
      return 'Auto-Optimize: Restored wet reflections';
    }
    if (!this.flags.shadows && this.baseFlags.shadows) {
      this.flags.shadows = true;
      return 'Auto-Optimize: Restored shadows';
    }
    return null;
  }
}
