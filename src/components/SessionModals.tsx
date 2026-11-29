import { Play, RotateCcw, Flag, Home, Download, Sliders, Coins } from 'lucide-react';
import type { PhysicsAssists } from '../engine/physics';
import type { RunRewardSummary } from '../engine/progression';
import type { HudTelemetry } from './GameCanvas';

interface PauseModalProps {
  bikeName: string;
  trackName: string;
  assists: PhysicsAssists;
  onUpdateAssists: (patch: Partial<PhysicsAssists>) => void;
  onOpenSettings: () => void;
  onResume: () => void;
  onRestart: () => void;
  onExitToTitle: () => void;
}

export function PauseModal({
  bikeName,
  trackName,
  assists,
  onUpdateAssists,
  onOpenSettings,
  onResume,
  onRestart,
  onExitToTitle,
}: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Session paused"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
    >
      <div className="w-full max-w-[390px] bg-[#0e1118] border border-zinc-700 rounded-md p-6 flex flex-col gap-5 shadow-2xl">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-wide">
            SESSION PAUSED
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            {bikeName} · {trackName}
          </p>
        </div>

        {/* Live Assists & Weather Tweaks */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={assists.wetMode}
            onClick={() => onUpdateAssists({ wetMode: !assists.wetMode })}
            className={`py-2 px-3 rounded text-xs font-medium border cursor-pointer ${
              assists.wetMode
                ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
            }`}
          >
            Weather: {assists.wetMode ? 'Heavy Rain' : 'Dry'}
          </button>
          <button
            type="button"
            aria-pressed={assists.autoShift}
            onClick={() => onUpdateAssists({ autoShift: !assists.autoShift })}
            className={`py-2 px-3 rounded text-xs font-medium border cursor-pointer ${
              assists.autoShift
                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
            }`}
          >
            Auto-Shift: {assists.autoShift ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            aria-pressed={assists.tc}
            onClick={() => onUpdateAssists({ tc: !assists.tc })}
            className={`py-2 px-3 rounded text-xs font-medium border cursor-pointer ${
              assists.tc
                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
            }`}
          >
            TC / Anti-Wheelie: {assists.tc ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            aria-pressed={assists.abs}
            onClick={() => onUpdateAssists({ abs: !assists.abs })}
            className={`py-2 px-3 rounded text-xs font-medium border cursor-pointer ${
              assists.abs
                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
            }`}
          >
            ABS: {assists.abs ? 'On' : 'Off'}
          </button>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 rounded bg-red-600 hover:bg-red-500 text-white font-display font-bold tracking-wider flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            RESUME
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full py-2 px-3 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            Graphics &amp; Auto-Optimize Settings
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRestart}
              className="py-2.5 px-3 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Restart
            </button>
            <button
              type="button"
              onClick={onExitToTitle}
              className="py-2.5 px-3 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              Garage
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FinishModalProps {
  bikeName: string;
  trackName: string;
  finalTelemetry: HudTelemetry;
  isNewBest: boolean;
  rewards: RunRewardSummary | null;
  walletCredits: number;
  replayBlob: Blob | null;
  syncStatus: string | null;
  onDownloadReplay: () => void;
  onRestart: () => void;
  onExitToTitle: () => void;
}

function formatTime(sec: number | null): string {
  if (sec === null) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(2)}`;
}

export function FinishModal({
  bikeName,
  trackName,
  finalTelemetry,
  isNewBest,
  rewards,
  walletCredits,
  replayBlob,
  syncStatus,
  onDownloadReplay,
  onRestart,
  onExitToTitle,
}: FinishModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Session complete"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[440px] bg-[#0e1118] border border-zinc-700 rounded-md p-6 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold tracking-wider">
              <Flag className="w-4 h-4" aria-hidden="true" />
              CHECKERED FLAG
            </div>
            <h2 className="font-display text-2xl font-bold text-white mt-1">
              3-LAP SESSION COMPLETE
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {bikeName} · {trackName}
            </p>
          </div>
          {isNewBest && (
            <span className="text-xs font-display font-bold text-amber-300 bg-amber-500/15 border border-amber-500/50 px-2 py-1 rounded shrink-0">
              NEW BEST
            </span>
          )}
        </div>

        {/* Stat Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-zinc-900/90 border border-zinc-800 rounded p-3">
          <div>
            <div className="text-[10px] text-zinc-400">Best Lap</div>
            <div className="font-mono-num text-sm font-bold text-amber-400 mt-0.5">
              {formatTime(finalTelemetry.bestLapSec)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-400">Total Time</div>
            <div className="font-mono-num text-sm font-bold text-white mt-0.5">
              {formatTime(finalTelemetry.totalTimeSec)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-400">Top Speed</div>
            <div className="font-mono-num text-sm font-bold text-zinc-100 mt-0.5">
              {Math.round(finalTelemetry.maxSpeedKmh)} km/h
            </div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-400">Penalties</div>
            <div className="font-mono-num text-sm font-bold text-zinc-200 mt-0.5">
              +{finalTelemetry.penaltySec.toFixed(1)}s
            </div>
          </div>
        </div>

        {/* Credits Earned Breakdown */}
        {rewards && (
          <div className="bg-amber-500/10 border border-amber-500/35 rounded p-3 flex flex-col gap-1.5 text-xs">
            <div className="flex items-center justify-between font-semibold text-amber-300">
              <span className="flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                Credits Earned
              </span>
              <span className="font-mono-num text-sm font-bold">+{rewards.totalCredits} Cr</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-300 font-mono-num">
              {rewards.cleanLapCredits > 0 && <span>Clean Laps +{rewards.cleanLapCredits}</span>}
              {rewards.completedLapCredits > 0 && <span>Laps +{rewards.completedLapCredits}</span>}
              {rewards.personalBestBonus > 0 && <span>PB Bonus +{rewards.personalBestBonus}</span>}
              {rewards.sessionBonus > 0 && <span>Finish +{rewards.sessionBonus}</span>}
            </div>
            <div className="text-[11px] text-zinc-400 font-mono-num pt-1 border-t border-amber-500/20">
              Wallet Balance: <span className="text-white font-semibold">{walletCredits.toLocaleString()} Cr</span>
            </div>
          </div>
        )}

        {/* Export WebM Replay Clip */}
        <button
          type="button"
          disabled={!replayBlob}
          onClick={onDownloadReplay}
          className={`w-full py-2.5 px-4 rounded text-xs font-semibold border flex items-center justify-center gap-2 transition-colors ${
            replayBlob
              ? 'bg-sky-600/25 hover:bg-sky-600/35 border-sky-400/70 text-sky-200 cursor-pointer'
              : 'bg-zinc-900 border-zinc-800 text-zinc-500 cursor-not-allowed'
          }`}
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {replayBlob
            ? `EXPORT WEBM REPLAY CLIP (${(replayBlob.size / (1024 * 1024)).toFixed(1)} MB)`
            : 'WEBM REPLAY CLIP UNAVAILABLE IN THIS ENVIRONMENT'}
        </button>

        {syncStatus && (
          <div className="text-[11px] text-zinc-400 text-center">{syncStatus}</div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-start="true"
            onClick={onRestart}
            className="w-full py-3 px-4 rounded bg-red-600 hover:bg-red-500 text-white font-display font-bold tracking-wider flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            RACE AGAIN
          </button>
          <button
            type="button"
            onClick={onExitToTitle}
            className="w-full py-2.5 px-4 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            RETURN TO GARAGE
          </button>
        </div>
      </div>
    </div>
  );
}
