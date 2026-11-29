import { useState } from 'react';
import {
  X,
  Users,
  Lock,
  Globe,
  CheckCircle2,
  Play,
  Copy,
  Check,
  AlertCircle,
  Trophy,
  LogOut,
} from 'lucide-react';
import { getBikeById } from '../data/bikes';
import { getTrackMeta, type TrackId } from '../engine/track';
import type { PlayerProgressState } from '../engine/progression';
import { getEngineClassForBike } from '../services/api';
import {
  multiplayerManager,
  type MultiplayerRoomSnapshot,
} from '../services/multiplayer';

interface MultiplayerModalProps {
  selectedBikeId: string;
  trackId: TrackId;
  weather: 'dry' | 'wet';
  progress: PlayerProgressState;
  roomSnapshot: MultiplayerRoomSnapshot | null;
  onOpenAuth: (mode?: 'register' | 'login', reason?: string) => void;
  onClose: () => void;
}

export function MultiplayerModal({
  selectedBikeId,
  trackId,
  weather,
  progress,
  roomSnapshot,
  onOpenAuth,
  onClose,
}: MultiplayerModalProps) {
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [customPrivateCode, setCustomPrivateCode] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const bike = getBikeById(selectedBikeId);
  const track = getTrackMeta(trackId);
  const engineClass = getEngineClassForBike(selectedBikeId);
  const isSignedIn = Boolean(progress.auth && !progress.auth.user.isLocalFallback);

  const handleJoinPublic = async () => {
    if (!progress.auth || progress.auth.user.isLocalFallback) {
      onOpenAuth('register', 'Sign in to an online account to race in multiplayer lobbies and earn payouts.');
      return;
    }
    setErrorMsg(null);
    setConnecting(true);
    try {
      await multiplayerManager.joinPublicMatchmaking({
        token: progress.auth.token,
        frontendBikeId: selectedBikeId,
        trackId,
        weather,
        totalLaps: 3,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to join matchmaking lobby');
    } finally {
      setConnecting(false);
    }
  };

  const handleCreatePrivate = async () => {
    if (!progress.auth || progress.auth.user.isLocalFallback) {
      onOpenAuth('register', 'Sign in to create a private friend lobby.');
      return;
    }
    setErrorMsg(null);
    setConnecting(true);
    try {
      await multiplayerManager.createPrivateRoom({
        token: progress.auth.token,
        frontendBikeId: selectedBikeId,
        trackId,
        weather,
        roomCode: customPrivateCode || undefined,
        totalLaps: 3,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create private lobby');
    } finally {
      setConnecting(false);
    }
  };

  const handleJoinPrivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progress.auth || progress.auth.user.isLocalFallback) {
      onOpenAuth('register', 'Sign in to join a private friend lobby.');
      return;
    }
    if (!joinCodeInput.trim()) return;
    setErrorMsg(null);
    setConnecting(true);
    try {
      await multiplayerManager.joinPrivateRoom({
        token: progress.auth.token,
        frontendBikeId: selectedBikeId,
        roomCode: joinCodeInput,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid room code or incompatible bike class');
    } finally {
      setConnecting(false);
    }
  };

  const handleCopyCode = () => {
    if (!roomSnapshot?.roomCode || typeof navigator === 'undefined') return;
    void navigator.clipboard?.writeText(roomSnapshot.roomCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1500);
  };

  const localRider = roomSnapshot?.riders.find(
    (r) => r.sessionId === roomSnapshot.localSessionId,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Multiplayer racing lobbies"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[540px] max-h-[90vh] overflow-y-auto paddock-scroll bg-[#0e1118] border border-zinc-700 rounded-md p-5 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-red-500" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              MULTIPLAYER LOBBIES · 20 HZ LIVE
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close multiplayer modal"
            className="w-8 h-8 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selected Class & Track Summary */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded p-3 flex items-center justify-between text-xs">
          <div>
            <div className="text-zinc-400">Selected Machine &amp; Class</div>
            <div className="text-white font-semibold mt-0.5">
              {bike.name} <span className="text-amber-400">({engineClass})</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-zinc-400">Circuit &amp; Weather</div>
            <div className="text-zinc-200 font-medium mt-0.5">
              {track.shortName} · {weather === 'wet' ? 'Heavy Rain' : 'Dry'}
            </div>
          </div>
        </div>

        {!isSignedIn && (
          <div className="bg-amber-500/12 border border-amber-500/45 rounded p-3 flex items-center justify-between gap-3">
            <span className="text-xs text-amber-100">
              Sign in with an online account to enter multiplayer lobbies and earn automatic race payouts.
            </span>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display text-xs font-bold shrink-0 cursor-pointer"
            >
              SIGN IN
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center justify-between gap-2 text-xs text-red-300 bg-red-950/50 border border-red-800 rounded px-3 py-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            {/auth|token|user account|401/i.test(errorMsg) && (
              <button
                type="button"
                onClick={() => onOpenAuth('login', 'Your session expired. Sign in again to join multiplayer.')}
                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-semibold shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        )}

        {roomSnapshot ? (
          <div className="flex flex-col gap-3">
            {/* Connected Lobby Header */}
            <div className="flex items-center justify-between bg-zinc-950 border border-zinc-800 rounded p-3">
              <div>
                <div className="text-[11px] text-zinc-400">
                  {roomSnapshot.roomCode
                    ? `Private Friend Lobby · ${roomSnapshot.engineClass}`
                    : `Class Matchmaking (${roomSnapshot.engineClass})`}{' '}
                  · {getTrackMeta(roomSnapshot.trackId).shortName}
                </div>
                <div className="font-display text-sm font-bold text-white mt-0.5">
                  Phase: {roomSnapshot.phase.toUpperCase()}
                  {roomSnapshot.phase === 'countdown' && ` (${roomSnapshot.countdownSeconds}s)`}
                </div>
              </div>
              {roomSnapshot.roomCode && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-amber-500/50 text-amber-300 font-mono-num text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <span>CODE: {roomSnapshot.roomCode}</span>
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            {/* Starting Grid Riders (up to 8) */}
            <div className="border border-zinc-800 rounded bg-zinc-950/70 divide-y divide-zinc-800/70">
              <div className="px-3 py-2 text-[11px] text-zinc-400 flex justify-between">
                <span>Starting Grid ({roomSnapshot.riders.length} / 8 Riders)</span>
                <span>
                  {roomSnapshot.roomCode && localRider?.gridSlot === 1 && roomSnapshot.riders.length < 2
                    ? 'Host can Start Now or wait for friends'
                    : 'Starts when ≥ 2 riders are Ready'}
                </span>
              </div>
              {roomSnapshot.riders.map((rider) => (
                <div
                  key={rider.sessionId}
                  className="px-3 py-2 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-zinc-500 w-5">P{rider.gridSlot}</span>
                    <span className="text-white font-medium">
                      {rider.username}
                      {rider.sessionId === roomSnapshot.localSessionId && (
                        <span className="text-amber-400 ml-1">(You)</span>
                      )}
                    </span>
                    <span className="text-zinc-400 text-[11px]">{rider.bikeSlug}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      rider.ready
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 border border-zinc-700'
                    }`}
                  >
                    {rider.ready ? 'Ready' : 'Waiting'}
                  </span>
                </div>
              ))}
            </div>

            {roomSnapshot.standings && (
              <div className="bg-amber-500/10 border border-amber-500/40 rounded p-3 flex flex-col gap-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                  <Trophy className="w-4 h-4" />
                  <span>Final Race Standings &amp; Payouts</span>
                </div>
                {roomSnapshot.standings.map((s) => (
                  <div key={s.sessionId} className="flex justify-between font-mono-num">
                    <span className="text-white">
                      #{s.position} {s.username}
                    </span>
                    <span className="text-amber-300">+{s.creditsAwarded} Cr</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={roomSnapshot.phase !== 'lobby'}
                onClick={() => multiplayerManager.setReady(!(localRider?.ready ?? false))}
                className={`flex-1 py-2.5 px-4 rounded font-display font-bold tracking-wider flex items-center justify-center gap-2 cursor-pointer ${
                  localRider?.ready
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-red-600 hover:bg-red-500 text-white'
                } disabled:opacity-50`}
              >
                {localRider?.ready ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    READY (WAITING)
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    READY TO RACE
                  </>
                )}
              </button>

              {roomSnapshot.roomCode &&
                roomSnapshot.phase === 'lobby' &&
                localRider?.gridSlot === 1 && (
                  <button
                    type="button"
                    onClick={() => multiplayerManager.forceStart()}
                    className="py-2.5 px-4 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold tracking-wider cursor-pointer"
                  >
                    START NOW
                  </button>
                )}

              <button
                type="button"
                onClick={() => void multiplayerManager.leave()}
                className="py-2.5 px-4 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Leave Lobby
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {/* Public Class Matchmaking */}
            <button
              type="button"
              disabled={connecting}
              onClick={handleJoinPublic}
              className="w-full py-3 px-4 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-display font-bold tracking-wider flex items-center justify-center gap-2 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              {connecting ? 'CONNECTING...' : `QUICK MATCH · ${engineClass.toUpperCase()} (UP TO 8 RIDERS)`}
            </button>

            {/* Private Friend Lobbies */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800">
              <div className="bg-zinc-950/70 border border-zinc-800 rounded p-3 flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Host Private Room</span>
                </div>
                <input
                  type="text"
                  maxLength={12}
                  value={customPrivateCode}
                  onChange={(e) => setCustomPrivateCode(e.target.value.toUpperCase())}
                  placeholder="Optional code (auto if blank)"
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-xs text-white focus:border-red-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={connecting}
                  onClick={handleCreatePrivate}
                  className="py-2 px-3 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Create Friend Lobby
                </button>
              </div>

              <form
                onSubmit={handleJoinPrivate}
                className="bg-zinc-950/70 border border-zinc-800 rounded p-3 flex flex-col gap-2"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  <span>Join with Room Code</span>
                </div>
                <input
                  type="text"
                  maxLength={12}
                  required
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter 6-char code"
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-xs text-white font-mono-num uppercase focus:border-red-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={connecting}
                  className="py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Join Private Room
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
