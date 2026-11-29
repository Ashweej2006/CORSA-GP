import { useMemo } from 'react';
import {
  Camera,
  CloudRain,
  Gamepad2,
  Pause,
  RotateCcw,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getCircuit, type TrackId } from '../engine/track';
import { TOTAL_SESSION_LAPS, type PhysicsAssists } from '../engine/physics';
import type { CameraMode } from '../scene/cameraRig';
import type { HudTelemetry } from './GameCanvas';

interface RacingHudProps {
  telemetry: HudTelemetry;
  trackId: TrackId;
  bikeShortName: string;
  cameraMode: CameraMode;
  assists: PhysicsAssists;
  muted: boolean;
  touchEnabled: boolean;
  showFpsOverlay: boolean;
  isTestDrive: boolean;
  onToggleCamera: () => void;
  onToggleWeather: () => void;
  onToggleTouch: () => void;
  onToggleMute: () => void;
  onResetBike: () => void;
  onTogglePause: () => void;
}

function formatTimer(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(2)}`;
}

function formatSector(sec: number | null): string {
  if (sec === null) return '--.-';
  return `${sec.toFixed(1)}s`;
}

export function RacingHud({
  telemetry,
  trackId,
  bikeShortName,
  cameraMode,
  assists,
  muted,
  touchEnabled,
  showFpsOverlay,
  isTestDrive,
  onToggleCamera,
  onToggleWeather,
  onToggleTouch,
  onToggleMute,
  onResetBike,
  onTogglePause,
}: RacingHudProps) {
  const circuit = useMemo(() => getCircuit(trackId), [trackId]);

  const radarData = useMemo(() => {
    const { minX, maxX, minZ, maxZ } = circuit.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const pad = 12;
    const size = 92;
    const scale = (size - pad * 2) / Math.max(spanX, spanZ);
    const offsetX = (size - spanX * scale) * 0.5;
    const offsetY = (size - spanZ * scale) * 0.5;

    const toSvg = (x: number, z: number) => ({
      x: offsetX + (x - minX) * scale,
      y: offsetY + (z - minZ) * scale,
    });

    const pts: string[] = [];
    for (let i = 0; i < circuit.samples.length; i += 4) {
      const p = toSvg(circuit.samples[i].pos.x, circuit.samples[i].pos.z);
      pts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    pts.push('Z');
    return { path: pts.join(' '), toSvg, size };
  }, [circuit]);

  const bikeDot = radarData.toSvg(telemetry.bikeX, telemetry.bikeZ);
  const ghostDot =
    telemetry.ghostX !== null && telemetry.ghostZ !== null
      ? radarData.toSvg(telemetry.ghostX, telemetry.ghostZ)
      : null;

  const rpmRatio = Math.max(0, Math.min(1, telemetry.rpm / Math.max(1, telemetry.redlineRpm)));
  const shiftZone = telemetry.rpm >= telemetry.shiftRpm * 0.96;
  const gripPct = Math.min(100, Math.round(telemetry.gripUsage * 100));
  const gripCritical = telemetry.gripUsage > 0.95;
  const gripWarm = telemetry.gripUsage > 0.78 && !gripCritical;

  const leanClamped = Math.max(-65, Math.min(65, telemetry.leanDeg));
  const corner = telemetry.upcomingCorner;

  const blurClick = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn();
  };

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none p-3 sm:p-4 flex flex-col justify-between"
      aria-label="Racing telemetry HUD"
    >
      {/* TOP ROW: Lap/Sector Timer | Pacenote Braking Cue | Utility Icon Strip */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Lap, Timer & Sector Splits */}
        <div
          className="bg-[#0a0d13]/85 border border-zinc-800/90 rounded px-2.5 sm:px-3 py-1.5 sm:py-2 min-w-[116px] sm:min-w-[205px] shrink-0"
          data-testid="hud-timing"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-[11px] sm:text-xs font-semibold tracking-wider text-zinc-400 whitespace-nowrap">
              LAP{' '}
              <span className="text-white text-sm sm:text-base font-bold font-mono-num">
                {telemetry.lap}/{TOTAL_SESSION_LAPS}
              </span>
            </span>
            <span className="hidden sm:inline text-[11px] text-zinc-400 truncate max-w-[105px]">
              {isTestDrive ? 'TEST DRIVE' : bikeShortName}
            </span>
          </div>

          <div
            className="font-mono-num text-lg sm:text-2xl font-bold text-white leading-tight mt-0.5"
            aria-label="Current lap time"
          >
            {formatTimer(telemetry.lapTimeSec)}
          </div>

          <div className="hidden sm:flex items-center justify-between text-[11px] text-zinc-400 mt-1 pt-1 border-t border-zinc-800/80 font-mono-num">
            <span>S1 {formatSector(telemetry.currentSectors.s1)}</span>
            <span>S2 {formatSector(telemetry.currentSectors.s2)}</span>
            <span>S3 {formatSector(telemetry.currentSectors.s3)}</span>
          </div>

          {telemetry.bestLapSec !== null && (
            <div className="text-[11px] text-amber-400 font-mono-num mt-0.5">
              BEST {formatTimer(telemetry.bestLapSec)}
            </div>
          )}
          {telemetry.penaltySec > 0 && (
            <div className="text-[11px] text-red-400 font-mono-num mt-0.5">
              PENALTY +{telemetry.penaltySec.toFixed(1)}s
            </div>
          )}
        </div>

        {/* Top-Center: Contextual Pacenote Braking-Zone Cue / Alerts */}
        <div className="flex flex-col items-center gap-1.5 max-w-[260px]">
          {telemetry.wrongWay && (
            <div
              role="alert"
              className="bg-red-700/95 border border-red-400 text-white font-display font-bold text-sm px-3.5 py-1 rounded tracking-wider"
            >
              WRONG WAY · PRESS R TO RESET
            </div>
          )}

          {telemetry.crashBanner && (
            <div
              role="alert"
              className="bg-amber-600/95 border border-amber-300 text-zinc-950 font-display font-bold text-xs sm:text-sm px-3 py-1 rounded tracking-wide"
            >
              {telemetry.crashBanner}
            </div>
          )}

          {corner && !telemetry.wrongWay && (
            <div
              data-testid="hud-pacenote"
              className={`rounded px-3 py-1.5 border flex items-center gap-2.5 transition-colors ${
                corner.brakeAlert
                  ? 'bg-red-950/92 border-red-500 text-white'
                  : 'bg-[#0a0d13]/85 border-zinc-700/90 text-zinc-100'
              }`}
            >
              <div
                className={`w-9 h-9 rounded flex flex-col items-center justify-center font-display font-bold leading-none shrink-0 ${
                  corner.brakeAlert ? 'bg-red-600 text-white' : 'bg-amber-500 text-zinc-950'
                }`}
              >
                <span className="text-base leading-none">
                  {corner.zone.direction === 'L' ? '◄' : '►'}
                </span>
                <span className="text-[11px]">
                  {corner.zone.direction}
                  {corner.zone.severity}
                </span>
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display text-xs font-bold tracking-wide truncate">
                    {corner.brakeAlert ? 'BRAKE NOW' : corner.zone.name}
                  </span>
                  <span className="font-mono-num text-xs font-bold text-amber-400 shrink-0">
                    {corner.distanceToTurnInM > 0 ? `${corner.distanceToTurnInM}m` : 'APEX'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-300 font-mono-num">
                  Target ~{corner.zone.suggestedSpeedKmh} km/h
                  {corner.markerMeters ? ` · ${corner.markerMeters}m board` : ''}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Compact Square Utility Buttons + Optional FPS Overlay */}
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
            {telemetry.gamepadConnected && (
              <div
                className="hidden md:flex items-center gap-1 px-2 h-9 rounded bg-[#0a0d13]/85 border border-zinc-700 text-[11px] text-emerald-400"
                title={telemetry.gamepadName}
              >
                <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>PAD</span>
              </div>
            )}

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onToggleCamera)}
              aria-label={`Switch camera view (current: ${cameraMode})`}
              title="Toggle Helmet / Chase Camera [C]"
              className="w-8 h-8 sm:w-auto sm:h-9 sm:px-2.5 rounded bg-[#0a0d13]/85 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{cameraMode === 'helmet' ? 'Helmet' : 'Chase'}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onToggleWeather)}
              aria-label={assists.wetMode ? 'Switch to dry track' : 'Switch to heavy rain mode'}
              title="Toggle Dry / Heavy Rain"
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded border flex items-center justify-center cursor-pointer ${
                assists.wetMode
                  ? 'bg-sky-600/90 border-sky-400 text-white'
                  : 'bg-[#0a0d13]/85 hover:bg-zinc-800 border-zinc-700/90 text-zinc-100'
              }`}
            >
              {assists.wetMode ? (
                <CloudRain className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              ) : (
                <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onToggleTouch)}
              aria-label={touchEnabled ? 'Hide touch controls' : 'Show touch controls'}
              title="Toggle On-Screen Touch Controls"
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded border flex items-center justify-center cursor-pointer ${
                touchEnabled
                  ? 'bg-amber-500/90 border-amber-300 text-zinc-950'
                  : 'bg-[#0a0d13]/85 hover:bg-zinc-800 border-zinc-700/90 text-zinc-100'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onResetBike)}
              aria-label="Reset bike to track (+5s penalty)"
              title="Reset to Track [R] (+5s)"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded bg-[#0a0d13]/85 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onToggleMute)}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title="Mute / Unmute [M]"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded bg-[#0a0d13]/85 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 flex items-center justify-center cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-400" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={blurClick(onTogglePause)}
              aria-label="Pause session"
              title="Pause [P / Esc]"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded bg-[#0a0d13]/85 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 flex items-center justify-center cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Optional Live FPS & Active Resolution Corner Readout (enabled via Settings) */}
          {showFpsOverlay && (
            <div
              data-testid="hud-fps-overlay"
              className="bg-[#0a0d13]/88 border border-zinc-800 rounded px-2 py-0.5 text-[11px] font-mono-num text-emerald-400"
            >
              {telemetry.fps} FPS · {telemetry.activeWidth}×{telemetry.activeHeight} (
              {Math.round(telemetry.resolutionScale * 100)}%)
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM ROW: Mini Circuit Radar (Bottom-Left) | Compact Motorsport Telemetry Cluster (Bottom-Right) */}
      <div
        className={`flex items-end justify-between gap-3 ${touchEnabled ? 'mb-[102px] sm:mb-24' : ''}`}
      >
        {/* Bottom-Left: Minimal Circuit Radar */}
        <div
          className="hidden sm:flex flex-col items-center bg-[#0a0d13]/82 border border-zinc-800/90 rounded p-2"
          aria-hidden="true"
        >
          <svg width={radarData.size} height={radarData.size} viewBox={`0 0 ${radarData.size} ${radarData.size}`}>
            <path
              d={radarData.path}
              fill="none"
              stroke="#3f4654"
              strokeWidth="4.5"
              strokeLinejoin="round"
            />
            <path
              d={radarData.path}
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {ghostDot && (
              <circle cx={ghostDot.x} cy={ghostDot.y} r="3.5" fill="#38bdf8" stroke="#0c4a6e" strokeWidth="1" />
            )}
            <circle cx={bikeDot.x} cy={bikeDot.y} r="4" fill="#ef4444" stroke="#ffffff" strokeWidth="1.5" />
          </svg>
          <div className="text-[10px] text-zinc-400 font-mono-num mt-0.5">
            {assists.wetMode ? 'HEAVY RAIN' : 'DRY TRACK'}
          </div>
          {telemetry.ghostActiveLabel && (
            <div className="text-[9px] text-sky-400 font-mono-num truncate max-w-[92px]">
              GHOST: {telemetry.ghostActiveLabel}
            </div>
          )}
        </div>

        {/* Bottom-Right: MotoGP Telemetry Cluster */}
        <div
          data-testid="hud-telemetry"
          className="ml-auto bg-[#0a0d13]/88 border border-zinc-800/90 rounded-md px-3.5 py-2.5 w-[248px] sm:w-[278px]"
        >
          {/* 12-LED Shift Light Strip */}
          <div className="grid grid-cols-12 gap-1 mb-2" aria-hidden="true">
            {Array.from({ length: 12 }).map((_, idx) => {
              const threshold = 0.56 + (idx / 11) * 0.42;
              const lit = rpmRatio >= threshold;
              let color = 'bg-zinc-800';
              if (lit) {
                if (idx >= 9) color = shiftZone ? 'bg-red-500' : 'bg-red-600';
                else if (idx >= 5) color = 'bg-amber-400';
                else color = 'bg-emerald-500';
              }
              return <div key={idx} className={`h-1.5 rounded-[1px] ${color}`} />;
            })}
          </div>

          {/* Primary Speed, Gear & RPM */}
          <div className="flex items-center justify-between gap-2">
            <div className="w-12 h-14 rounded bg-zinc-900 border border-zinc-700 flex flex-col items-center justify-center shrink-0">
              <span className="text-[9px] text-zinc-400 font-display leading-none">GEAR</span>
              <span
                data-testid="hud-gear"
                className="font-display text-3xl font-bold text-amber-400 leading-none mt-0.5 font-mono-num"
              >
                {telemetry.gear}
              </span>
            </div>

            <div className="flex-1 text-right pr-1">
              <div
                data-testid="hud-speed"
                className="font-mono-num text-3xl sm:text-4xl font-bold text-white leading-none hud-text-shadow"
              >
                {Math.round(telemetry.speedKmh)}
              </div>
              <div className="flex items-center justify-end gap-2 mt-1">
                <span className="font-mono-num text-[11px] text-zinc-400">
                  {Math.round(telemetry.rpm).toLocaleString()} rpm
                </span>
                <span className="text-[10px] font-display font-semibold text-zinc-400">KM/H</span>
              </div>
            </div>
          </div>

          {/* Continuous RPM Bar */}
          <div className="w-full h-1.5 bg-zinc-900 rounded-sm overflow-hidden mt-2">
            <div
              className={`h-full ${
                rpmRatio > 0.9 ? 'bg-red-500' : rpmRatio > 0.72 ? 'bg-amber-400' : 'bg-zinc-200'
              }`}
              style={{ width: `${Math.round(rpmRatio * 100)}%` }}
            />
          </div>

          {/* Live Lean-Angle Gauge + Tire Grip / Temp */}
          <div className="grid grid-cols-2 gap-2.5 mt-2.5 pt-2 border-t border-zinc-800/90 items-center">
            <div className="flex items-center gap-2">
              <svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true" className="shrink-0">
                <path
                  d="M 5 26 A 18 18 0 0 1 41 26"
                  fill="none"
                  stroke="#27272a"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <line x1="23" y1="26" x2="23" y2="8" stroke="#3f3f46" strokeWidth="1" />
                <g transform={`rotate(${leanClamped}, 23, 26)`}>
                  <line
                    x1="23"
                    y1="26"
                    x2="23"
                    y2="7"
                    stroke={Math.abs(leanClamped) > telemetry.maxLeanDeg * 0.85 ? '#ef4444' : '#f59e0b'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle cx="23" cy="26" r="2.5" fill="#f8fafc" />
                </g>
              </svg>
              <div>
                <div className="text-[10px] text-zinc-400 leading-none">LEAN</div>
                <div
                  data-testid="hud-lean"
                  className="font-mono-num text-sm font-bold text-white leading-tight mt-0.5"
                >
                  {Math.round(Math.abs(telemetry.leanDeg))}°
                  <span className="text-[10px] text-zinc-400 ml-0.5">
                    {telemetry.leanDeg > 2 ? 'R' : telemetry.leanDeg < -2 ? 'L' : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] leading-none">
                <span className="text-zinc-400">GRIP</span>
                <span className="font-mono-num text-zinc-200">
                  {Math.round(telemetry.tireTempC)}°C
                </span>
              </div>
              <div className="w-full h-1.5 bg-zinc-900 rounded-sm overflow-hidden">
                <div
                  className={`h-full ${
                    gripCritical ? 'bg-red-500' : gripWarm ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${gripPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono-num leading-none">
                <span className={gripCritical ? 'text-red-400 font-semibold' : 'text-zinc-400'}>
                  {telemetry.rearSlide > 0.12 ? 'SLIDE' : `${gripPct}%`}
                </span>
                <div className="flex gap-1">
                  {telemetry.tcActive && <span className="text-amber-400 font-bold">TC</span>}
                  {telemetry.antiWheelieActive && (
                    <span className="text-orange-400 font-bold">AW</span>
                  )}
                  {telemetry.absActive && <span className="text-sky-400 font-bold">ABS</span>}
                  {telemetry.wheelieDeg > 6 && (
                    <span className="text-red-400 font-bold">
                      W {Math.round(telemetry.wheelieDeg)}°
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
