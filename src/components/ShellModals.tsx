import { useEffect, useState } from 'react';
import {
  X,
  Sliders,
  Trophy,
  User,
  MessageSquare,
  Ghost,
  Sparkles,
  Check,
  AlertCircle,
  CloudRain,
  Sun,
  LogOut,
} from 'lucide-react';
import { getAllBikes } from '../data/bikes';
import { TRACKS, type TrackId } from '../engine/track';
import type { AutoOptimizeSnapshot, GraphicsMode, GraphicsSettings } from '../engine/AutoOptimize';
import type { AuthSession, PlayerProgressState } from '../engine/progression';
import { SIGNUP_BONUS_CREDITS } from '../engine/progression';
import {
  captureWebGLRendererString,
  corsaApi,
  type FeedbackPayload,
  type LeaderboardEntry,
} from '../services/api';

function formatLapTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(2)}`;
}

/* ============================================================================
 * 1. SETTINGS & AUTO-OPTIMIZE GRAPHICS MODAL
 * ========================================================================== */
interface SettingsModalProps {
  graphics: GraphicsSettings;
  snapshot: AutoOptimizeSnapshot | null;
  muted: boolean;
  touchEnabled: boolean;
  onChangeGraphics: (patch: Partial<GraphicsSettings>) => void;
  onToggleMute: () => void;
  onToggleTouch: () => void;
  onClose: () => void;
}

export function SettingsModal({
  graphics,
  snapshot,
  muted,
  touchEnabled,
  onChangeGraphics,
  onToggleMute,
  onToggleTouch,
  onClose,
}: SettingsModalProps) {
  const flags = snapshot?.flags;

  const optimizationSteps = [
    { label: '1. Shadows', active: flags ? flags.shadows : graphics.mode === 'realistic' },
    { label: '2. Wet Reflections', active: flags ? flags.wetReflections : graphics.mode === 'realistic' },
    { label: '3. Road Detail & Trees', active: flags ? flags.roadDetailTrees : graphics.mode === 'realistic' },
    { label: '4. Antialiasing', active: flags ? flags.antialiasing : graphics.mode === 'realistic' },
    {
      label: '5. Resolution Scale',
      active: flags ? flags.resolutionScale >= 0.99 : graphics.mode === 'realistic',
      valueText: `${Math.round((flags?.resolutionScale ?? (graphics.mode === 'classic' ? 0.85 : 1)) * 100)}%`,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Graphics and performance settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[480px] max-h-[90vh] overflow-y-auto paddock-scroll bg-[#0e1118] border border-zinc-700 rounded-md p-5 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              GRAPHICS &amp; AUTO-OPTIMIZE
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-8 h-8 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Graphics Mode: Classic vs Realistic */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-zinc-300">Visual Preset</label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'classic' as GraphicsMode,
                  title: 'Classic',
                  desc: 'Ultra-performance: low overhead, max FPS',
                },
                {
                  id: 'realistic' as GraphicsMode,
                  title: 'Realistic',
                  desc: 'Shadows, wet reflections, skybox & particles',
                },
              ] as const
            ).map((opt) => {
              const selected = graphics.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChangeGraphics({ mode: opt.id })}
                  className={`p-3 rounded border text-left cursor-pointer transition-colors ${
                    selected
                      ? 'bg-red-600/20 border-red-500 text-white'
                      : 'bg-zinc-900/90 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                  }`}
                >
                  <div className="font-display text-sm font-bold">{opt.title}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-Optimize Governor & Target FPS Slider */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-white">Auto-Optimize Governor</div>
              <div className="text-[11px] text-zinc-400">
                Steps down effects automatically if rolling FPS drops below target
              </div>
            </div>
            <button
              type="button"
              aria-pressed={graphics.autoOptimize}
              onClick={() => onChangeGraphics({ autoOptimize: !graphics.autoOptimize })}
              className={`px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer shrink-0 ${
                graphics.autoOptimize
                  ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-400'
              }`}
            >
              {graphics.autoOptimize ? 'Enabled' : 'Manual'}
            </button>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="target-fps-slider" className="text-zinc-300">
                Target FPS
              </label>
              <span className="font-mono-num font-bold text-amber-400">
                {graphics.targetFps} FPS
              </span>
            </div>
            <input
              id="target-fps-slider"
              type="range"
              min={30}
              max={120}
              step={5}
              value={graphics.targetFps}
              onChange={(e) => onChangeGraphics({ targetFps: Number(e.target.value) })}
              className="w-full accent-red-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 font-mono-num">
              <span>30 FPS</span>
              <span>45 (Default)</span>
              <span>60</span>
              <span>90</span>
              <span>120 FPS</span>
            </div>
          </div>

          {/* Live Degradation Ladder */}
          <div className="border-t border-zinc-800 pt-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Optimization Ladder Order</span>
              {snapshot && (
                <span className="font-mono-num text-zinc-200">
                  Live: {snapshot.fps} FPS ({snapshot.avgFrameTimeMs} ms)
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1">
              {optimizationSteps.map((step) => (
                <div
                  key={step.label}
                  className="flex items-center justify-between text-[11px] bg-zinc-950/70 px-2.5 py-1 rounded border border-zinc-800/80"
                >
                  <span className="text-zinc-300">{step.label}</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      step.active ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {step.valueText ?? (step.active ? 'ON' : 'OPTIMIZED OFF')}
                  </span>
                </div>
              ))}
            </div>
            {snapshot?.lastAction && (
              <div className="text-[11px] text-amber-300/90 mt-0.5">{snapshot.lastAction}</div>
            )}
          </div>
        </div>

        {/* Corner FPS Overlay + Audio / Touch Preferences */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            aria-pressed={graphics.showFpsOverlay}
            onClick={() => onChangeGraphics({ showFpsOverlay: !graphics.showFpsOverlay })}
            className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
              graphics.showFpsOverlay
                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
            }`}
          >
            FPS HUD: {graphics.showFpsOverlay ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            aria-pressed={!muted}
            onClick={onToggleMute}
            className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
              !muted
                ? 'bg-zinc-800 border-zinc-600 text-white'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
            }`}
          >
            Audio: {muted ? 'Muted' : 'On'}
          </button>
          <button
            type="button"
            aria-pressed={touchEnabled}
            onClick={onToggleTouch}
            className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
              touchEnabled
                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
            }`}
          >
            Touch UI: {touchEnabled ? 'On' : 'Off'}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded bg-red-600 hover:bg-red-500 text-white font-display font-bold tracking-wider cursor-pointer"
        >
          DONE
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. AUTH & GUEST MIGRATION MODAL
 * ========================================================================== */
interface AuthModalProps {
  progress: PlayerProgressState;
  initialMode?: 'register' | 'login';
  reasonMessage?: string | null;
  onAuthSuccess: (session: AuthSession, bonusCredits: number, migratedGarage?: {
    credits: number;
    ownedBikeIds: string[];
    testDrivesRemaining: Record<string, number>;
  }) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export function AuthModal({
  progress,
  initialMode = 'register',
  reasonMessage,
  onAuthSuccess,
  onSignOut,
  onClose,
}: AuthModalProps) {
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setOfflineNote(null);

    if (!email.trim() || !password.trim() || (mode === 'register' && !username.trim())) {
      setErrorMsg('Please fill in all required fields.');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await corsaApi.register({
              username: username.trim(),
              email: email.trim(),
              password,
            })
          : await corsaApi.login({
              email: email.trim(),
              password,
            });

      if (res.ok && res.data) {
        const session: AuthSession = {
          token: res.data.token,
          user: res.data.user,
        };
        let migratedGarage:
          | {
              credits: number;
              ownedBikeIds: string[];
              testDrivesRemaining: Record<string, number>;
            }
          | undefined;

        if (mode === 'register') {
          const mig = await corsaApi.migrateGuest(session.token, {
            credits: progress.credits,
            ownedBikeIds: progress.ownedBikeIds,
            bestLaps: progress.bestLaps,
          });
          if (mig.ok && mig.data) {
            migratedGarage = mig.data;
          }
        } else {
          const garage = await corsaApi.fetchGarage(session.token);
          if (garage.ok && garage.data) {
            migratedGarage = garage.data;
          }
        }

        const bonus = mode === 'register' ? (res.data.bonusCredits ?? SIGNUP_BONUS_CREDITS) : 0;
        onAuthSuccess(session, bonus, migratedGarage);
        onClose();
        return;
      }

      if (res.offline) {
        // Graceful offline account activation so players can still test 2 Free Test Drives & signup bonus locally!
        const fallbackUsername =
          mode === 'register' ? username.trim() : email.trim().split('@')[0] || 'Rider';
        const localSession: AuthSession = {
          token: `local-offline-${Date.now()}`,
          user: {
            id: `local-${fallbackUsername.toLowerCase().replace(/[^a-z0-9]/g, '') || 'rider'}`,
            username: fallbackUsername,
            email: email.trim(),
            isLocalFallback: true,
          },
        };
        onAuthSuccess(localSession, mode === 'register' ? SIGNUP_BONUS_CREDITS : 0);
        setOfflineNote('Backend unreachable — activated local rider profile with Guest progress preserved.');
        window.setTimeout(onClose, 900);
        return;
      }

      setErrorMsg(res.error ?? 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rider account"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[420px] bg-[#0e1118] border border-zinc-700 rounded-md p-5 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-red-500" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              {progress.auth ? 'RIDER PROFILE' : 'CORSA GP ACCOUNT'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="w-8 h-8 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {progress.auth ? (
          <div className="flex flex-col gap-4">
            <div className="bg-zinc-900/90 border border-zinc-800 rounded p-3.5 flex flex-col gap-1">
              <div className="text-sm font-bold text-white">{progress.auth.user.username}</div>
              <div className="text-xs text-zinc-400">{progress.auth.user.email}</div>
              <div className="text-[11px] text-emerald-400 mt-1">
                {progress.auth.user.isLocalFallback
                  ? 'Local Account (Backend Offline Fallback) · 2 Free Test Drives Active'
                  : 'Cloud Synced Account · 2 Free Test Drives Active'}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs bg-zinc-950/70 border border-zinc-800 rounded p-3">
              <div>
                <div className="text-zinc-400">Wallet Balance</div>
                <div className="font-mono-num text-base font-bold text-amber-400">
                  {progress.credits.toLocaleString()} Cr
                </div>
              </div>
              <div>
                <div className="text-zinc-400">Owned Bikes</div>
                <div className="font-mono-num text-base font-bold text-white">
                  {progress.ownedBikeIds.length} / {getAllBikes().length}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onClose();
              }}
              className="w-full py-2.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out (Return to Guest Mode)
            </button>
          </div>
        ) : (
          <>
            <div className="bg-amber-500/12 border border-amber-500/40 rounded p-3 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-amber-100 leading-relaxed">
                <strong>Sign up to save guest progress &amp; get +{SIGNUP_BONUS_CREDITS} bonus credits</strong>, plus{' '}
                <strong>2 Free Test Drives</strong> on locked 300cc–1300cc bikes!
              </div>
            </div>

            {reasonMessage && (
              <div className="text-xs text-sky-300 bg-sky-950/60 border border-sky-700/60 rounded px-3 py-2">
                {reasonMessage}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 bg-zinc-900 p-0.5 rounded border border-zinc-800">
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`py-1.5 text-xs font-semibold rounded cursor-pointer ${
                  mode === 'register' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`py-1.5 text-xs font-semibold rounded cursor-pointer ${
                  mode === 'login' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              {mode === 'register' && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="auth-username" className="text-xs text-zinc-300">
                    Rider Name
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={16}
                    pattern="[a-zA-Z0-9_-]+"
                    title="3-16 characters: letters, numbers, underscores, or hyphens"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. Rossi46"
                    className="w-full px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-sm text-white focus:border-red-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label htmlFor="auth-email" className="text-xs text-zinc-300">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="rider@corsagp.com"
                  className="w-full px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-sm text-white focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="auth-password" className="text-xs text-zinc-300">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-sm text-white focus:border-red-500 focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div className="flex items-center gap-1.5 text-xs text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {offlineNote && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{offlineNote}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-display font-bold tracking-wider cursor-pointer mt-1"
              >
                {submitting
                  ? 'CONNECTING...'
                  : mode === 'register'
                    ? `SIGN UP & CLAIM +${SIGNUP_BONUS_CREDITS} CR`
                    : 'SIGN IN'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. LEADERBOARDS & GHOST SELECTOR MODAL
 * ========================================================================== */
interface LeaderboardsModalProps {
  initialTrackId: TrackId;
  initialWeather: 'dry' | 'wet';
  progress: PlayerProgressState;
  activeGhostId: string | null;
  onSelectLeaderboardGhost: (entry: LeaderboardEntry) => Promise<void>;
  onClose: () => void;
}

export function LeaderboardsModal({
  initialTrackId,
  initialWeather,
  progress,
  activeGhostId,
  onSelectLeaderboardGhost,
  onClose,
}: LeaderboardsModalProps) {
  const [trackId, setTrackId] = useState<TrackId>(initialTrackId);
  const [bikeClass, setBikeClass] = useState<string>('all');
  const [weather, setWeather] = useState<'dry' | 'wet'>(initialWeather);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [loadingGhostId, setLoadingGhostId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const res = await corsaApi.fetchLeaderboards({
        trackId,
        bikeClass: bikeClass === 'all' ? '' : bikeClass,
        weather,
      });
      if (cancelled) return;

      const allBikes = getAllBikes();
      // Build local personal best entries for graceful offline display
      const localEntries: LeaderboardEntry[] = [];
      for (const [key, sec] of Object.entries(progress.bestLaps)) {
        const [kTrack, kBike, kWeather] = key.split('::');
        if (kTrack !== trackId || kWeather !== weather) continue;
        const b = allBikes.find((x) => x.id === kBike);
        if (!b) continue;
        if (bikeClass !== 'all' && b.id !== bikeClass) continue;
        localEntries.push({
          runId: `local::${key}`,
          rank: 1,
          username: progress.auth?.user.username ?? 'You (Guest)',
          bikeId: b.id,
          bikeClass: b.shortName,
          trackId,
          weather,
          lapTimeSec: sec,
          maxSpeedKmh: 0,
          hasGhost: Boolean(progress.bestGhosts[key]),
          isLocal: true,
        });
      }

      if (res.ok && Array.isArray(res.data)) {
        setOfflineMode(false);
        const merged = [...res.data];
        for (const loc of localEntries) {
          if (!merged.some((m) => m.bikeId === loc.bikeId && m.username === loc.username)) {
            merged.push(loc);
          }
        }
        merged.sort((a, b) => a.lapTimeSec - b.lapTimeSec);
        setEntries(merged.map((e, idx) => ({ ...e, rank: idx + 1 })));
      } else {
        setOfflineMode(true);
        localEntries.sort((a, b) => a.lapTimeSec - b.lapTimeSec);
        setEntries(localEntries.map((e, idx) => ({ ...e, rank: idx + 1 })));
      }
      setLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [trackId, bikeClass, weather, progress.bestLaps, progress.bestGhosts, progress.auth]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Circuit leaderboards"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[580px] max-h-[88vh] flex flex-col bg-[#0e1118] border border-zinc-700 rounded-md p-5 gap-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              TIME ATTACK LEADERBOARDS
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboards"
            className="w-8 h-8 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            aria-label="Filter by circuit"
            value={trackId}
            onChange={(e) => setTrackId(e.target.value as TrackId)}
            className="bg-zinc-950 border border-zinc-700 rounded px-2.5 py-2 text-xs text-white"
          >
            {TRACKS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.shortName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by bike class"
            value={bikeClass}
            onChange={(e) => setBikeClass(e.target.value)}
            className="bg-zinc-950 border border-zinc-700 rounded px-2.5 py-2 text-xs text-white"
          >
            <option value="all">All Bike Classes</option>
            {getAllBikes().map((b) => (
              <option key={b.id} value={b.id}>
                {b.shortName}
              </option>
            ))}
          </select>

          <div className="flex bg-zinc-950 rounded p-0.5 border border-zinc-700">
            <button
              type="button"
              onClick={() => setWeather('dry')}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs rounded cursor-pointer ${
                weather === 'dry' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Dry
            </button>
            <button
              type="button"
              onClick={() => setWeather('wet')}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs rounded cursor-pointer ${
                weather === 'wet' ? 'bg-sky-500 text-zinc-950 font-semibold' : 'text-zinc-400'
              }`}
            >
              <CloudRain className="w-3.5 h-3.5" />
              Heavy Rain
            </button>
          </div>
        </div>

        {offlineMode && (
          <div className="text-[11px] text-zinc-400 bg-zinc-900/90 border border-zinc-800 rounded px-3 py-1.5">
            Backend offline — displaying your local personal best laps and saved ghosts.
          </div>
        )}

        {/* Table */}
        <div className="flex-1 overflow-y-auto paddock-scroll min-h-[200px] border border-zinc-800 rounded bg-zinc-950/60">
          {loading ? (
            <div className="p-8 text-center text-xs text-zinc-400">Loading times...</div>
          ) : entries.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-400">
              No laps recorded yet for this circuit &amp; weather. Complete a lap to set the benchmark!
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                <tr>
                  <th className="py-2 px-3 font-semibold">#</th>
                  <th className="py-2 px-3 font-semibold">Rider</th>
                  <th className="py-2 px-3 font-semibold">Bike</th>
                  <th className="py-2 px-3 font-semibold text-right">Best Lap</th>
                  <th className="py-2 px-3 font-semibold text-right">Ghost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {entries.map((entry) => {
                  const isActiveGhost = activeGhostId === entry.runId;
                  return (
                    <tr key={entry.runId} className="hover:bg-zinc-900/60">
                      <td className="py-2 px-3 font-mono-num font-bold text-amber-400">
                        {entry.rank}
                      </td>
                      <td className="py-2 px-3 text-white font-medium">{entry.username}</td>
                      <td className="py-2 px-3 text-zinc-300">{entry.bikeClass}</td>
                      <td className="py-2 px-3 font-mono-num font-bold text-white text-right">
                        {formatLapTime(entry.lapTimeSec)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        {entry.hasGhost !== false ? (
                          <button
                            type="button"
                            disabled={loadingGhostId === entry.runId}
                            onClick={async () => {
                              setLoadingGhostId(entry.runId);
                              await onSelectLeaderboardGhost(entry);
                              setLoadingGhostId(null);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                              isActiveGhost
                                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                            }`}
                          >
                            <Ghost className="w-3 h-3" />
                            {isActiveGhost
                              ? 'Active'
                              : loadingGhostId === entry.runId
                                ? 'Loading...'
                                : 'Race Ghost'}
                          </button>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. FEEDBACK & HARDWARE DIAGNOSTICS MODAL
 * ========================================================================== */
interface FeedbackModalProps {
  graphicsPreset: GraphicsMode;
  resolutionText: string;
  webglRenderer: string;
  token?: string | null;
  onClose: () => void;
}

export function FeedbackModal({
  graphicsPreset,
  resolutionText,
  webglRenderer,
  token,
  onClose,
}: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackPayload['category']>('physics');
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const rendererDisplay = webglRenderer || captureWebGLRendererString();
  const uaDisplay = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmitting(true);
    setStatusNote(null);

    const res = await corsaApi.submitFeedback(
      {
        category,
        rating,
        message: message.trim(),
        webglRenderer: rendererDisplay,
        userAgent: uaDisplay,
        graphicsPreset,
        resolution: resolutionText,
      },
      token,
    );

    setSubmitting(false);
    if (res.ok) {
      setStatusNote('Feedback submitted — thank you for helping tune CORSA GP!');
      setMessage('');
    } else if (res.offline) {
      setStatusNote('Backend offline — feedback saved locally in this session.');
      setMessage('');
    } else {
      setStatusNote(res.error ?? 'Could not submit feedback.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send rider feedback"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
    >
      <div className="w-full max-w-[450px] bg-[#0e1118] border border-zinc-700 rounded-md p-5 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              RIDER FEEDBACK
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback"
            className="w-8 h-8 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="fb-cat" className="text-xs text-zinc-300">
                Category
              </label>
              <select
                id="fb-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as FeedbackPayload['category'])}
                className="bg-zinc-950 border border-zinc-700 rounded px-2.5 py-2 text-xs text-white"
              >
                <option value="physics">Bike Physics &amp; Feel</option>
                <option value="graphics">Graphics / Auto-Optimize</option>
                <option value="controls">Controls &amp; Camera</option>
                <option value="bug">Bug Report</option>
                <option value="general">General</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-zinc-300">Rating</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`flex-1 py-2 rounded text-xs font-mono-num font-bold border cursor-pointer ${
                      rating >= n
                        ? 'bg-amber-500/25 border-amber-500 text-amber-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-500'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="fb-msg" className="text-xs text-zinc-300">
              Notes
            </label>
            <textarea
              id="fb-msg"
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell us about lean feel, frame rate, or any track bugs..."
              className="w-full px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-xs text-white focus:border-red-500 focus:outline-none resize-none"
            />
          </div>

          {/* Auto-Captured System Diagnostics */}
          <div className="bg-zinc-950/80 border border-zinc-800 rounded p-2.5 text-[11px] text-zinc-400 flex flex-col gap-1">
            <div className="text-zinc-300 font-semibold">Auto-Captured Diagnostics</div>
            <div className="truncate">
              <span className="text-zinc-500">GPU:</span> {rendererDisplay}
            </div>
            <div className="truncate">
              <span className="text-zinc-500">Preset:</span> {graphicsPreset.toUpperCase()} · {resolutionText}
            </div>
            <div className="truncate">
              <span className="text-zinc-500">UA:</span> {uaDisplay}
            </div>
          </div>

          {statusNote && (
            <div className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/70 rounded px-3 py-2">
              {statusNote}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-display font-bold tracking-wider cursor-pointer"
          >
            {submitting ? 'SENDING...' : 'SUBMIT FEEDBACK'}
          </button>
        </form>
      </div>
    </div>
  );
}
