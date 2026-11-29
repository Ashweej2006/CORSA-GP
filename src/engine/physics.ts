import { BikeSpec, sampleTorqueNm } from '../data/bikes';
import {
  CircuitData,
  SurfaceType,
  UpcomingCornerCue,
  getUpcomingCornerCue,
  sampleTrackAt,
  sampleTrackByS,
} from './track';

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const TOTAL_SESSION_LAPS = 3;
export const RESET_PENALTY_SEC = 5.0;

export interface RiderInput {
  throttle: number;       // 0..1
  frontBrake: number;     // 0..1
  rearBrake: number;      // 0..1
  steer: number;          // -1 (left) .. +1 (right)
  shiftUp: boolean;       // Edge trigger
  shiftDown: boolean;     // Edge trigger
  reset: boolean;         // Edge trigger
  isAnalogSteer: boolean; // True for Gamepad or Touch Slide Pad
}

export interface PhysicsAssists {
  autoShift: boolean;
  abs: boolean;
  tc: boolean;
  wetMode: boolean;
}

export type CrashState = 'none' | 'lowside' | 'highside';

export interface SectorRecord {
  s1: number | null;
  s2: number | null;
  s3: number | null;
}

export interface BikePhysicsState {
  // Spatial kinematics
  x: number;
  y: number;
  z: number;
  yaw: number;             // Heading angle (rad): 0 = +Z, PI = -Z
  speedMs: number;         // Forward ground speed (m/s)
  speedKmh: number;
  lateralSlipMs: number;   // Rear drift / slide lateral velocity
  accelG: number;          // Longitudinal G (+ accel, - braking)
  latG: number;            // Lateral cornering G

  // Two-wheel dynamics
  steerSmoothed: number;   // -1..1 progressive input
  leanAngleRad: number;    // -max..+max (+ = leaning right, - = leaning left)
  leanDeg: number;
  leanVelocity: number;    // rad/s
  forkCompression: number; // 0..1 front fork dive
  rearSquat: number;       // 0..1 rear suspension squat
  wheelieRad: number;      // 0..0.46 rad front wheel lift pitch
  wheelieVel: number;      // rad/s
  wheelSpinRad: number;    // Visual wheel rotation phase
  handlebarSteerRad: number; // Visual counter-steer / turn angle
  aeroTuck: number;        // 0..1 automatic high-speed tuck factor

  // Powertrain
  gear: number;            // 1..6
  rpm: number;
  shiftTimer: number;      // Quickshifter ignition cut timer
  shiftDirection: -1 | 0 | 1;
  engineLoad: number;      // 0..1 normalized throttle/torque load
  torqueNm: number;

  // Tires & traction
  surface: SurfaceType;
  tireTempC: number;       // 55..115 C
  gripUsage: number;       // 0..1.4 (1.0 = traction ceiling)
  rearSlide: number;       // 0..1 progressive rear slide intensity
  tcActive: boolean;
  absActive: boolean;
  antiWheelieActive: boolean;

  // Track & banking
  trackS: number;
  trackSampleIndex: number;
  lateralOffset: number;
  bankAngleRad: number;
  sector: 1 | 2 | 3;
  upcomingCorner: UpcomingCornerCue | null;

  // Crash & recovery
  crashState: CrashState;
  crashTimer: number;
  crashBanner: string | null;

  // Lap & session timing
  lap: number;             // 1..TOTAL_SESSION_LAPS
  lapTimeSec: number;
  totalTimeSec: number;
  penaltySec: number;
  bestLapSec: number | null;
  lastLapSec: number | null;
  currentSectors: SectorRecord;
  bestSectors: SectorRecord;
  sectorStartTimeSec: number;
  maxLapProgressS: number;
  sessionFinished: boolean;
  wrongWay: boolean;

  // Internal accumulator
  accumulator: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createInitialPhysicsState(
  bike: BikeSpec,
  circuit: CircuitData,
): BikePhysicsState {
  // Spawn at s = 18m on the start/finish straight facing straight down the road
  const startSample = sampleTrackByS(circuit, 18);
  return {
    x: startSample.pos.x,
    y: startSample.pos.y,
    z: startSample.pos.z,
    yaw: startSample.yaw,
    speedMs: 0,
    speedKmh: 0,
    lateralSlipMs: 0,
    accelG: 0,
    latG: 0,

    steerSmoothed: 0,
    leanAngleRad: 0,
    leanDeg: 0,
    leanVelocity: 0,
    forkCompression: 0.08,
    rearSquat: 0.08,
    wheelieRad: 0,
    wheelieVel: 0,
    wheelSpinRad: 0,
    handlebarSteerRad: 0,
    aeroTuck: 0,

    gear: 1,
    rpm: bike.idleRpm,
    shiftTimer: 0,
    shiftDirection: 0,
    engineLoad: 0,
    torqueNm: sampleTorqueNm(bike, bike.idleRpm),

    surface: 'tarmac',
    tireTempC: 68,
    gripUsage: 0,
    rearSlide: 0,
    tcActive: false,
    absActive: false,
    antiWheelieActive: false,

    trackS: startSample.s,
    trackSampleIndex: startSample.index,
    lateralOffset: 0,
    bankAngleRad: startSample.bankAngleRad,
    sector: 1,
    upcomingCorner: getUpcomingCornerCue(circuit, startSample.s, 0),

    crashState: 'none',
    crashTimer: 0,
    crashBanner: null,

    lap: 1,
    lapTimeSec: 0,
    totalTimeSec: 0,
    penaltySec: 0,
    bestLapSec: null,
    lastLapSec: null,
    currentSectors: { s1: null, s2: null, s3: null },
    bestSectors: { s1: null, s2: null, s3: null },
    sectorStartTimeSec: 0,
    maxLapProgressS: startSample.s,
    sessionFinished: false,
    wrongWay: false,

    accumulator: 0,
  };
}

/**
 * Reset bike cleanly onto track centerline at current trackS with optional time penalty.
 */
export function resetBikeToTrack(
  state: BikePhysicsState,
  bike: BikeSpec,
  circuit: CircuitData,
  applyPenalty: boolean,
  bannerText?: string,
): void {
  const sample = sampleTrackByS(circuit, state.trackS);
  state.x = sample.pos.x;
  state.y = sample.pos.y;
  state.z = sample.pos.z;
  state.yaw = sample.yaw;
  state.speedMs = Math.min(state.speedMs * 0.25, 10);
  state.speedKmh = state.speedMs * 3.6;
  state.lateralSlipMs = 0;
  state.leanAngleRad = 0;
  state.leanDeg = 0;
  state.leanVelocity = 0;
  state.steerSmoothed = 0;
  state.wheelieRad = 0;
  state.wheelieVel = 0;
  state.forkCompression = 0.08;
  state.rearSquat = 0.08;
  state.gear = 1;
  state.rpm = bike.idleRpm;
  state.gripUsage = 0;
  state.rearSlide = 0;
  state.crashState = 'none';
  state.crashTimer = 0;
  if (applyPenalty) {
    state.penaltySec += RESET_PENALTY_SEC;
    state.lapTimeSec += RESET_PENALTY_SEC;
    state.totalTimeSec += RESET_PENALTY_SEC;
    state.crashBanner = bannerText ?? 'TRACK RESET +5.0s';
  }
}

/**
 * Advance physics with clamped real frame delta using a fixed 120 Hz accumulator.
 */
export function updatePhysics(
  state: BikePhysicsState,
  bike: BikeSpec,
  circuit: CircuitData,
  input: RiderInput,
  assists: PhysicsAssists,
  rawDt: number,
): number {
  const clampedDt = Math.min(Math.max(rawDt, 0), 0.05);
  state.accumulator += clampedDt;
  let steps = 0;

  // Consume one-shot edge triggers on first substep only
  let shiftUp = input.shiftUp;
  let shiftDown = input.shiftDown;
  let resetReq = input.reset;

  while (state.accumulator >= PHYSICS_DT) {
    stepPhysics120Hz(
      state,
      bike,
      circuit,
      {
        ...input,
        shiftUp,
        shiftDown,
        reset: resetReq,
      },
      assists,
    );
    shiftUp = false;
    shiftDown = false;
    resetReq = false;
    state.accumulator -= PHYSICS_DT;
    steps++;
  }

  return steps;
}

/**
 * Single deterministic 120 Hz physics integration step.
 */
export function stepPhysics120Hz(
  state: BikePhysicsState,
  bike: BikeSpec,
  circuit: CircuitData,
  input: RiderInput,
  assists: PhysicsAssists,
): void {
  const dt = PHYSICS_DT;
  const g = 9.81;
  const totalMass = bike.dryWeightKg + bike.riderWeightKg;

  if (state.sessionFinished) {
    // Coast smoothly after checkered flag
    state.speedMs = Math.max(0, state.speedMs - 8 * dt);
    state.speedKmh = state.speedMs * 3.6;
    state.leanAngleRad *= 1 - 4 * dt;
    state.leanDeg = (state.leanAngleRad * 180) / Math.PI;
    state.rpm = Math.max(bike.idleRpm, state.rpm - 5000 * dt);
    return;
  }

  // Timers tick continuously during active session
  state.lapTimeSec += dt;
  state.totalTimeSec += dt;

  // Manual track reset (+5s penalty)
  if (input.reset && state.crashState === 'none') {
    resetBikeToTrack(state, bike, circuit, true, 'MANUAL RESET +5.0s');
    return;
  }

  // Handle active crash slide / recovery
  if (state.crashState !== 'none') {
    state.crashTimer -= dt;
    state.speedMs = Math.max(0, state.speedMs - 14 * dt);
    state.speedKmh = state.speedMs * 3.6;
    const fx = Math.sin(state.yaw);
    const fz = Math.cos(state.yaw);
    state.x += fx * state.speedMs * dt;
    state.z += fz * state.speedMs * dt;
    const q = sampleTrackAt(circuit, state.x, state.z, state.trackSampleIndex);
    state.y = q.groundY;
    state.trackS = q.s;
    state.trackSampleIndex = q.sampleIndex;
    state.rpm = Math.max(bike.idleRpm, state.rpm - 6000 * dt);
    state.tcActive = false;
    state.absActive = false;
    state.antiWheelieActive = false;
    if (state.crashTimer <= 0) {
      resetBikeToTrack(
        state,
        bike,
        circuit,
        false,
        state.crashState === 'highside' ? 'HIGHSIDE RECOVERY' : 'LOWSIDE RECOVERY',
      );
      state.crashBanner = null;
    }
    return;
  }

  // Clear temporary reset banner once rider accelerates away
  if (state.crashBanner && state.speedKmh > 65) {
    state.crashBanner = null;
  }

  // 1. Sample track geometry & surface beneath bike
  const trackInfo = sampleTrackAt(circuit, state.x, state.z, state.trackSampleIndex);
  const prevS = state.trackS;
  const prevSector = state.sector;
  state.trackS = trackInfo.s;
  state.trackSampleIndex = trackInfo.sampleIndex;
  state.lateralOffset = trackInfo.lateralOffset;
  state.surface = trackInfo.surface;
  state.y = trackInfo.groundY;
  const headingDelta = normalizeAngle(state.yaw - trackInfo.trackYaw);
  const headingAlignCos = Math.cos(headingDelta);
  state.bankAngleRad = trackInfo.bankAngleRad * headingAlignCos;
  state.sector = trackInfo.sector;

  // Wrong-way check
  const headingDiff = Math.abs(headingDelta);
  state.wrongWay = state.speedKmh > 15 && headingDiff > Math.PI * 0.62;

  // 2. Progressive steering smoothing (auto-scaled for keyboard users vs analog)
  const speedRatio = clamp(state.speedMs / 75, 0, 1);
  const steerRate = input.isAnalogSteer
    ? 14.0
    : 5.8 - speedRatio * 2.1; // Smoother at high speed for keyboard riders
  const returnRate = input.isAnalogSteer ? 16.0 : 8.2;
  const activeRate = Math.abs(input.steer) > Math.abs(state.steerSmoothed) ? steerRate : returnRate;
  state.steerSmoothed += (input.steer - state.steerSmoothed) * Math.min(1, activeRate * dt);

  // 3. Lean-angle dynamics with counter-steer inertia and speed stability
  const maxLeanRad = (bike.maxLeanDeg * Math.PI) / 180;
  // Slightly reduce target lean authority at walking pace so the bike doesn't flop over
  const lowSpeedScale = clamp(state.speedMs / 7.5, 0.12, 1);
  // Subtle high-speed steering attenuation so 1000cc+ remains rideable
  const highSpeedSteerScale = 1 - speedRatio * (input.isAnalogSteer ? 0.08 : 0.14);
  const targetLeanRad = state.steerSmoothed * maxLeanRad * lowSpeedScale * highSpeedSteerScale;

  // Second-order spring-damper roll dynamics governed by steerInertia & gyroscopic stabilization
  const gyroStiffness = 1 + speedRatio * 0.55;
  const invInertia = 1 / Math.max(0.45, bike.steerInertia * (totalMass / 225));
  const rollK = 28 * invInertia * gyroStiffness;
  const rollD = 9.2 * Math.sqrt(invInertia) * (1 + speedRatio * 0.25);

  const leanAccel = (targetLeanRad - state.leanAngleRad) * rollK - state.leanVelocity * rollD;
  state.leanVelocity += leanAccel * dt;
  state.leanAngleRad = clamp(state.leanAngleRad + state.leanVelocity * dt, -maxLeanRad, maxLeanRad);
  state.leanDeg = (state.leanAngleRad * 180) / Math.PI;

  // Visual handlebar angle: brief counter-steer impulse when initiating lean + low-speed direct steer
  const counterSteerImpulse = clamp(-state.leanVelocity * 0.14, -0.22, 0.22);
  const directSteer = (1 - lowSpeedScale) * state.steerSmoothed * 0.35;
  const targetBar = counterSteerImpulse + directSteer;
  state.handlebarSteerRad += (targetBar - state.handlebarSteerRad) * Math.min(1, 14 * dt);

  // 4. Gearbox & Quickshifter
  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - dt);
    if (state.shiftTimer === 0) state.shiftDirection = 0;
  }

  let requestedShift: -1 | 0 | 1 = 0;
  if (input.shiftUp && state.gear < 6) requestedShift = 1;
  else if (input.shiftDown && state.gear > 1) requestedShift = -1;
  else if (assists.autoShift && state.shiftTimer <= 0) {
    if (state.rpm >= bike.shiftRpm && state.gear < 6 && input.throttle > 0.35) {
      requestedShift = 1;
    } else if (state.gear > 1) {
      // Check what RPM would be in lower gear before downshifting
      const lowerRatio =
        bike.gearRatios[state.gear - 2] * bike.primaryDriveRatio * bike.finalDriveRatio;
      const wheelRpm = (state.speedMs / (2 * Math.PI * bike.rearWheelRadiusM)) * 60;
      const lowerGearRpm = wheelRpm * lowerRatio;
      const downshiftTriggerRpm = bike.idleRpm + (bike.redlineRpm - bike.idleRpm) * 0.44;
      if (state.rpm < downshiftTriggerRpm && lowerGearRpm < bike.shiftRpm * 0.88) {
        requestedShift = -1;
      }
    }
  }

  if (requestedShift !== 0 && state.shiftTimer <= 0) {
    state.gear = clamp(state.gear + requestedShift, 1, 6);
    state.shiftTimer = requestedShift > 0 ? 0.075 : 0.085;
    state.shiftDirection = requestedShift;
  }

  // 5. Engine RPM & Torque Curve Lookup
  const gearRatio = bike.gearRatios[state.gear - 1];
  const totalDriveRatio = gearRatio * bike.primaryDriveRatio * bike.finalDriveRatio;
  const wheelRpm = (state.speedMs / (2 * Math.PI * bike.rearWheelRadiusM)) * 60;
  const wheelDrivenRpm = wheelRpm * totalDriveRatio;

  // Authentic racing clutch slip on launch (holds RPM in meat of powerband until wheel speed catches up)
  const launchSlipRpm =
    state.gear === 1 && input.throttle > 0.2
      ? bike.idleRpm + input.throttle * (bike.peakTorqueRpm * 0.82 - bike.idleRpm)
      : bike.idleRpm;
  const clutchZone = clamp(1 - state.speedMs / 24, 0, 1);
  let targetRpm = Math.max(wheelDrivenRpm, launchSlipRpm * clutchZone + bike.idleRpm * (1 - clutchZone));
  // Auto-blip RPM on downshift
  if (state.shiftTimer > 0 && state.shiftDirection === -1) {
    targetRpm += 1300 * (state.shiftTimer / 0.085);
  }
  targetRpm = clamp(targetRpm, bike.idleRpm, bike.redlineRpm + 250);
  state.rpm += (targetRpm - state.rpm) * Math.min(1, 24 * dt);

  const crankTorqueNm = sampleTorqueNm(bike, state.rpm);
  state.torqueNm = crankTorqueNm;

  // Quickshifter cuts ignition briefly during upshift
  const shiftCut = state.shiftTimer > 0 && state.shiftDirection === 1 ? 0.08 : 1.0;
  const rawThrottle = clamp(input.throttle, 0, 1);

  // 6. Tire Grip, Surface Multiplier & Friction Circle
  const baseMu = assists.wetMode ? bike.tireGripWet : bike.tireGripDry;
  let surfaceMuMult = 1.0;
  if (state.surface === 'curb') {
    surfaceMuMult = assists.wetMode ? 0.64 : 0.85;
  } else if (state.surface === 'offtrack') {
    surfaceMuMult = assists.wetMode ? 0.42 : 0.52;
  }

  // Tire temperature warms under lateral/longitudinal load, cools in rain
  const tireWork = Math.abs(state.latG) * 2.2 + Math.abs(state.accelG) * 1.4;
  const ambientTargetC = assists.wetMode ? 62 : 74;
  const targetTempC = clamp(ambientTargetC + tireWork * 14, 55, 114);
  state.tireTempC += (targetTempC - state.tireTempC) * (0.12 * dt);
  // Optimal tire window 82-105C
  const tempGripFactor =
    state.tireTempC < 78
      ? 0.92 + ((state.tireTempC - 55) / 23) * 0.08
      : state.tireTempC > 108
        ? Math.max(0.88, 1 - (state.tireTempC - 108) * 0.012)
        : 1.0;

  const effectiveMu = baseMu * surfaceMuMult * tempGripFactor;

  // 7. Cornering Kinematics & Banked Camber Support
  // state.bankAngleRad is already aligned with bike heading relative to track tangent
  const alignedBankRad = state.bankAngleRad;

  // Gravity-balanced motorcycle lateral acceleration: a_lat = g * tan(lean)
  // Banking adds normal force component assisting the turn (reduces tire lateral friction demand!)
  const leanTan = Math.tan(clamp(state.leanAngleRad, -1.12, 1.12));
  const rawLatAccel = g * leanTan;
  // Friction-demanded lateral acceleration is reduced by road banking aligned with the turn
  const bankSupportAccel = g * Math.sin(alignedBankRad);
  const tireLatAccelDemand = rawLatAccel - bankSupportAccel;

  // Maximum lateral acceleration the tires can sustain
  const maxTireAccel = effectiveMu * g;
  const latGripRatio = Math.abs(tireLatAccelDemand) / Math.max(0.5, maxTireAccel);

  // 8. Longitudinal Forces: Drive, Engine Braking, Front/Rear Brakes, Aero Drag
  const effectiveThrottle = rawThrottle * shiftCut;
  state.tcActive = false;
  state.antiWheelieActive = false;
  state.absActive = false;

  // Desired wheel drive force
  const rawDriveForceN =
    (crankTorqueNm * totalDriveRatio * bike.drivetrainEfficiency * effectiveThrottle) /
    bike.rearWheelRadiusM;

  // Anti-wheelie check (before applying final force): wheelie threshold when drive pitch moment > gravity moment
  const rearToCgM = bike.wheelbaseM * bike.cgFrontBias;
  const wheelieThresholdN = (totalMass * g * rearToCgM) / bike.cgHeightM;

  let driveForceN = rawDriveForceN;
  if (bike.hasAntiWheelie && assists.tc && driveForceN > wheelieThresholdN * 0.95 && state.speedMs > 4) {
    // MotoGP / Hyperbike anti-wheelie lets front wheel skim gently (2-5 deg) while preserving max drive
    const capN = wheelieThresholdN * 1.02;
    if (driveForceN > capN) {
      driveForceN = capN;
      state.antiWheelieActive = true;
    }
  }

  // Friction circle remaining longitudinal traction budget for rear tire
  const rearLatRatio = clamp(latGripRatio, 0, 1.35);
  const availLongGripRatio = Math.sqrt(Math.max(0.04, 1 - Math.min(0.96, rearLatRatio * rearLatRatio)));
  // Instantaneous longitudinal load transfer (under hard acceleration, up to 100% weight shifts to rear tire)
  const estAccelG = clamp((driveForceN / totalMass) / g, 0, 1.8) - clamp(input.frontBrake * bike.maxBrakeDecelG, 0, 1.7);
  const blendedAccelG = state.accelG * 0.35 + estAccelG * 0.65;
  const dynamicTransfer = clamp((blendedAccelG * bike.cgHeightM) / bike.wheelbaseM, -0.45, 0.55);
  const rearLoadFrac = clamp(1 - bike.cgFrontBias + dynamicTransfer, 0.18, 0.98);
  const frontLoadFrac = 1 - rearLoadFrac;
  const rearMaxLongN = totalMass * g * rearLoadFrac * effectiveMu * availLongGripRatio;

  // Traction Control (TC) modulates excess rear drive force smoothly
  if (assists.tc && driveForceN > rearMaxLongN * 0.95 && rawThrottle > 0.15) {
    driveForceN = rearMaxLongN * 0.97;
    state.tcActive = true;
  }

  // Engine braking when throttle closed
  const closedThrottle = Math.max(0, 1 - rawThrottle * 4);
  const rpmNorm = clamp((state.rpm - bike.idleRpm) / (bike.redlineRpm - bike.idleRpm), 0, 1);
  const engineBrakeForceN =
    state.speedMs > 2.5
      ? closedThrottle * bike.peakTorqueNm * bike.engineBrakeFactor * (0.35 + 0.65 * rpmNorm) * (totalDriveRatio / 5.5)
      : 0;

  // Front & Rear Brakes + ABS + Lean-angle braking trail-braking ceiling
  const maxTotalBrakeN = totalMass * bike.maxBrakeDecelG * g;
  let frontBrakeForceN = clamp(input.frontBrake, 0, 1) * maxTotalBrakeN * bike.brakeBiasFront;
  let rearBrakeForceN = clamp(input.rearBrake, 0, 1) * maxTotalBrakeN * (1 - bike.brakeBiasFront);

  // Friction circle braking ceiling
  const frontMaxBrakeN = totalMass * g * frontLoadFrac * effectiveMu * availLongGripRatio * 1.25;
  if (assists.abs && frontBrakeForceN > frontMaxBrakeN * 0.95 && input.frontBrake > 0.1) {
    frontBrakeForceN = frontMaxBrakeN * 0.96;
    state.absActive = true;
  }
  if (assists.abs && rearBrakeForceN > rearMaxLongN * 0.92 && input.rearBrake > 0.1) {
    rearBrakeForceN = rearMaxLongN * 0.94;
    state.absActive = true;
  }

  // Aerodynamic tuck at high speed when bike is relatively upright
  const uprightFactor = clamp(1 - Math.abs(state.leanDeg) / 28, 0, 1);
  const tuckTarget = clamp((state.speedKmh - 135) / 90, 0, 1) * uprightFactor * (1 - input.frontBrake);
  state.aeroTuck += (tuckTarget - state.aeroTuck) * Math.min(1, 4.5 * dt);

  const effectiveCd =
    bike.dragCoefficient * (1 - state.aeroTuck * (1 - bike.tuckCdMultiplier));
  const aeroDragN = 0.5 * 1.225 * effectiveCd * bike.frontalAreaM2 * state.speedMs * state.speedMs;

  // Rolling resistance + off-track gravel drag
  const crr = state.surface === 'offtrack' ? 0.095 : 0.014;
  const rollingDragN = crr * totalMass * g * (state.speedMs > 0.1 ? 1 : 0);

  // Combined longitudinal friction demand
  const totalBrakeN = frontBrakeForceN + rearBrakeForceN + engineBrakeForceN;
  const longForceAppliedN = driveForceN - totalBrakeN;
  const netForceN = longForceAppliedN - aeroDragN - rollingDragN;

  // 9. Friction Circle Evaluation -> Progressive Rear Slide / Lowside / Highside
  const longGripRatio =
    longForceAppliedN >= 0
      ? driveForceN / Math.max(100, totalMass * g * rearLoadFrac * effectiveMu)
      : totalBrakeN / Math.max(100, totalMass * g * effectiveMu * 1.1);

  const combinedGrip = Math.hypot(latGripRatio, longGripRatio * 0.88);
  state.gripUsage += (combinedGrip - state.gripUsage) * Math.min(1, 14 * dt);

  const prevRearSlide = state.rearSlide;
  let targetSlide = 0;
  if (combinedGrip > 0.98 && state.speedMs > 12) {
    targetSlide = clamp((combinedGrip - 0.98) / 0.32, 0, 1);
  }
  state.rearSlide += (targetSlide - state.rearSlide) * Math.min(1, 10 * dt);

  // Highside detection: rider had strong rear slide (>0.58) while leaned and abruptly chopped throttle
  const snappedOffThrottle = prevRearSlide > 0.58 && rawThrottle < 0.08 && Math.abs(state.leanDeg) > 30;
  if (!assists.tc && snappedOffThrottle && state.speedMs > 24) {
    state.crashState = 'highside';
    state.crashTimer = 2.4;
    state.penaltySec += 3.0;
    state.lapTimeSec += 3.0;
    state.totalTimeSec += 3.0;
    state.crashBanner = 'HIGHSIDE CRASH +3.0s';
    return;
  }

  // Lowside detection: extreme overload of friction circle at deep lean angle
  if (state.gripUsage > 1.24 && Math.abs(state.leanDeg) > 40 && state.speedMs > 22) {
    state.crashState = 'lowside';
    state.crashTimer = 2.2;
    state.penaltySec += 2.5;
    state.lapTimeSec += 2.5;
    state.totalTimeSec += 2.5;
    state.crashBanner = 'LOWSIDE SLIDE-OUT +2.5s';
    return;
  }

  // 10. Integrate Forward Velocity & Cornering Yaw Rate
  // Clamp longitudinal acceleration to physical grip when sliding
  const gripDamp = state.rearSlide > 0 ? 1 - state.rearSlide * 0.28 : 1;
  const accelMs2 = (netForceN * gripDamp) / totalMass;
  state.speedMs = Math.max(0, state.speedMs + accelMs2 * dt);
  state.speedKmh = state.speedMs * 3.6;
  state.accelG += (accelMs2 / g - state.accelG) * Math.min(1, 12 * dt);
  state.engineLoad = clamp(rawThrottle * (0.35 + 0.65 * (crankTorqueNm / bike.peakTorqueNm)), 0, 1);

  // Yaw rate from cornering lateral acceleration: omega = a_lat / v
  // If tire grip ceiling is exceeded, bike runs slightly wide (understeer/push)
  const effectiveLatAccel =
    latGripRatio > 1.02
      ? Math.sign(rawLatAccel) *
        (maxTireAccel * (1.02 + (latGripRatio - 1.02) * 0.18) + bankSupportAccel * Math.sign(rawLatAccel))
      : rawLatAccel;
  state.latG += (effectiveLatAccel / g - state.latG) * Math.min(1, 12 * dt);

  let yawRate = 0;
  if (state.speedMs > 0.4) {
    const lowSpeedTurn = (1 - lowSpeedScale) * state.steerSmoothed * 1.45 * clamp(state.speedMs / 3, 0, 1);
    // In Three.js (+X right, +Z forward-0, yaw = atan2(fx, fz)), turning RIGHT decreases yaw!
    yawRate = -(effectiveLatAccel / Math.max(5.5, state.speedMs)) - lowSpeedTurn;
  }
  state.yaw = normalizeAngle(state.yaw + yawRate * dt);

  // Rear slide adds slight outward drift
  const slideDrift = Math.sign(state.leanAngleRad) * state.rearSlide * 3.2;
  state.lateralSlipMs += (slideDrift - state.lateralSlipMs) * Math.min(1, 8 * dt);

  // Move world position
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  // Right vector for current yaw: (cosY, 0, -sinY)? Let's verify:
  // forward = (sinY, 0, cosY). cross(forward, up(0,1,0)) = (-cosY, 0, sinY).
  // Check yaw = PI (facing -Z): forward = (0, 0, -1). cross((0,0,-1), (0,1,0)) = (+1, 0, 0) = +X = RIGHT!
  const rightX = -cosY;
  const rightZ = sinY;

  state.x += (sinY * state.speedMs - rightX * state.lateralSlipMs * 0.35) * dt;
  state.z += (cosY * state.speedMs - rightZ * state.lateralSlipMs * 0.35) * dt;

  // Soft outer safety barrier clamp (keeps bike inside track corridor + runoff, never falls off world)
  const postTrack = sampleTrackAt(circuit, state.x, state.z, state.trackSampleIndex);
  const maxRunoff = circuit.halfWidth + circuit.curbWidth + 9.5;
  if (Math.abs(postTrack.lateralOffset) > maxRunoff) {
    const clampedOffset = Math.sign(postTrack.lateralOffset) * maxRunoff;
    state.x = postTrack.centerPos.x + postTrack.right.x * clampedOffset;
    state.z = postTrack.centerPos.z + postTrack.right.z * clampedOffset;
    state.speedMs *= 0.86;
    state.speedKmh = state.speedMs * 3.6;
  }

  // 11. Suspension Weight Transfer: Front Fork Dive, Rear Squat, & Wheelie Pitch
  const targetFork = clamp(
    0.10 + Math.max(0, -state.accelG) * (0.58 / bike.forkStiffness) - state.wheelieRad * 0.5,
    0,
    1,
  );
  state.forkCompression += (targetFork - state.forkCompression) * Math.min(1, 14 * dt);

  const targetSquat = clamp(0.10 + Math.max(0, state.accelG) * 0.45, 0, 1);
  state.rearSquat += (targetSquat - state.rearSquat) * Math.min(1, 12 * dt);

  // Wheelie dynamics (front wheel lifts under hard drive torque on high-power bikes!)
  const wheelieExcess = driveForceN - wheelieThresholdN * 0.90;
  const wheelieDriveTorque =
    wheelieExcess > 0 && Math.abs(state.leanDeg) < 26 && state.speedMs > 5
      ? (wheelieExcess / Math.max(1200, wheelieThresholdN)) * 8.5 * (1 - Math.abs(state.leanDeg) / 30)
      : 0;
  const wheelieGravityRestore = state.wheelieRad * 16.5 + (state.wheelieRad > 0.005 ? 2.8 : 0);
  const wheelieBrakeDrop = input.frontBrake * 12 + input.rearBrake * 16;
  const wheelieAccel = wheelieDriveTorque - wheelieGravityRestore - wheelieBrakeDrop - state.wheelieVel * 5.2;

  state.wheelieVel += wheelieAccel * dt;
  state.wheelieRad += state.wheelieVel * dt;
  const maxWheelieRad = state.antiWheelieActive ? 0.08 : 0.44;
  if (state.wheelieRad < 0) {
    state.wheelieRad = 0;
    if (state.wheelieVel < 0) state.wheelieVel = 0;
  } else if (state.wheelieRad > maxWheelieRad) {
    state.wheelieRad = maxWheelieRad;
    state.wheelieVel = Math.min(0, state.wheelieVel);
  }

  // Wheel rotation phase
  state.wheelSpinRad = (state.wheelSpinRad + (state.speedMs / bike.rearWheelRadiusM) * dt) % (Math.PI * 2);

  // 12. Sector & Lap Progression
  const newS = postTrack.s;
  const newSector = postTrack.sector;
  if (newS > state.maxLapProgressS && newS - state.maxLapProgressS < 180) {
    state.maxLapProgressS = newS;
  }

  // Sector splits
  if (prevSector === 1 && newSector === 2) {
    const split = state.lapTimeSec - state.sectorStartTimeSec;
    state.currentSectors.s1 = split;
    if (state.bestSectors.s1 === null || split < state.bestSectors.s1) state.bestSectors.s1 = split;
    state.sectorStartTimeSec = state.lapTimeSec;
  } else if (prevSector === 2 && newSector === 3) {
    const split = state.lapTimeSec - state.sectorStartTimeSec;
    state.currentSectors.s2 = split;
    if (state.bestSectors.s2 === null || split < state.bestSectors.s2) state.bestSectors.s2 = split;
    state.sectorStartTimeSec = state.lapTimeSec;
  }

  // Start/Finish line crossing (wrapped from end of lap back to start, after completing > 75% of track)
  if (
    prevS > circuit.totalLength * 0.85 &&
    newS < circuit.totalLength * 0.15 &&
    state.maxLapProgressS > circuit.totalLength * 0.75
  ) {
    const s3Split = state.lapTimeSec - state.sectorStartTimeSec;
    state.currentSectors.s3 = s3Split;
    if (state.bestSectors.s3 === null || s3Split < state.bestSectors.s3) state.bestSectors.s3 = s3Split;

    const completedLapTime = state.lapTimeSec;
    state.lastLapSec = completedLapTime;
    if (state.bestLapSec === null || completedLapTime < state.bestLapSec) {
      state.bestLapSec = completedLapTime;
    }

    if (state.lap >= TOTAL_SESSION_LAPS) {
      state.sessionFinished = true;
    } else {
      state.lap += 1;
      state.lapTimeSec = 0;
      state.sectorStartTimeSec = 0;
      state.maxLapProgressS = newS;
      state.currentSectors = { s1: null, s2: null, s3: null };
    }
  }

  // Update upcoming braking zone Pacenote cue
  state.upcomingCorner = getUpcomingCornerCue(circuit, newS, state.speedKmh);
}

export interface BikeVisualRotation {
  /** World heading around +Y (yaw = atan2(forward.x, forward.z), 0 faces +Z). */
  yawY: number;
  /** Road banking roll around bike local +Z (positive CCW around +Z tilts top toward rider's right -X). */
  bankRollZ: number;
  /** Motorcycle lean + crash roll around bike local +Z (positive steer/lean => positive CCW roll around +Z, tilting top toward rider's right -X). */
  leanRollZ: number;
  /** Wheelie/brake-dive/squat pitch around bike local +X (negative lifts nose +Z toward +Y). */
  pitchX: number;
  /** Handlebar steering head rotation around local +Y (positive right steer => negative Y rotation). */
  steerYawY: number;
}

/**
 * Translates physics state into Three.js right-handed local Euler angles for the
 * motorcycle pivot hierarchy (root -> bankPivot -> leanPivot -> pitchPivot -> frontSteerGroup).
 *
 * Coordinate space convention for the motorcycle mesh:
 *   +Z = forward, +Y = up, -X = rider's right, +X = rider's left.
 * By the right-hand rule around +Z:
 *   (0, 1, 0) rotated by +theta around +Z becomes (-sin(theta), cos(theta), 0),
 * so a POSITIVE (counter-clockwise around +Z) roll tilts the motorcycle top toward -X (rider's RIGHT),
 * matching positive steer input (+1 = right) and positive leanAngleRad (> 0 = leaning right).
 */
export function computeBikeVisualRotation(
  state: Pick<
    BikePhysicsState,
    | 'yaw'
    | 'bankAngleRad'
    | 'leanAngleRad'
    | 'crashState'
    | 'wheelieRad'
    | 'forkCompression'
    | 'rearSquat'
    | 'handlebarSteerRad'
  >,
  elapsedSec = 0,
): BikeVisualRotation {
  let crashRoll = 0;
  if (state.crashState === 'lowside') {
    crashRoll = Math.sign(state.leanAngleRad || 1) * 1.28;
  } else if (state.crashState === 'highside') {
    crashRoll = Math.sin(elapsedSec * 14) * 1.1;
  }

  const brakeDivePitch = state.forkCompression * 0.085;
  const squatPitch = -state.rearSquat * 0.032;

  return {
    yawY: state.yaw,
    bankRollZ: state.bankAngleRad,
    leanRollZ: state.leanAngleRad + crashRoll,
    pitchX: -state.wheelieRad + brakeDivePitch + squatPitch,
    steerYawY: -state.handlebarSteerRad,
  };
}
