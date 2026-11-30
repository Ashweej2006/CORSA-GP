import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBikeById, hydrateBikesFromServer } from './data/bikes';
import { getTrackMeta, type TrackId } from './engine/track';
import type { PhysicsAssists } from './engine/physics';
import type { TouchSteerMode } from './engine/input';
import type { CameraMode } from './scene/cameraRig';
import type { AutoOptimizeSnapshot, GraphicsSettings } from './engine/AutoOptimize';
import {
  compressGhostRecording,
  compressGhostSamples,
  decompressGhostRecording,
  decompressGhostSamples,
  type GhostRecording,
} from './engine/ghost';
import { downloadWebmClip } from './engine/replayRecorder';
import {
  calculateRunRewards,
  consumeTestDriveLocally,
  loadProgressFromStorage,
  makeRunKey,
  saveProgressToStorage,
  unlockBikeLocally,
  type AuthSession,
  type PlayerProgressState,
  type RunRewardSummary,
} from './engine/progression';
import { corsaApi, type LeaderboardEntry } from './services/api';
import {
  multiplayerManager,
  type MultiplayerRoomSnapshot,
} from './services/multiplayer';
import { MultiplayerModal } from './components/MultiplayerModal';
import {
  GameCanvas,
  type CompletedLapEvent,
  type GameControllerHandle,
  type GamePhase,
  type HudTelemetry,
  type SessionFinishPayload,
} from './components/GameCanvas';
import { TitlePaddock } from './components/TitlePaddock';
import { RacingHud } from './components/RacingHud';
import { TouchControls } from './components/TouchControls';
import { FinishModal, PauseModal } from './components/SessionModals';
import {
  AuthModal,
  FeedbackModal,
  LeaderboardsModal,
  SettingsModal,
} from './components/ShellModals';

type ActiveShellModal = null | 'settings' | 'auth' | 'leaderboards' | 'feedback' | 'multiplayer';

function hasAutoStartParam(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

function getInitialBikeParam(): string {
  if (typeof window === 'undefined') return 'gp-125';
  const param = new URLSearchParams(window.location.search).get('bike');
  return param || 'gp-125';
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 768;
}

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpm: 1800,
  redlineRpm: 11800,
  shiftRpm: 10900,
  gear: 1,
  leanDeg: 0,
  maxLeanDeg: 52,
  gripUsage: 0,
  tireTempC: 68,
  rearSlide: 0,
  wheelieDeg: 0,
  forkCompression: 0.08,
  surface: 'tarmac',
  tcActive: false,
  absActive: false,
  antiWheelieActive: false,
  lap: 1,
  lapTimeSec: 0,
  totalTimeSec: 0,
  penaltySec: 0,
  bestLapSec: null,
  lastLapSec: null,
  currentSectors: { s1: null, s2: null, s3: null },
  bestSectors: { s1: null, s2: null, s3: null },
  upcomingCorner: null,
  crashBanner: null,
  wrongWay: false,
  bikeX: 0,
  bikeZ: 100,
  bikeYaw: Math.PI,
  ghostX: null,
  ghostZ: null,
  ghostActiveLabel: null,
  gamepadConnected: false,
  gamepadName: '',
  fps: 60,
  activeWidth: 1280,
  activeHeight: 720,
  resolutionScale: 1,
  maxSpeedKmh: 0,
};

export default function App() {
  const [progress, setProgress] = useState<PlayerProgressState>(() => loadProgressFromStorage());
  const [phase, setPhase] = useState<GamePhase>(() => (hasAutoStartParam() ? 'playing' : 'title'));
  const [selectedBikeId, setSelectedBikeId] = useState<string>(() => getInitialBikeParam());
  const [isTestDriveSession, setIsTestDriveSession] = useState(false);

  const [touchEnabled, setTouchEnabled] = useState<boolean>(() => detectTouchDevice());
  const [touchSteerMode, setTouchSteerMode] = useState<TouchSteerMode>(() => {
    if (typeof localStorage === 'undefined') return 'slide';
    const saved = localStorage.getItem('corsa_gp_touch_steer_mode_v1');
    return saved === 'buttons' || saved === 'tilt' ? saved : 'slide';
  });

  useEffect(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('corsa_gp_touch_steer_mode_v1', touchSteerMode);
    }
  }, [touchSteerMode]);
  const [ghostEnabled, setGhostEnabled] = useState(true);
  const [leaderboardGhost, setLeaderboardGhost] = useState<GhostRecording | null>(null);

  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [graphicsSnapshot, setGraphicsSnapshot] = useState<AutoOptimizeSnapshot | null>(null);
  const [finalSnapshot, setFinalSnapshot] = useState<HudTelemetry | null>(null);
  const [finalRewards, setFinalRewards] = useState<RunRewardSummary | null>(null);
  const [finalReplayBlob, setFinalReplayBlob] = useState<Blob | null>(null);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const [activeModal, setActiveModal] = useState<ActiveShellModal>(null);
  const [authInitialMode, setAuthInitialMode] = useState<'register' | 'login'>('register');
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [garageNotice, setGarageNotice] = useState<string | null>(null);
  const [, setBikesHydratedVersion] = useState(0);
  const [multiplayerSnap, setMultiplayerSnap] = useState<MultiplayerRoomSnapshot | null>(null);

  const controllerRef = useRef<GameControllerHandle | null>(null);

  const trackId = progress.settings.trackId;
  const cameraMode = progress.settings.cameraMode;
  const assists = progress.settings.assists;
  const graphicsSettings = progress.settings.graphics;
  const muted = progress.settings.muted;
  const weather: 'dry' | 'wet' = assists.wetMode ? 'wet' : 'dry';

  const bike = getBikeById(selectedBikeId);
  const trackMeta = getTrackMeta(trackId);

  // Persist Guest/User progress to localStorage whenever state updates
  useEffect(() => {
    saveProgressToStorage(progress);
  }, [progress]);

  // Sync game phase to document.body.dataset.state immediately
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Allow Escape key to close open shell modals cleanly
  useEffect(() => {
    if (activeModal === null) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setActiveModal(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [activeModal]);

  // Subscribe to Colyseus multiplayer room state & automatic race transitions/payouts
  useEffect(() => {
    let prevRoomPhase: string | null = null;
    const unsub = multiplayerManager.subscribe((snap) => {
      setMultiplayerSnap(snap);
      if (!snap) {
        prevRoomPhase = null;
        return;
      }

      if (snap.phase !== prevRoomPhase) {
        if (snap.phase === 'countdown') {
          setActiveModal(null);
          setProgress((prev) => ({
            ...prev,
            settings: {
              ...prev.settings,
              trackId: snap.trackId,
              assists: { ...prev.settings.assists, wetMode: snap.weather === 'wet' },
            },
          }));
          setPhase('playing');
          controllerRef.current?.restartSession();
          controllerRef.current?.unlockAudio();
        } else if (snap.phase === 'finished' && snap.standings) {
          const localStanding = snap.standings.find(
            (s) => s.sessionId === snap.localSessionId,
          );
          if (localStanding) {
            setProgress((prev) => ({
              ...prev,
              credits: localStanding.totalCredits,
            }));
          }
          setActiveModal('multiplayer');
          setPhase('title');
        }
        prevRoomPhase = snap.phase;
      }
    });
    return unsub;
  }, []);

  // Hydrate bike specs from GET /api/bikes & garage from GET /api/garage if backend is online
  useEffect(() => {
    let cancelled = false;
    void corsaApi.fetchBikes().then((res) => {
      if (!cancelled && res.ok && Array.isArray(res.data)) {
        hydrateBikesFromServer(res.data);
        setBikesHydratedVersion((v) => v + 1);
      }
    });

    if (progress.auth && !progress.auth.user.isLocalFallback) {
      void corsaApi.fetchGarage(progress.auth.token).then((res) => {
        if (cancelled) return;
        if (res.ok && res.data) {
          setProgress((prev) => ({
            ...prev,
            credits: res.data!.credits,
            ownedBikeIds: Array.from(new Set(['gp-125', ...res.data!.ownedBikeIds])),
            testDrivesRemaining: {
              ...prev.testDrivesRemaining,
              ...res.data!.testDrivesRemaining,
            },
          }));
        } else if (!res.offline && (res.status === 401 || res.status === 404)) {
          setProgress((prev) => ({ ...prev, auth: null }));
          setGarageNotice('Session expired — please sign in again.');
        }
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve active Ghost opponent: Leaderboard #1 ghost (if selected for this track) OR saved Personal Best ghost
  const activeGhost = useMemo<GhostRecording | null>(() => {
    if (leaderboardGhost && leaderboardGhost.trackId === trackId) {
      return leaderboardGhost;
    }
    const key = makeRunKey(trackId, selectedBikeId, weather);
    const compressed = progress.bestGhosts[key];
    return compressed ? decompressGhostRecording(compressed) : null;
  }, [leaderboardGhost, progress.bestGhosts, trackId, selectedBikeId, weather]);

  const updateSettings = useCallback(
    (updater: (prev: PlayerProgressState['settings']) => PlayerProgressState['settings']) => {
      setProgress((prev) => ({
        ...prev,
        settings: updater(prev.settings),
      }));
    },
    [],
  );

  const handleSelectBike = useCallback(
    (id: string) => {
      const chosen = getBikeById(id);
      setSelectedBikeId(chosen.id);
      setGarageNotice(null);
      updateSettings((s) => ({
        ...s,
        assists: {
          ...s.assists,
          tc: chosen.defaultTC,
          abs: chosen.defaultABS,
        },
      }));
    },
    [updateSettings],
  );

  const handleSelectTrack = useCallback(
    (nextTrackId: TrackId) => {
      setLeaderboardGhost(null);
      updateSettings((s) => ({ ...s, trackId: nextTrackId }));
    },
    [updateSettings],
  );

  const handleUpdateAssists = useCallback(
    (patch: Partial<PhysicsAssists>) => {
      updateSettings((s) => ({ ...s, assists: { ...s.assists, ...patch } }));
    },
    [updateSettings],
  );

  const handleChangeGraphics = useCallback(
    (patch: Partial<GraphicsSettings>) => {
      updateSettings((s) => ({ ...s, graphics: { ...s.graphics, ...patch } }));
    },
    [updateSettings],
  );

  const handleChangeCamera = useCallback(
    (mode: CameraMode) => {
      updateSettings((s) => ({ ...s, cameraMode: mode }));
    },
    [updateSettings],
  );

  const handleToggleCamera = useCallback(() => {
    updateSettings((s) => ({
      ...s,
      cameraMode: s.cameraMode === 'helmet' ? 'chase' : 'helmet',
    }));
  }, [updateSettings]);

  const handleToggleMute = useCallback(() => {
    updateSettings((s) => ({ ...s, muted: !s.muted }));
  }, [updateSettings]);

  const handleToggleWeather = useCallback(() => {
    updateSettings((s) => ({
      ...s,
      assists: { ...s.assists, wetMode: !s.assists.wetMode },
    }));
  }, [updateSettings]);

  const beginPlaying = useCallback((asTestDrive: boolean) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setActiveModal(null);
    setGarageNotice(null);
    setIsTestDriveSession(asTestDrive);
    document.body.dataset.state = 'playing';
    setFinalSnapshot(null);
    setFinalRewards(null);
    setFinalReplayBlob(null);
    setSyncStatus(null);
    setIsNewBest(false);
    setPhase('playing');
    controllerRef.current?.unlockAudio();
  }, []);

  const handleStartSession = useCallback(() => {
    // Only allow starting directly on owned bikes; if locked, guide user via notice
    if (!progress.ownedBikeIds.includes(selectedBikeId)) {
      setGarageNotice('Unlock this bike with credits or use a Free Test Drive to ride it!');
      return;
    }
    beginPlaying(false);
  }, [progress.ownedBikeIds, selectedBikeId, beginPlaying]);

  const handleUnlockBike = useCallback(
    async (bikeId: string) => {
      setGarageNotice(null);
      if (progress.auth && !progress.auth.user.isLocalFallback) {
        const res = await corsaApi.unlockBike(progress.auth.token, bikeId);
        if (res.ok && res.data) {
          setProgress((prev) => ({
            ...prev,
            credits: res.data!.credits,
            ownedBikeIds: Array.from(new Set(['gp-125', ...res.data!.ownedBikeIds])),
            testDrivesRemaining: {
              ...prev.testDrivesRemaining,
              ...res.data!.testDrivesRemaining,
            },
          }));
          setGarageNotice(`Unlocked ${getBikeById(bikeId).name}!`);
          return;
        }
        if (!res.offline && res.error) {
          setGarageNotice(res.error);
          return;
        }
      }

      const local = unlockBikeLocally(progress, bikeId);
      if (!local.ok) {
        setGarageNotice(local.error ?? 'Insufficient credits.');
        return;
      }
      setProgress(local.nextState);
      setGarageNotice(`Unlocked ${getBikeById(bikeId).name}! Ready to race.`);
    },
    [progress],
  );

  const handleStartTestDrive = useCallback(
    async (bikeId: string) => {
      setGarageNotice(null);
      if (progress.auth && !progress.auth.user.isLocalFallback) {
        const res = await corsaApi.requestTestDrive(progress.auth.token, bikeId);
        if (res.ok && res.data) {
          setProgress((prev) => ({
            ...prev,
            testDrivesRemaining: {
              ...prev.testDrivesRemaining,
              ...res.data!.testDrivesRemaining,
            },
          }));
          beginPlaying(true);
          return;
        }
        if (!res.offline && res.error) {
          setGarageNotice(res.error);
          return;
        }
      }

      const local = consumeTestDriveLocally(progress, bikeId);
      if (!local.ok) {
        setGarageNotice(local.error ?? 'Test drive unavailable.');
        return;
      }
      setProgress(local.nextState);
      beginPlaying(true);
    },
    [progress, beginPlaying],
  );

  const handleRestartSession = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setActiveModal(null);
    setFinalSnapshot(null);
    setFinalRewards(null);
    setFinalReplayBlob(null);
    setSyncStatus(null);
    setIsNewBest(false);
    controllerRef.current?.restartSession();
    document.body.dataset.state = 'playing';
    setPhase('playing');
    controllerRef.current?.unlockAudio();
  }, []);

  const handleTogglePause = useCallback(() => {
    setPhase((prev) => {
      if (prev === 'playing') return 'paused';
      if (prev === 'paused') {
        setActiveModal(null);
        return 'playing';
      }
      return prev;
    });
  }, []);

  const handleExitToTitle = useCallback(() => {
    void multiplayerManager.leave();
    setActiveModal(null);
    setFinalSnapshot(null);
    setFinalReplayBlob(null);
    setIsTestDriveSession(false);
    setPhase('title');
  }, []);

  const handleLapComplete = useCallback(
    (ev: CompletedLapEvent) => {
      if (multiplayerManager.isConnected()) {
        multiplayerManager.sendLapComplete(ev.lapTimeSec * 1000);
      }
      const key = makeRunKey(trackId, selectedBikeId, weather);
      setProgress((prev) => {
        const existingBest = prev.bestLaps[key];
        const beatBest = existingBest === undefined || ev.lapTimeSec < existingBest;
        const nextBestLaps = beatBest
          ? { ...prev.bestLaps, [key]: ev.lapTimeSec }
          : prev.bestLaps;
        const nextBestGhosts =
          beatBest && ev.ghostSamples && ev.ghostSamples.length > 4
            ? {
                ...prev.bestGhosts,
                [key]: compressGhostRecording({
                  id: `local::${key}`,
                  label: 'Personal Best',
                  lapTimeSec: ev.lapTimeSec,
                  bikeId: selectedBikeId,
                  trackId,
                  weather,
                  samples: ev.ghostSamples,
                }),
              }
            : prev.bestGhosts;

        return {
          ...prev,
          bestLaps: nextBestLaps,
          bestGhosts: nextBestGhosts,
        };
      });
    },
    [trackId, selectedBikeId, weather],
  );

  const handleSessionFinish = useCallback(
    (payload: SessionFinishPayload) => {
      const { finalTelemetry, completedLaps, cleanLaps, maxSpeedKmh, bestLapGhostSamples, replayBlob } =
        payload;
      const key = makeRunKey(trackId, selectedBikeId, weather);
      const bestLap = finalTelemetry.bestLapSec;
      const prevBest = progress.bestLaps[key];
      const beatBest = bestLap !== null && (prevBest === undefined || bestLap < prevBest);

      const rewards = calculateRunRewards({
        completedLaps: Math.max(1, completedLaps),
        cleanLaps,
        isNewPersonalBest: beatBest,
        sessionCompleted: true,
        wetMode: assists.wetMode,
      });

      setIsNewBest(beatBest);
      setFinalSnapshot(finalTelemetry);
      setFinalRewards(rewards);
      setFinalReplayBlob(replayBlob);

      setProgress((prev) => {
        const nextBestLaps =
          bestLap !== null && (prev.bestLaps[key] === undefined || bestLap < prev.bestLaps[key])
            ? { ...prev.bestLaps, [key]: bestLap }
            : prev.bestLaps;

        const nextBestGhosts =
          bestLap !== null &&
          bestLapGhostSamples &&
          bestLapGhostSamples.length > 4 &&
          (prev.bestLaps[key] === undefined || bestLap <= prev.bestLaps[key])
            ? {
                ...prev.bestGhosts,
                [key]: compressGhostRecording({
                  id: `local::${key}`,
                  label: 'Personal Best',
                  lapTimeSec: bestLap,
                  bikeId: selectedBikeId,
                  trackId,
                  weather,
                  samples: bestLapGhostSamples,
                }),
              }
            : prev.bestGhosts;

        return {
          ...prev,
          credits: prev.credits + rewards.totalCredits,
          bestLaps: nextBestLaps,
          bestGhosts: nextBestGhosts,
        };
      });

      if (!multiplayerManager.isConnected()) {
        setPhase('gameover');
      }

      // Submit run & compressed 15 Hz ghost telemetry to POST /api/runs (graceful Guest fallback)
      if (bestLap !== null) {
        setSyncStatus('Submitting run telemetry...');
        void corsaApi
          .submitRun(
            {
              lapTimeSec: bestLap,
              bikeId: selectedBikeId,
              trackId,
              weather,
              assistsUsed: {
                autoShift: assists.autoShift,
                tc: assists.tc,
                abs: assists.abs,
              },
              sectorTimes: finalTelemetry.bestSectors,
              maxSpeedKmh: Math.round(maxSpeedKmh),
              ghostTelemetry: bestLapGhostSamples ? compressGhostSamples(bestLapGhostSamples) : [],
            },
            progress.auth?.token ?? null,
          )
          .then((res) => {
            if (res.ok && res.data) {
              if (typeof res.data.totalCredits === 'number') {
                setProgress((prev) => ({
                  ...prev,
                  credits: res.data!.totalCredits!,
                }));
              }
              const awarded = res.data.creditsAwarded ?? 0;
              setSyncStatus(
                res.data.rank
                  ? `Synced to Leaderboard · Global Rank #${res.data.rank} (+${awarded} Cr)`
                  : `Synced to Leaderboard (+${awarded} Cr verified)`,
              );
            } else {
              setSyncStatus(
                res.offline
                  ? 'Saved locally to Guest Mode (backend offline)'
                  : res.error ?? 'Saved locally (run verification skipped)',
              );
            }
          });
      }
    },
    [trackId, selectedBikeId, weather, assists, progress.bestLaps, progress.auth],
  );

  const handleSelectLeaderboardGhost = useCallback(
    async (entry: LeaderboardEntry) => {
      // Handle local ghost shortcut
      if (entry.isLocal && entry.runId.startsWith('local::')) {
        const key = entry.runId.replace(/^local::/, '');
        const stored = progress.bestGhosts[key];
        if (stored) {
          setLeaderboardGhost(decompressGhostRecording(stored));
          setGhostEnabled(true);
          updateSettings((s) => ({
            ...s,
            trackId: entry.trackId,
            assists: { ...s.assists, wetMode: entry.weather === 'wet' },
          }));
          setActiveModal(null);
        }
        return;
      }

      const res = await corsaApi.fetchGhost(entry.runId, entry);
      if (res.ok && res.data && Array.isArray(res.data.ghostTelemetry)) {
        setLeaderboardGhost({
          id: entry.runId,
          label: `#${entry.rank} ${entry.username}`,
          lapTimeSec: res.data.lapTimeSec,
          bikeId: res.data.bikeId,
          trackId: res.data.trackId,
          weather: res.data.weather,
          samples: decompressGhostSamples(res.data.ghostTelemetry),
        });
        setGhostEnabled(true);
        updateSettings((s) => ({
          ...s,
          trackId: entry.trackId,
          assists: { ...s.assists, wetMode: entry.weather === 'wet' },
        }));
        setActiveModal(null);
      }
    },
    [progress.bestGhosts, updateSettings],
  );

  const handleAuthSuccess = useCallback(
    (
      session: AuthSession,
      bonusCredits: number,
      migratedGarage?: {
        credits: number;
        ownedBikeIds: string[];
        testDrivesRemaining: Record<string, number>;
      },
    ) => {
      setProgress((prev) => ({
        ...prev,
        auth: session,
        credits: migratedGarage ? migratedGarage.credits : prev.credits + bonusCredits,
        ownedBikeIds: migratedGarage
          ? Array.from(new Set(['gp-125', ...migratedGarage.ownedBikeIds]))
          : prev.ownedBikeIds,
        testDrivesRemaining: migratedGarage
          ? { ...prev.testDrivesRemaining, ...migratedGarage.testDrivesRemaining }
          : prev.testDrivesRemaining,
      }));
      if (bonusCredits > 0) {
        setGarageNotice(
          `Welcome ${session.user.username}! +${bonusCredits} bonus credits & 2 Free Test Drives unlocked.`,
        );
      }
    },
    [],
  );

  const handleSignOut = useCallback(() => {
    setProgress((prev) => ({ ...prev, auth: null }));
    setGarageNotice('Signed out — continuing in local Guest Mode.');
  }, []);

  const handleDownloadReplay = useCallback(() => {
    if (!finalReplayBlob) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadWebmClip(finalReplayBlob, `corsa-gp-${trackId}-${selectedBikeId}-${stamp}.webm`);
  }, [finalReplayBlob, trackId, selectedBikeId]);

  const resolutionText = `${telemetry.activeWidth}x${telemetry.activeHeight} (${Math.round(
    telemetry.resolutionScale * 100,
  )}%)`;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0a0c10]">
      {/* Isolated WebGL Three.js Canvas Mount */}
      <GameCanvas
        phase={phase}
        bikeId={selectedBikeId}
        trackId={trackId}
        cameraMode={cameraMode}
        assists={assists}
        graphicsSettings={graphicsSettings}
        activeGhost={activeGhost}
        ghostEnabled={ghostEnabled}
        muted={muted}
        multiplayerRiders={multiplayerSnap?.riders}
        multiplayerLocalSessionId={multiplayerSnap?.localSessionId ?? null}
        multiplayerFrozen={multiplayerSnap?.phase === 'countdown'}
        onMultiplayerTelemetry={
          multiplayerSnap && (multiplayerSnap.phase === 'countdown' || multiplayerSnap.phase === 'racing')
            ? (payload) => multiplayerManager.sendTelemetry20Hz(payload)
            : undefined
        }
        onTelemetry={setTelemetry}
        onGraphicsSnapshot={setGraphicsSnapshot}
        onLapComplete={handleLapComplete}
        onSessionFinish={handleSessionFinish}
        onToggleCamera={handleToggleCamera}
        onTogglePause={handleTogglePause}
        onToggleMute={handleToggleMute}
        onStartFromTitle={handleStartSession}
        controllerRef={controllerRef}
      />

      {/* Garage & Paddock Turntable Shell */}
      {phase === 'title' && (
        <TitlePaddock
          selectedBikeId={selectedBikeId}
          onSelectBike={handleSelectBike}
          trackId={trackId}
          onSelectTrack={handleSelectTrack}
          assists={assists}
          onUpdateAssists={handleUpdateAssists}
          cameraMode={cameraMode}
          onChangeCamera={handleChangeCamera}
          ghostEnabled={ghostEnabled}
          activeGhostLabel={activeGhost?.label ?? null}
          onToggleGhost={() => setGhostEnabled((v) => !v)}
          progress={progress}
          garageNotice={garageNotice}
          onUnlockBike={(id) => void handleUnlockBike(id)}
          onStartTestDrive={(id) => void handleStartTestDrive(id)}
          onOpenAuth={(mode = 'register', reason) => {
            setAuthInitialMode(mode);
            setAuthReason(reason ?? null);
            setActiveModal('auth');
          }}
          onOpenSettings={() => setActiveModal('settings')}
          onOpenLeaderboards={() => setActiveModal('leaderboards')}
          onOpenMultiplayer={() => setActiveModal('multiplayer')}
          onOpenFeedback={() => setActiveModal('feedback')}
          onStart={handleStartSession}
        />
      )}

      {/* Active Gameplay Minimal Motorsport HUD */}
      {phase === 'playing' && (
        <>
          <RacingHud
            telemetry={telemetry}
            trackId={trackId}
            bikeShortName={bike.shortName}
            cameraMode={cameraMode}
            assists={assists}
            muted={muted}
            touchEnabled={touchEnabled}
            showFpsOverlay={graphicsSettings.showFpsOverlay}
            isTestDrive={isTestDriveSession}
            onToggleCamera={handleToggleCamera}
            onToggleWeather={handleToggleWeather}
            onToggleTouch={() => setTouchEnabled((v) => !v)}
            onToggleMute={handleToggleMute}
            onResetBike={() => controllerRef.current?.resetBike()}
            onTogglePause={handleTogglePause}
          />
          <TouchControls
            visible={touchEnabled}
            steerMode={touchSteerMode}
            onChangeSteerMode={setTouchSteerMode}
            getTouchState={() => controllerRef.current?.getTouchState() ?? null}
            autoShift={assists.autoShift}
          />
        </>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && activeModal === null && (
        <PauseModal
          bikeName={bike.name}
          trackName={trackMeta.shortName}
          assists={assists}
          onUpdateAssists={handleUpdateAssists}
          onOpenSettings={() => setActiveModal('settings')}
          onResume={() => setPhase('playing')}
          onRestart={handleRestartSession}
          onExitToTitle={handleExitToTitle}
        />
      )}

      {/* Checkered Flag Finish Modal + WebM Replay Clip Export */}
      {phase === 'gameover' && finalSnapshot && (
        <FinishModal
          bikeName={bike.name}
          trackName={trackMeta.shortName}
          finalTelemetry={finalSnapshot}
          isNewBest={isNewBest}
          rewards={finalRewards}
          walletCredits={progress.credits}
          replayBlob={finalReplayBlob}
          syncStatus={syncStatus}
          onDownloadReplay={handleDownloadReplay}
          onRestart={handleRestartSession}
          onExitToTitle={handleExitToTitle}
        />
      )}

      {/* Shell Modals: Settings, Auth, Leaderboards, Feedback */}
      {activeModal === 'settings' && (
        <SettingsModal
          graphics={graphicsSettings}
          snapshot={graphicsSnapshot}
          muted={muted}
          touchEnabled={touchEnabled}
          onChangeGraphics={handleChangeGraphics}
          onToggleMute={handleToggleMute}
          onToggleTouch={() => setTouchEnabled((v) => !v)}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'auth' && (
        <AuthModal
          progress={progress}
          initialMode={authInitialMode}
          reasonMessage={authReason}
          onAuthSuccess={handleAuthSuccess}
          onSignOut={handleSignOut}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'leaderboards' && (
        <LeaderboardsModal
          initialTrackId={trackId}
          initialWeather={weather}
          progress={progress}
          activeGhostId={activeGhost?.id ?? null}
          onSelectLeaderboardGhost={handleSelectLeaderboardGhost}
          onClose={() => setActiveModal(null)}
        />
      )}

      {phase === 'playing' && multiplayerSnap && multiplayerSnap.phase === 'countdown' && (
        <div className="fixed inset-0 z-30 pointer-events-none flex items-center justify-center">
          <div className="bg-black/75 border border-red-500/70 rounded-lg px-8 py-5 text-center shadow-2xl">
            <div className="text-xs font-semibold tracking-widest text-amber-400">
              MULTIPLAYER STARTING GRID · {multiplayerSnap.riders.length} RIDERS
            </div>
            <div className="font-display text-6xl font-bold text-white mt-1">
              {multiplayerSnap.countdownSeconds > 0 ? multiplayerSnap.countdownSeconds : 'GO!'}
            </div>
          </div>
        </div>
      )}

      {activeModal === 'multiplayer' && (
        <MultiplayerModal
          selectedBikeId={selectedBikeId}
          trackId={trackId}
          weather={weather}
          progress={progress}
          roomSnapshot={multiplayerSnap}
          onOpenAuth={(mode = 'register', reason) => {
            setAuthInitialMode(mode);
            setAuthReason(reason ?? null);
            setActiveModal('auth');
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'feedback' && (
        <FeedbackModal
          graphicsPreset={graphicsSettings.mode}
          resolutionText={resolutionText}
          webglRenderer={controllerRef.current?.getWebGLRendererString() ?? ''}
          token={progress.auth?.token ?? null}
          onClose={() => setActiveModal(null)}
        />
      )}
    </main>
  );
}
