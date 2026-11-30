export type EngineConfig = 'single' | 'parallel-twin' | 'inline-3' | 'v4' | 'inline-4';

export interface BikeLivery {
  primary: string;
  secondary: string;
  accent: string;
  frame: string;
  wheel: string;
  forkOuter: string;
  forkInner: string;
  caliper: string;
  raceNumber: string;
}

export type BikeBodyStyle = 'sport' | 'cafe-racer' | 'adventure';

export interface BikeGeometryProfile {
  bodyStyle: BikeBodyStyle;
  wheelSpokeStyle: 'cast' | 'wire';
  bodyWidth: number;       // Fairing half-width factor
  tailLength: number;      // Tail cowl length factor
  tireWidthFront: number;  // Visual front tire width (m)
  tireWidthRear: number;   // Visual rear tire width (m)
  hasWinglets: boolean;    // MotoGP aero winglets
  exhaustStyle: 'underbelly' | 'side-gp' | 'dual-hyper' | 'dual-megaphone' | 'adv-upswept';
}

export interface BikeSpec {
  id: string;
  name: string;
  shortName: string;
  className: string;
  tagline: string;
  displacementCc: number;
  engineConfig: EngineConfig;
  engineLabel: string;

  // Real engineering specs
  peakHorsepower: number;     // hp at crankshaft
  peakHpRpm: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  dryWeightKg: number;
  riderWeightKg: number;      // Standard 72 kg geared rider
  wheelbaseM: number;         // Axle-to-axle meters
  cgHeightM: number;          // Combined center of gravity height (m)
  cgFrontBias: number;        // Static front weight distribution (0.48 - 0.54)
  frontalAreaM2: number;      // Rider + fairing frontal area (m^2)
  dragCoefficient: number;    // Cd upright racing crouch
  tuckCdMultiplier: number;   // Cd multiplier when tucked at high speed
  tireWidthRearMm: number;    // Rear tire section width (mm)
  tireGripDry: number;        // Peak friction coefficient mu on dry tarmac
  tireGripWet: number;        // Peak friction coefficient mu on wet tarmac
  maxLeanDeg: number;         // Mechanical/tire lean limit (48 - 62 deg)
  maxBrakeDecelG: number;     // Peak front+rear braking capability (G)
  brakeBiasFront: number;     // Fraction of braking power on front wheel
  forkTravelM: number;        // Front suspension travel (m)
  forkStiffness: number;      // Relative compression resistance
  steerInertia: number;       // Roll/counter-steer inertia factor (lower = nimbler)

  // Powertrain
  idleRpm: number;
  shiftRpm: number;
  redlineRpm: number;
  finalDriveRatio: number;
  primaryDriveRatio: number;
  drivetrainEfficiency: number;
  gearRatios: [number, number, number, number, number, number];
  rearWheelRadiusM: number;
  engineBrakeFactor: number;  // Closed-throttle braking torque multiplier
  /** [rpm, crankshaft torque in Nm] sorted ascending */
  torqueCurve: Array<[number, number]>;

  // Electronics defaults
  hasAntiWheelie: boolean;
  defaultTC: boolean;
  defaultABS: boolean;

  livery: BikeLivery;
  geometry: BikeGeometryProfile;
}

export interface DerivedBikeRatings {
  topSpeed: number;      // 0 - 100
  acceleration: number;  // 0 - 100
  control: number;       // 0 - 100
  braking: number;       // 0 - 100
  theoreticalTopSpeedKmh: number;
  powerToWeightHpPerTon: number;
}

export const BIKES: BikeSpec[] = [
  {
    id: 'gp-125',
    name: 'Aprila RS-125 Junior',
    shortName: '125cc Junior',
    className: '125cc Junior',
    tagline: 'Featherweight corner speed, razor turn-in, and forgiving throttle delivery.',
    displacementCc: 125,
    engineConfig: 'single',
    engineLabel: '125cc Single-Cylinder 4T',
    peakHorsepower: 15,
    peakHpRpm: 10500,
    peakTorqueNm: 11.4,
    peakTorqueRpm: 8200,
    dryWeightKg: 118,
    riderWeightKg: 68,
    wheelbaseM: 1.34,
    cgHeightM: 0.56,
    cgFrontBias: 0.51,
    frontalAreaM2: 0.56,
    dragCoefficient: 0.64,
    tuckCdMultiplier: 0.88,
    tireWidthRearMm: 130,
    tireGripDry: 1.24,
    tireGripWet: 0.90,
    maxLeanDeg: 52,
    maxBrakeDecelG: 1.08,
    brakeBiasFront: 0.72,
    forkTravelM: 0.125,
    forkStiffness: 0.82,
    steerInertia: 0.52,
    idleRpm: 1800,
    shiftRpm: 10900,
    redlineRpm: 11800,
    primaryDriveRatio: 3.15,
    finalDriveRatio: 2.95,
    drivetrainEfficiency: 0.89,
    gearRatios: [2.85, 2.02, 1.56, 1.27, 1.07, 0.93],
    rearWheelRadiusM: 0.305,
    engineBrakeFactor: 0.24,
    torqueCurve: [
      [1800, 6.2],
      [3500, 7.8],
      [5500, 9.4],
      [7500, 10.9],
      [8200, 11.4],
      [9800, 10.7],
      [10500, 10.1],
      [11400, 8.6],
      [11800, 6.8],
    ],
    hasAntiWheelie: false,
    defaultTC: false,
    defaultABS: true,
    livery: {
      primary: '#e11d48',
      secondary: '#f4f4f5',
      accent: '#fbbf24',
      frame: '#52525b',
      wheel: '#18181b',
      forkOuter: '#d4d4d8',
      forkInner: '#a1a1aa',
      caliper: '#71717a',
      raceNumber: '17',
    },
    geometry: {
      bodyStyle: 'sport',
      wheelSpokeStyle: 'cast',
      bodyWidth: 0.84,
      tailLength: 0.92,
      tireWidthFront: 0.10,
      tireWidthRear: 0.13,
      hasWinglets: false,
      exhaustStyle: 'underbelly',
    },
  },
  {
    id: 'ss-300',
    name: 'Kawa Ninja-300 Cup',
    shortName: '300cc Supersport',
    className: '300cc Supersport',
    tagline: 'High-revving twin built for late apex momentum and flowing chicanes.',
    displacementCc: 299,
    engineConfig: 'parallel-twin',
    engineLabel: '299cc Parallel-Twin',
    peakHorsepower: 45,
    peakHpRpm: 12200,
    peakTorqueNm: 28.5,
    peakTorqueRpm: 9800,
    dryWeightKg: 155,
    riderWeightKg: 70,
    wheelbaseM: 1.38,
    cgHeightM: 0.58,
    cgFrontBias: 0.51,
    frontalAreaM2: 0.58,
    dragCoefficient: 0.60,
    tuckCdMultiplier: 0.87,
    tireWidthRearMm: 150,
    tireGripDry: 1.34,
    tireGripWet: 0.96,
    maxLeanDeg: 54,
    maxBrakeDecelG: 1.22,
    brakeBiasFront: 0.75,
    forkTravelM: 0.125,
    forkStiffness: 0.92,
    steerInertia: 0.66,
    idleRpm: 1700,
    shiftRpm: 12600,
    redlineRpm: 13500,
    primaryDriveRatio: 2.35,
    finalDriveRatio: 2.72,
    drivetrainEfficiency: 0.90,
    gearRatios: [2.75, 1.98, 1.54, 1.26, 1.07, 0.94],
    rearWheelRadiusM: 0.312,
    engineBrakeFactor: 0.27,
    torqueCurve: [
      [1700, 14.5],
      [4000, 18.8],
      [6500, 22.8],
      [8500, 26.5],
      [9800, 28.5],
      [11500, 27.2],
      [12200, 26.1],
      [13100, 22.4],
      [13500, 18.0],
    ],
    hasAntiWheelie: false,
    defaultTC: false,
    defaultABS: true,
    livery: {
      primary: '#16a34a',
      secondary: '#18181b',
      accent: '#a3e635',
      frame: '#27272a',
      wheel: '#18181b',
      forkOuter: '#a1a1aa',
      forkInner: '#e4e4e7',
      caliper: '#3f3f46',
      raceNumber: '32',
    },
    geometry: {
      bodyStyle: 'sport',
      wheelSpokeStyle: 'cast',
      bodyWidth: 0.92,
      tailLength: 0.97,
      tireWidthFront: 0.11,
      tireWidthRear: 0.15,
      hasWinglets: false,
      exhaustStyle: 'side-gp',
    },
  },
  {
    id: 'moto2-600',
    name: 'Kalex Tri-600 Moto2',
    shortName: '600cc Moto2',
    className: '600cc Moto2',
    tagline: 'Razor-stiff prototype chassis with a screaming high-RPM powerband.',
    displacementCc: 599,
    engineConfig: 'inline-3',
    engineLabel: '600cc High-Rev Triple',
    peakHorsepower: 132,
    peakHpRpm: 14000,
    peakTorqueNm: 72.0,
    peakTorqueRpm: 11200,
    dryWeightKg: 172,
    riderWeightKg: 72,
    wheelbaseM: 1.40,
    cgHeightM: 0.60,
    cgFrontBias: 0.52,
    frontalAreaM2: 0.60,
    dragCoefficient: 0.58,
    tuckCdMultiplier: 0.86,
    tireWidthRearMm: 190,
    tireGripDry: 1.48,
    tireGripWet: 1.04,
    maxLeanDeg: 58,
    maxBrakeDecelG: 1.42,
    brakeBiasFront: 0.78,
    forkTravelM: 0.12,
    forkStiffness: 1.08,
    steerInertia: 0.76,
    idleRpm: 2000,
    shiftRpm: 14500,
    redlineRpm: 15500,
    primaryDriveRatio: 1.92,
    finalDriveRatio: 2.52,
    drivetrainEfficiency: 0.91,
    gearRatios: [2.58, 1.94, 1.56, 1.31, 1.13, 0.99],
    rearWheelRadiusM: 0.318,
    engineBrakeFactor: 0.30,
    torqueCurve: [
      [2000, 32],
      [4500, 42],
      [7000, 52],
      [9000, 62],
      [11200, 72],
      [13000, 69.5],
      [14000, 66.8],
      [15000, 59],
      [15500, 49],
    ],
    hasAntiWheelie: false,
    defaultTC: true,
    defaultABS: true,
    livery: {
      primary: '#2563eb',
      secondary: '#f8fafc',
      accent: '#38bdf8',
      frame: '#cbd5e1',
      wheel: '#0f172a',
      forkOuter: '#eab308',
      forkInner: '#f8fafc',
      caliper: '#b45309',
      raceNumber: '46',
    },
    geometry: {
      bodyStyle: 'sport',
      wheelSpokeStyle: 'cast',
      bodyWidth: 0.98,
      tailLength: 1.0,
      tireWidthFront: 0.12,
      tireWidthRear: 0.185,
      hasWinglets: false,
      exhaustStyle: 'side-gp',
    },
  },
  {
    id: 'cafe-650',
    name: 'Thruxton 650 Cafe Racer',
    shortName: '650cc Cafe Racer',
    className: '650cc Cafe Racer',
    tagline: 'Stripped-down matte-black parallel twin with clip-ons, wire spokes & punchy mid-range torque.',
    displacementCc: 650,
    engineConfig: 'parallel-twin',
    engineLabel: '650cc Air-Cooled Twin',
    peakHorsepower: 68,
    peakHpRpm: 8200,
    peakTorqueNm: 64.0,
    peakTorqueRpm: 6200,
    dryWeightKg: 178,
    riderWeightKg: 72,
    wheelbaseM: 1.41,
    cgHeightM: 0.56,
    cgFrontBias: 0.50,
    frontalAreaM2: 0.62,
    dragCoefficient: 0.66,
    tuckCdMultiplier: 0.89,
    tireWidthRearMm: 160,
    tireGripDry: 1.36,
    tireGripWet: 0.96,
    maxLeanDeg: 50,
    maxBrakeDecelG: 1.24,
    brakeBiasFront: 0.74,
    forkTravelM: 0.125,
    forkStiffness: 0.94,
    steerInertia: 0.78,
    idleRpm: 1250,
    shiftRpm: 8700,
    redlineRpm: 9400,
    primaryDriveRatio: 2.02,
    finalDriveRatio: 2.48,
    drivetrainEfficiency: 0.90,
    gearRatios: [2.62, 1.92, 1.50, 1.24, 1.05, 0.91],
    rearWheelRadiusM: 0.316,
    engineBrakeFactor: 0.29,
    torqueCurve: [
      [1250, 38],
      [2500, 48],
      [4200, 58],
      [6200, 64],
      [7400, 62],
      [8200, 58.2],
      [9000, 48],
      [9400, 36],
    ],
    hasAntiWheelie: false,
    defaultTC: false,
    defaultABS: true,
    livery: {
      primary: '#191b20',
      secondary: '#262932',
      accent: '#d4af37',
      frame: '#14161b',
      wheel: '#14151a',
      forkOuter: '#1c1f26',
      forkInner: '#d4d4d8',
      caliper: '#71717a',
      raceNumber: '65',
    },
    geometry: {
      bodyStyle: 'cafe-racer',
      wheelSpokeStyle: 'wire',
      bodyWidth: 0.88,
      tailLength: 0.86,
      tireWidthFront: 0.12,
      tireWidthRear: 0.16,
      hasWinglets: false,
      exhaustStyle: 'dual-megaphone',
    },
  },
  {
    id: 'motogp-1000',
    name: 'Desmo GP-26 Factory',
    shortName: '1000cc MotoGP',
    className: '1000cc MotoGP Prototype',
    tagline: '265 hp V4 prototype with carbon brakes, aero winglets, and 62° elbow-down grip.',
    displacementCc: 999,
    engineConfig: 'v4',
    engineLabel: '999cc 90° V4 Desmo',
    peakHorsepower: 265,
    peakHpRpm: 16200,
    peakTorqueNm: 124.0,
    peakTorqueRpm: 13200,
    dryWeightKg: 157,
    riderWeightKg: 70,
    wheelbaseM: 1.43,
    cgHeightM: 0.62,
    cgFrontBias: 0.53,
    frontalAreaM2: 0.61,
    dragCoefficient: 0.58,
    tuckCdMultiplier: 0.85,
    tireWidthRearMm: 205,
    tireGripDry: 1.66,
    tireGripWet: 1.14,
    maxLeanDeg: 62,
    maxBrakeDecelG: 1.68,
    brakeBiasFront: 0.82,
    forkTravelM: 0.115,
    forkStiffness: 1.24,
    steerInertia: 0.72,
    idleRpm: 2600,
    shiftRpm: 16800,
    redlineRpm: 17800,
    primaryDriveRatio: 1.96,
    finalDriveRatio: 2.48,
    drivetrainEfficiency: 0.93,
    gearRatios: [2.56, 1.98, 1.60, 1.34, 1.15, 1.00],
    rearWheelRadiusM: 0.322,
    engineBrakeFactor: 0.34,
    torqueCurve: [
      [2600, 56],
      [5000, 74],
      [8000, 96],
      [10500, 114],
      [13200, 124],
      [15000, 121],
      [16200, 115.8],
      [17200, 102],
      [17800, 86],
    ],
    hasAntiWheelie: true,
    defaultTC: true,
    defaultABS: true,
    livery: {
      primary: '#dc2626',
      secondary: '#111113',
      accent: '#f59e0b',
      frame: '#a1a1aa',
      wheel: '#18181b',
      forkOuter: '#f59e0b',
      forkInner: '#27272a',
      caliper: '#eab308',
      raceNumber: '1',
    },
    geometry: {
      bodyStyle: 'sport',
      wheelSpokeStyle: 'cast',
      bodyWidth: 1.02,
      tailLength: 1.02,
      tireWidthFront: 0.125,
      tireWidthRear: 0.205,
      hasWinglets: true,
      exhaustStyle: 'side-gp',
    },
  },
  {
    id: 'adv-1200',
    name: 'Tiger 1200 Rally ADV',
    shortName: '1200cc Adventure',
    className: '1200cc Adventure',
    tagline: 'Tall long-travel adventure triple with gold USD forks, crash bars & all-weather traction.',
    displacementCc: 1200,
    engineConfig: 'inline-3',
    engineLabel: '1200cc T-Plane Triple',
    peakHorsepower: 150,
    peakHpRpm: 9000,
    peakTorqueNm: 130.0,
    peakTorqueRpm: 7000,
    dryWeightKg: 232,
    riderWeightKg: 75,
    wheelbaseM: 1.56,
    cgHeightM: 0.69,
    cgFrontBias: 0.49,
    frontalAreaM2: 0.78,
    dragCoefficient: 0.68,
    tuckCdMultiplier: 0.92,
    tireWidthRearMm: 150,
    tireGripDry: 1.32,
    tireGripWet: 1.05,
    maxLeanDeg: 47,
    maxBrakeDecelG: 1.26,
    brakeBiasFront: 0.72,
    forkTravelM: 0.21,
    forkStiffness: 0.78,
    steerInertia: 1.04,
    idleRpm: 1200,
    shiftRpm: 9300,
    redlineRpm: 10000,
    primaryDriveRatio: 1.78,
    finalDriveRatio: 2.38,
    drivetrainEfficiency: 0.90,
    gearRatios: [2.58, 1.88, 1.48, 1.22, 1.04, 0.92],
    rearWheelRadiusM: 0.34,
    engineBrakeFactor: 0.31,
    torqueCurve: [
      [1200, 74],
      [2800, 98],
      [4800, 118],
      [7000, 130],
      [8200, 126],
      [9000, 117.5],
      [9600, 102],
      [10000, 82],
    ],
    hasAntiWheelie: true,
    defaultTC: true,
    defaultABS: true,
    livery: {
      primary: '#bfc5ce',
      secondary: '#1c1f26',
      accent: '#e2e8f0',
      frame: '#9ca3af',
      wheel: '#15171c',
      forkOuter: '#d4a024',
      forkInner: '#e4e4e7',
      caliper: '#cbd5e1',
      raceNumber: '12',
    },
    geometry: {
      bodyStyle: 'adventure',
      wheelSpokeStyle: 'wire',
      bodyWidth: 1.04,
      tailLength: 1.04,
      tireWidthFront: 0.115,
      tireWidthRear: 0.165,
      hasWinglets: false,
      exhaustStyle: 'adv-upswept',
    },
  },
  {
    id: 'hyper-1300',
    name: 'Hayabusa R-1300 Apex',
    shortName: '1300cc Hyperbike',
    className: '1300cc Hyperbike',
    tagline: 'Colossal low-end torque and long-wheelbase stability—brake early for heavy inertia.',
    displacementCc: 1340,
    engineConfig: 'inline-4',
    engineLabel: '1340cc Inline-4 Hyper',
    peakHorsepower: 215,
    peakHpRpm: 10000,
    peakTorqueNm: 162.0,
    peakTorqueRpm: 7200,
    dryWeightKg: 245,
    riderWeightKg: 75,
    wheelbaseM: 1.48,
    cgHeightM: 0.59,
    cgFrontBias: 0.50,
    frontalAreaM2: 0.67,
    dragCoefficient: 0.55,
    tuckCdMultiplier: 0.84,
    tireWidthRearMm: 200,
    tireGripDry: 1.38,
    tireGripWet: 0.98,
    maxLeanDeg: 48,
    maxBrakeDecelG: 1.18,
    brakeBiasFront: 0.74,
    forkTravelM: 0.125,
    forkStiffness: 1.05,
    steerInertia: 1.18,
    idleRpm: 1300,
    shiftRpm: 10500,
    redlineRpm: 11200,
    primaryDriveRatio: 1.62,
    finalDriveRatio: 2.28,
    drivetrainEfficiency: 0.91,
    gearRatios: [2.52, 1.86, 1.48, 1.24, 1.07, 0.94],
    rearWheelRadiusM: 0.324,
    engineBrakeFactor: 0.32,
    torqueCurve: [
      [1300, 92],
      [3000, 124],
      [5000, 148],
      [7200, 162],
      [8800, 158],
      [10000, 152],
      [10800, 134],
      [11200, 112],
    ],
    hasAntiWheelie: true,
    defaultTC: true,
    defaultABS: true,
    livery: {
      primary: '#e4e4e7',
      secondary: '#18181b',
      accent: '#f97316',
      frame: '#52525b',
      wheel: '#27272a',
      forkOuter: '#d97706',
      forkInner: '#18181b',
      caliper: '#dc2626',
      raceNumber: '99',
    },
    geometry: {
      bodyStyle: 'sport',
      wheelSpokeStyle: 'cast',
      bodyWidth: 1.16,
      tailLength: 1.12,
      tireWidthFront: 0.125,
      tireWidthRear: 0.20,
      hasWinglets: false,
      exhaustStyle: 'dual-hyper',
    },
  },
];

/**
 * Piecewise-linear torque curve lookup (crankshaft Nm at given RPM).
 * Drops steeply past redline to simulate soft rev limiter.
 */
export function sampleTorqueNm(bike: BikeSpec, rpm: number): number {
  const curve = bike.torqueCurve;
  if (curve.length === 0) return 0;
  if (rpm <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (rpm >= last[0]) {
    const over = (rpm - last[0]) / Math.max(400, bike.redlineRpm * 0.05);
    return Math.max(0, last[1] * Math.max(0, 1 - over));
  }
  for (let i = 0; i < curve.length - 1; i++) {
    const [r0, t0] = curve[i];
    const [r1, t1] = curve[i + 1];
    if (rpm >= r0 && rpm <= r1) {
      const f = (rpm - r0) / Math.max(1, r1 - r0);
      return t0 + (t1 - t0) * f;
    }
  }
  return last[1];
}

/**
 * Compute theoretical drag-limited and gear-limited top speed (m/s)
 * by balancing peak wheel power against aerodynamic drag + rolling resistance.
 */
export function computeTheoreticalTopSpeedMs(bike: BikeSpec): number {
  const airDensity = 1.225;
  const totalMass = bike.dryWeightKg + bike.riderWeightKg;
  const peakWheelPowerW = bike.peakHorsepower * 745.7 * bike.drivetrainEfficiency;
  const crr = 0.014;
  const effectiveCdA = bike.frontalAreaM2 * bike.dragCoefficient * bike.tuckCdMultiplier;

  // Solve 0.5 * rho * CdA * v^3 + Crr * m * g * v = P_wheel via binary search
  let lo = 10;
  let hi = 130;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) * 0.5;
    const pDrag = 0.5 * airDensity * effectiveCdA * mid * mid * mid;
    const pRoll = crr * totalMass * 9.81 * mid;
    if (pDrag + pRoll < peakWheelPowerW) lo = mid;
    else hi = mid;
  }
  const dragLimitedMs = (lo + hi) * 0.5;

  // Also respect 6th-gear redline speed
  const totalRatio6 = bike.gearRatios[5] * bike.primaryDriveRatio * bike.finalDriveRatio;
  const wheelRpmMax = bike.redlineRpm / totalRatio6;
  const gearLimitedMs = (wheelRpmMax / 60) * 2 * Math.PI * bike.rearWheelRadiusM;

  return Math.min(dragLimitedMs, gearLimitedMs);
}

/**
 * Derive 0–100 UI ratings strictly from real engineering parameters.
 */
export function computeBikeRatings(bike: BikeSpec): DerivedBikeRatings {
  const totalMass = bike.dryWeightKg + bike.riderWeightKg;
  const topSpeedMs = computeTheoreticalTopSpeedMs(bike);
  const topSpeedKmh = topSpeedMs * 3.6;

  // Power-to-weight (hp per metric ton, rider included)
  const hpPerTon = (bike.peakHorsepower / totalMass) * 1000;

  // Mid-range torque per kg boosts real-world launch & exit punch
  const midRpm = bike.idleRpm + (bike.redlineRpm - bike.idleRpm) * 0.55;
  const midTorquePerKg = sampleTorqueNm(bike, midRpm) / totalMass;

  // Top speed rating: 110 km/h -> 25, 360 km/h -> 99
  const topSpeed = Math.round(
    Math.min(100, Math.max(15, ((topSpeedKmh - 85) / (365 - 85)) * 100)),
  );

  // Acceleration rating: blends log-scaled power/weight + mid-range torque/kg
  const pwrScore = Math.min(1, Math.log10(1 + hpPerTon / 85) / Math.log10(1 + 1250 / 85));
  const trqScore = Math.min(1, midTorquePerKg / 0.58);
  const acceleration = Math.round(
    Math.min(100, Math.max(14, (pwrScore * 0.72 + trqScore * 0.28) * 100)),
  );

  // Control rating: nimble handling from low mass * wheelbase * steerInertia + high lean + tire grip
  const agilityRaw = 1 / (totalMass * bike.wheelbaseM * bike.steerInertia);
  // Normalize agilityRaw across 125cc (~0.0077) down to 1300cc (~0.0018)
  const agilityNorm = Math.min(1, Math.max(0, (agilityRaw - 0.0014) / (0.0078 - 0.0014)));
  const gripLeanNorm = Math.min(
    1,
    Math.max(0, ((bike.maxLeanDeg - 44) / 20) * 0.55 + ((bike.tireGripDry - 1.15) / 0.55) * 0.45),
  );
  const control = Math.round(
    Math.min(100, Math.max(25, (agilityNorm * 0.56 + gripLeanNorm * 0.44) * 100)),
  );

  // Braking rating: max decel G penalized slightly by high mass inertia
  const massPenalty = Math.max(0, (totalMass - 220) / 350) * 0.14;
  const effectiveBrake = bike.maxBrakeDecelG * (1 - massPenalty);
  const braking = Math.round(
    Math.min(100, Math.max(25, ((effectiveBrake - 0.85) / (1.72 - 0.85)) * 100)),
  );

  return {
    topSpeed,
    acceleration,
    control,
    braking,
    theoreticalTopSpeedKmh: Math.round(topSpeedKmh),
    powerToWeightHpPerTon: Math.round(hpPerTon),
  };
}

let hydratedBikes: BikeSpec[] = BIKES;

/**
 * Merges engineering spec overrides fetched from GET /api/bikes cleanly onto the
 * baseline procedural roster without breaking missing nested fields.
 */
export function hydrateBikesFromServer(overrides: Partial<BikeSpec>[]): BikeSpec[] {
  if (!Array.isArray(overrides) || overrides.length === 0) return hydratedBikes;
  const byId = new Map<string, Partial<BikeSpec>>();
  for (const item of overrides) {
    if (item && typeof item.id === 'string') {
      byId.set(item.id, item);
    }
  }
  hydratedBikes = BIKES.map((base) => {
    const patch = byId.get(base.id);
    if (!patch) return base;
    return {
      ...base,
      ...patch,
      livery: { ...base.livery, ...(patch.livery ?? {}) },
      geometry: { ...base.geometry, ...(patch.geometry ?? {}) },
      torqueCurve:
        Array.isArray(patch.torqueCurve) && patch.torqueCurve.length >= 2
          ? patch.torqueCurve
          : base.torqueCurve,
      gearRatios:
        Array.isArray(patch.gearRatios) && patch.gearRatios.length === 6
          ? patch.gearRatios
          : base.gearRatios,
    };
  });
  return hydratedBikes;
}

export function getAllBikes(): BikeSpec[] {
  return hydratedBikes;
}

export function getBikeById(id: string): BikeSpec {
  return hydratedBikes.find((b) => b.id === id) ?? hydratedBikes[0];
}
