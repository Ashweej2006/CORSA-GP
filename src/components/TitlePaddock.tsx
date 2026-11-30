import {
  CloudRain,
  Sun,
  Play,
  Lock,
  Coins,
  Trophy,
  Sliders,
  User,
  MessageSquare,
  Sparkles,
  Ghost,
  KeyRound,
  MapPin,
  Users,
} from 'lucide-react';
import { getAllBikes, computeBikeRatings, type BikeSpec } from '../data/bikes';
import { TRACKS, type TrackId } from '../engine/track';
import {
  DEFAULT_FREE_TEST_DRIVES,
  SIGNUP_BONUS_CREDITS,
  getBestLapForCombo,
  getBikePrice,
  type PlayerProgressState,
} from '../engine/progression';
import type { PhysicsAssists } from '../engine/physics';
import type { CameraMode } from '../scene/cameraRig';

interface TitlePaddockProps {
  selectedBikeId: string;
  onSelectBike: (id: string) => void;
  trackId: TrackId;
  onSelectTrack: (id: TrackId) => void;
  assists: PhysicsAssists;
  onUpdateAssists: (patch: Partial<PhysicsAssists>) => void;
  cameraMode: CameraMode;
  onChangeCamera: (mode: CameraMode) => void;
  ghostEnabled: boolean;
  activeGhostLabel: string | null;
  onToggleGhost: () => void;
  progress: PlayerProgressState;
  garageNotice: string | null;
  onUnlockBike: (bikeId: string) => void;
  onStartTestDrive: (bikeId: string) => void;
  onOpenAuth: (mode?: 'register' | 'login', reason?: string) => void;
  onOpenSettings: () => void;
  onOpenLeaderboards: () => void;
  onOpenMultiplayer: () => void;
  onOpenFeedback: () => void;
  onStart: () => void;
}

function formatLapTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(2)}`;
}

export function TitlePaddock({
  selectedBikeId,
  onSelectBike,
  trackId,
  onSelectTrack,
  assists,
  onUpdateAssists,
  cameraMode,
  onChangeCamera,
  ghostEnabled,
  activeGhostLabel,
  onToggleGhost,
  progress,
  garageNotice,
  onUnlockBike,
  onStartTestDrive,
  onOpenAuth,
  onOpenSettings,
  onOpenLeaderboards,
  onOpenMultiplayer,
  onOpenFeedback,
  onStart,
}: TitlePaddockProps) {
  const bikes = getAllBikes();
  const bike: BikeSpec = bikes.find((b) => b.id === selectedBikeId) ?? bikes[0];
  const ratings = computeBikeRatings(bike);
  const weather = assists.wetMode ? 'wet' : 'dry';
  const bestTime = getBestLapForCombo(progress.bestLaps, trackId, bike.id, weather);

  const isOwned = progress.ownedBikeIds.includes(bike.id);
  const bikePrice = getBikePrice(bike.id);
  const canAfford = progress.credits >= bikePrice;
  const freeDrivesLeft = progress.testDrivesRemaining[bike.id] ?? DEFAULT_FREE_TEST_DRIVES;
  const isSignedIn = Boolean(progress.auth);

  const ratingRows = [
    { label: 'Top Speed', value: ratings.topSpeed, note: `${ratings.theoreticalTopSpeedKmh} km/h` },
    { label: 'Acceleration', value: ratings.acceleration, note: `${ratings.powerToWeightHpPerTon} hp/t` },
    { label: 'Control', value: ratings.control, note: `${bike.maxLeanDeg}° lean` },
    { label: 'Braking', value: ratings.braking, note: `${bike.maxBrakeDecelG.toFixed(2)} G` },
  ];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-5 md:p-6">
      {/* Subtle left-side scrim keeping WCAG AA contrast over the 3D bike turntable */}
      <div
        aria-hidden="true"
        className="fixed inset-y-0 left-0 w-full md:w-[530px] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(8,10,14,0.94) 0%, rgba(8,10,14,0.82) 70%, rgba(8,10,14,0) 100%)',
        }}
      />

      {/* TOP-RIGHT SHELL NAVIGATION BAR (Floats cleanly over open sky above bike turntable) */}
      <div className="fixed top-4 right-4 sm:top-5 sm:right-6 z-30 pointer-events-auto flex items-center gap-1.5 flex-wrap justify-end">
        {/* Credits Wallet */}
        <div
          data-testid="wallet-credits"
          className="h-9 px-3 rounded bg-[#0c1017]/92 border border-zinc-700/90 flex items-center gap-1.5 text-xs font-mono-num font-bold text-amber-400"
          title="Earned Credits"
        >
          <Coins className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{progress.credits.toLocaleString()} Cr</span>
        </div>

        <button
          type="button"
          onClick={onOpenMultiplayer}
          className="h-9 px-2.5 sm:px-3 rounded bg-[#0c1017]/92 hover:bg-zinc-800 border border-red-600/70 text-zinc-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
          <span className="hidden sm:inline">Multiplayer</span>
        </button>

        <button
          type="button"
          onClick={onOpenLeaderboards}
          className="h-9 px-2.5 sm:px-3 rounded bg-[#0c1017]/92 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Trophy className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
          <span className="hidden sm:inline">Leaderboards</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="h-9 px-2.5 sm:px-3 rounded bg-[#0c1017]/92 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Sliders className="w-3.5 h-3.5 text-zinc-300" aria-hidden="true" />
          <span className="hidden sm:inline">Settings</span>
        </button>

        <button
          type="button"
          onClick={onOpenFeedback}
          aria-label="Send feedback"
          title="Send Rider Feedback"
          className="w-9 h-9 rounded bg-[#0c1017]/92 hover:bg-zinc-800 border border-zinc-700/90 text-zinc-200 flex items-center justify-center cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onOpenAuth(isSignedIn ? 'login' : 'register')}
          className={`h-9 px-3 rounded border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
            isSignedIn
              ? 'bg-emerald-950/90 border-emerald-600/80 text-emerald-200 hover:bg-emerald-900/80'
              : 'bg-red-600 hover:bg-red-500 border-red-500 text-white'
          }`}
        >
          <User className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isSignedIn ? progress.auth!.user.username : 'Sign Up'}</span>
        </button>
      </div>

      {/* MAIN ASYMMETRIC LEFT GARAGE & PADDOCK COLUMN */}
      <div className="relative z-10 pointer-events-auto w-full max-w-[452px] flex flex-col gap-3 max-h-[calc(100vh-64px)] overflow-y-auto paddock-scroll pr-1 pt-10 sm:pt-0">
        {/* Inline SVG Motorsport Title Emblem */}
        <header className="flex items-end justify-between gap-3">
          <div>
            <svg
              viewBox="0 0 280 54"
              className="w-[205px] sm:w-[235px] h-auto"
              role="img"
              aria-label="CORSA GP"
            >
              <polygon points="0,46 14,8 26,8 12,46" fill="#dc2626" />
              <polygon points="20,46 34,8 40,8 26,46" fill="#f59e0b" />
              <text
                x="48"
                y="38"
                fill="#f8fafc"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontStyle="italic"
                fontSize="38"
                letterSpacing="1.5"
              >
                CORSA
              </text>
              <text
                x="184"
                y="38"
                fill="#dc2626"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontStyle="italic"
                fontSize="38"
                letterSpacing="1"
              >
                GP
              </text>
            </svg>
            <p className="text-[11px] text-zinc-400 tracking-wide mt-0.5">
              {isSignedIn ? `Rider: ${progress.auth!.user.username}` : 'Guest Mode · 125cc Starter Unlocked'} · 120 Hz Physics
            </p>
          </div>
          {bestTime !== undefined && (
            <div className="text-right shrink-0">
              <div className="text-[10px] text-zinc-400">Personal Best</div>
              <div className="font-mono-num text-sm font-semibold text-amber-400">
                {formatLapTime(bestTime)}
              </div>
            </div>
          )}
        </header>

        {/* Guest Sign-Up Incentive Banner */}
        {!isSignedIn && (
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="w-full text-left px-3 py-2 rounded bg-amber-500/14 hover:bg-amber-500/20 border border-amber-500/45 flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="text-[11px] text-amber-100 leading-snug">
                Sign up to save guest progress &amp; get <strong>{SIGNUP_BONUS_CREDITS} bonus credits</strong>
              </span>
            </div>
            <span className="text-[11px] font-display font-bold text-amber-300 shrink-0">
              JOIN →
            </span>
          </button>
        )}

        {/* Garage Bike Class Selector (125cc to 1300cc + Cafe Racer & ADV) */}
        <section aria-label="Garage Motorcycle Selection">
          <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Bike classes">
            {bikes.map((b) => {
              const active = b.id === bike.id;
              const owned = progress.ownedBikeIds.includes(b.id);
              const styleTag =
                b.geometry.bodyStyle === 'cafe-racer'
                  ? ' Cafe'
                  : b.geometry.bodyStyle === 'adventure'
                    ? ' ADV'
                    : b.id === 'motogp-1000'
                      ? ' GP'
                      : '';
              return (
                <button
                  key={b.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectBike(b.id)}
                  className={`py-1.5 px-1 text-center rounded transition-colors cursor-pointer whitespace-nowrap border ${
                    active
                      ? 'bg-red-600 text-white border-red-500 font-semibold'
                      : 'bg-[#12151d]/92 text-zinc-300 border-zinc-800 hover:border-zinc-600 hover:text-white'
                  }`}
                >
                  <div className="font-display text-[11px] sm:text-xs font-bold leading-none">
                    {b.displacementCc}cc{styleTag}
                  </div>
                  <div className="text-[10px] opacity-85 mt-1 flex items-center justify-center gap-0.5 leading-none">
                    {!owned && <Lock className="w-2.5 h-2.5 shrink-0 opacity-80" aria-hidden="true" />}
                    <span className="truncate">{owned ? 'Owned' : `${getBikePrice(b.id)} Cr`}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Bike Engineering Spec Sheet + Mathematically Derived Ratings */}
        <section
          aria-label="Selected motorcycle specifications"
          className="bg-[#0e1117]/94 border border-zinc-800 rounded-md p-3.5 flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-bold text-white leading-tight">
                {bike.name}
              </h1>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                {bike.className} · {bike.engineLabel}
              </div>
            </div>
            <span
              className={`font-display text-xs font-bold px-2 py-0.5 rounded border shrink-0 ${
                isOwned
                  ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-700 text-amber-400'
              }`}
            >
              {isOwned ? `OWNED #${bike.livery.raceNumber}` : `${bikePrice} Cr`}
            </span>
          </div>

          <p className="text-[11px] text-zinc-300 leading-relaxed">{bike.tagline}</p>

          {/* Real Engineering Parameters */}
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-zinc-800/90 text-left">
            <div>
              <div className="text-[10px] text-zinc-400">Power</div>
              <div className="font-mono-num text-xs font-semibold text-white">
                {bike.peakHorsepower} hp
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Torque</div>
              <div className="font-mono-num text-xs font-semibold text-white">
                {bike.peakTorqueNm} Nm
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Dry Wt</div>
              <div className="font-mono-num text-xs font-semibold text-white">
                {bike.dryWeightKg} kg
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Redline</div>
              <div className="font-mono-num text-xs font-semibold text-white">
                {(bike.redlineRpm / 1000).toFixed(1)}k
              </div>
            </div>
          </div>

          {/* Mathematically Derived Ratings */}
          <div className="flex flex-col gap-1.5 pt-2 border-t border-zinc-800/90">
            {ratingRows.map((row) => (
              <div key={row.label} className="flex items-center gap-2 text-[11px]">
                <span className="w-[78px] text-zinc-300 shrink-0">{row.label}</span>
                <div className="flex-1 h-1.5 bg-zinc-800 rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-red-500 transition-all duration-200"
                    style={{ width: `${row.value}%` }}
                  />
                </div>
                <span className="font-mono-num text-[10px] text-zinc-400 w-[64px] text-right shrink-0">
                  {row.note}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Track Selector, Conditions, Camera, Ghost & Assists */}
        <section
          aria-label="Circuit and session setup"
          className="bg-[#0e1117]/94 border border-zinc-800 rounded-md p-3 flex flex-col gap-2.5"
        >
          {/* 5 Distinct Biome Circuits */}
          <div className="grid grid-cols-2 gap-1.5">
            {TRACKS.map((tr, idx) => {
              const selected = tr.id === trackId;
              const isLastOdd = TRACKS.length % 2 === 1 && idx === TRACKS.length - 1;
              return (
                <button
                  key={tr.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectTrack(tr.id)}
                  className={`px-2 py-1.5 rounded border text-left cursor-pointer transition-colors relative overflow-hidden ${
                    isLastOdd ? 'col-span-2' : ''
                  } ${
                    selected
                      ? 'bg-zinc-100 text-zinc-950 border-white'
                      : 'bg-zinc-900/90 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-1"
                    style={{ backgroundColor: tr.accentHex }}
                  />
                  <div className="pl-1.5 font-display text-[11px] sm:text-xs font-bold flex items-center gap-1 whitespace-nowrap truncate">
                    <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tr.shortName}</span>
                  </div>
                  <div className="pl-1.5 text-[10px] opacity-80 font-mono-num truncate mt-0.5">
                    {tr.biomeLabel} · {tr.lengthLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Weather + Camera Row */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex bg-zinc-900 rounded p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => onUpdateAssists({ wetMode: false })}
                className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded cursor-pointer transition-colors whitespace-nowrap ${
                  !assists.wetMode
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Sun className="w-3 h-3" aria-hidden="true" />
                Dry
              </button>
              <button
                type="button"
                onClick={() => onUpdateAssists({ wetMode: true })}
                className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded cursor-pointer transition-colors whitespace-nowrap ${
                  assists.wetMode
                    ? 'bg-sky-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <CloudRain className="w-3 h-3" aria-hidden="true" />
                Heavy Rain
              </button>
            </div>

            <div className="flex bg-zinc-900 rounded p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => onChangeCamera('helmet')}
                className={`flex-1 py-1.5 px-1.5 text-[11px] font-medium rounded cursor-pointer transition-colors whitespace-nowrap ${
                  cameraMode === 'helmet'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Helmet Cam
              </button>
              <button
                type="button"
                onClick={() => onChangeCamera('chase')}
                className={`flex-1 py-1.5 px-1.5 text-[11px] font-medium rounded cursor-pointer transition-colors whitespace-nowrap ${
                  cameraMode === 'chase'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Chase Cam
              </button>
            </div>
          </div>

          {/* Assists + Ghost Toggle */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              aria-pressed={assists.autoShift}
              onClick={() => onUpdateAssists({ autoShift: !assists.autoShift })}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                assists.autoShift
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              Auto: {assists.autoShift ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={assists.tc}
              onClick={() => onUpdateAssists({ tc: !assists.tc })}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                assists.tc
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              TC: {assists.tc ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={assists.abs}
              onClick={() => onUpdateAssists({ abs: !assists.abs })}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                assists.abs
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              ABS: {assists.abs ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={ghostEnabled}
              aria-label={`Ghost bike: ${ghostEnabled ? 'On' : 'Off'}`}
              onClick={onToggleGhost}
              title={activeGhostLabel ? `Ghost: ${activeGhostLabel}` : 'Toggle Ghost Bike'}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                ghostEnabled
                  ? 'bg-sky-500/20 border-sky-500/70 text-sky-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              <Ghost className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Ghost</span>
            </button>
          </div>
        </section>

        {garageNotice && (
          <div className="text-xs text-amber-200 bg-amber-950/75 border border-amber-600/60 rounded px-3 py-2">
            {garageNotice}
          </div>
        )}

        {/* Primary Garage / Session CTA */}
        {isOwned ? (
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="w-full py-3.5 px-6 rounded-md bg-red-600 hover:bg-red-500 active:bg-red-700 text-white font-display text-lg font-bold tracking-wider flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-lg"
          >
            <Play className="w-5 h-5 fill-current" aria-hidden="true" />
            START SESSION
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUnlockBike(bike.id)}
              disabled={!canAfford}
              className={`py-3 px-2.5 sm:px-3 rounded-md font-display text-xs sm:text-sm font-bold tracking-wide flex items-center justify-center gap-1.5 border whitespace-nowrap transition-colors ${
                canAfford
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 border-amber-400 cursor-pointer'
                  : 'bg-zinc-900/90 text-zinc-500 border-zinc-800 cursor-not-allowed'
              }`}
            >
              <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>UNLOCK · {bikePrice} Cr</span>
            </button>

            <button
              type="button"
              data-testid="test-drive-btn"
              onClick={() => {
                if (!isSignedIn) {
                  onOpenAuth(
                    'register',
                    `Sign up to unlock 2 Free Test Drives on the ${bike.shortName} before buying!`,
                  );
                } else {
                  onStartTestDrive(bike.id);
                }
              }}
              className="py-3 px-2.5 sm:px-3 rounded-md bg-red-600 hover:bg-red-500 text-white font-display text-xs sm:text-sm font-bold tracking-wide flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shadow-lg"
            >
              <KeyRound className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>
                {isSignedIn
                  ? freeDrivesLeft > 0
                    ? `TEST DRIVE (${freeDrivesLeft}/2)`
                    : '0 TEST DRIVES'
                  : '2 FREE TEST DRIVES'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom Control Hint */}
      <footer className="relative z-10 text-[11px] text-zinc-300 hud-text-shadow flex flex-wrap items-center justify-between gap-2">
        <span>
          W/S Throttle &amp; Brake · A/D Lean · Space Rear Brake · Shift/Ctrl Gears · C Camera · R Reset · P Pause
        </span>
        <span className="text-zinc-400 hidden sm:inline">
          {ghostEnabled && activeGhostLabel ? `Ghost Active: ${activeGhostLabel}` : 'Gamepad & Mobile Touch Ready'}
        </span>
      </footer>
    </div>
  );
}
