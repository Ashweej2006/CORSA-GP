export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  index: number;
  s: number;              // Cumulative distance from start/finish (m)
  pos: Vec3;              // Centerline position (x, y, z)
  tangent: Vec3;          // Unit forward vector
  right: Vec3;            // Unit right vector (including banking tilt)
  up: Vec3;               // Unit surface normal (including banking tilt)
  flatRight: Vec3;        // Horizontal right vector (y = 0)
  yaw: number;            // atan2(tangent.x, tangent.z)
  curvature: number;      // Signed curvature (1/m): > 0 right turn, < 0 left turn
  bankAngleRad: number;   // Positive = banked inward into the turn (helps cornering)
  sector: 1 | 2 | 3;
}

export interface BrakingZone {
  id: number;
  apexS: number;          // Distance along track of corner apex (m)
  entryS: number;         // Braking zone start (200m before turn-in)
  turnInS: number;        // Approximate turn-in point
  direction: 'L' | 'R';
  severity: 1 | 2 | 3 | 4 | 5 | 6; // Pacenote style: 1 = hairpin, 6 = fast kink
  suggestedSpeedKmh: number;
  name: string;
}

export type SurfaceType = 'tarmac' | 'curb' | 'offtrack';

export interface TrackQueryResult {
  s: number;
  lateralOffset: number;  // Signed distance from centerline (+ = right, - = left)
  surface: SurfaceType;
  groundY: number;
  bankAngleRad: number;   // Signed road tilt relative to horizontal (+ right side higher for left turn, etc.)
  inwardBankRad: number;  // Magnitude of helpful camber aligned with curve direction
  trackYaw: number;
  curvature: number;
  sector: 1 | 2 | 3;
  sampleIndex: number;
  centerPos: Vec3;
  right: Vec3;
  up: Vec3;
}

export interface UpcomingCornerCue {
  zone: BrakingZone;
  distanceToTurnInM: number;
  markerMeters: 200 | 100 | 50 | 0 | null;
  brakeAlert: boolean;
}

export type TrackId = 'technical-gp' | 'valley-speed';

export interface TrackMetadata {
  id: TrackId;
  name: string;
  shortName: string;
  subtitle: string;
  style: string;
  lengthLabel: string;
  maxBankDeg: number;
  halfWidth: number;
}

export const TRACKS: TrackMetadata[] = [
  {
    id: 'technical-gp',
    name: 'Autodromo Corsa — Technical GP',
    shortName: 'Technical GP',
    subtitle: 'Flowing uphill S-chicanes, banked hairpin & stadium bowl',
    style: 'Technical',
    lengthLabel: '2.55 km',
    maxBankDeg: 13,
    halfWidth: 7.4,
  },
  {
    id: 'valley-speed',
    name: 'Sierra Valley — High-Speed Circuit',
    shortName: 'High-Speed Valley',
    subtitle: 'Long full-tuck main straight, 260+ km/h sweepers & 14° valley bowl',
    style: 'High-Speed',
    lengthLabel: '3.45 km',
    maxBankDeg: 14,
    halfWidth: 8.2,
  },
];

export interface CircuitData {
  id: TrackId;
  name: string;
  halfWidth: number;
  curbWidth: number;
  totalLength: number;
  samples: TrackSample[];
  brakingZones: BrakingZone[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface ControlPoint {
  x: number;
  y: number;
  z: number;
  bankDeg: number; // Positive = banks right side DOWN (tilted into right turn); negative = tilted into left turn
}

/**
 * Autodromo Corsa — ~2.55 km Grand Prix circuit with:
 * - Long 520m start/finish straight (clear opening vista!)
 * - T1 fast banked right-hander
 * - T2-T3 flowing uphill S-chicane
 * - T4 banked hairpin (11 deg camber)
 * - Back straight with crest into T5 heavy braking left
 * - T6-T7 double-apex stadium bowl (13 deg banking!)
 * - Final flick onto the main straight
 */
const CIRCUIT_CONTROL_POINTS: ControlPoint[] = [
  // Start/Finish straight heading toward -Z (clear straight ahead from grid at s=0)
  { x: 0, y: 0.0, z: 120, bankDeg: 0 },
  { x: 0, y: 0.0, z: -40, bankDeg: 0 },
  { x: 0, y: 0.2, z: -220, bankDeg: 0 },
  { x: 4, y: 0.5, z: -370, bankDeg: 3 },

  // Turn 1: Fast sweeping right-hander (banked 10 deg)
  { x: 52, y: 1.5, z: -468, bankDeg: 10 },
  { x: 158, y: 3.2, z: -495, bankDeg: 11 },
  { x: 255, y: 5.0, z: -435, bankDeg: 8 },

  // Turn 2-3: Flowing uphill left-right esses
  { x: 295, y: 7.2, z: -315, bankDeg: -6 },
  { x: 245, y: 9.0, z: -200, bankDeg: -8 },
  { x: 280, y: 10.5, z: -90, bankDeg: 7 },
  { x: 385, y: 11.2, z: -35, bankDeg: 9 },

  // Turn 4: Banked southern hairpin (12 deg positive camber)
  { x: 470, y: 9.8, z: 58, bankDeg: 12 },
  { x: 430, y: 7.5, z: 162, bankDeg: 12 },
  { x: 318, y: 5.5, z: 185, bankDeg: 6 },

  // Back technical straight into Turn 5 heavy braking left
  { x: 220, y: 4.2, z: 130, bankDeg: 0 },
  { x: 150, y: 3.0, z: 185, bankDeg: -9 },
  { x: 175, y: 2.2, z: 295, bankDeg: -10 },

  // Turn 6-7: Wide banked final bowl (13 deg camber) leading back to main straight
  { x: 120, y: 1.2, z: 385, bankDeg: 12 },
  { x: 32, y: 0.4, z: 358, bankDeg: 13 },
  { x: 0, y: 0.0, z: 255, bankDeg: 4 },
];

/**
 * Sierra Valley — ~3.45 km High-Speed Circuit:
 * - Long 880m full-tuck main straight (lets 1000cc/1300cc stretch 6th gear!)
 * - Fast 240 km/h banked right sweeper (Valley Crest)
 * - Sweeping downhill valley S-kink
 * - 14 deg banked high-speed Canyon Bowl hairpin
 * - Blistering back straight with gentle elevation rise
 * - Final sweeping double-apex onto the front straight
 */
const VALLEY_SPEED_CONTROL_POINTS: ControlPoint[] = [
  // Long Main Straight heading toward -Z
  { x: 0, y: 0.0, z: 220, bankDeg: 0 },
  { x: 0, y: 0.0, z: -20, bankDeg: 0 },
  { x: 0, y: 0.4, z: -280, bankDeg: 0 },
  { x: 0, y: 1.5, z: -560, bankDeg: 2 },

  // Turn 1: Ultra-fast sweeping right-hander over Valley Crest
  { x: 68, y: 4.0, z: -720, bankDeg: 11 },
  { x: 225, y: 7.2, z: -765, bankDeg: 12 },
  { x: 390, y: 9.0, z: -660, bankDeg: 9 },

  // Turn 2-3: High-speed downhill valley S-kink
  { x: 485, y: 6.5, z: -440, bankDeg: 4 },
  { x: 455, y: 3.5, z: -200, bankDeg: -7 },
  { x: 520, y: 2.0, z: 30, bankDeg: 8 },

  // Turn 4: 14 deg Banked Canyon Bowl
  { x: 610, y: 3.2, z: 230, bankDeg: 14 },
  { x: 535, y: 4.5, z: 420, bankDeg: 14 },
  { x: 350, y: 5.0, z: 485, bankDeg: 10 },

  // High-speed back straight sweeping gently back toward paddock
  { x: 170, y: 3.6, z: 430, bankDeg: 5 },
  { x: 52, y: 1.8, z: 445, bankDeg: 11 },
  { x: 0, y: 0.5, z: 360, bankDeg: 6 },
];

const TRACK_CONTROL_POINTS: Record<TrackId, ControlPoint[]> = {
  'technical-gp': CIRCUIT_CONTROL_POINTS,
  'valley-speed': VALLEY_SPEED_CONTROL_POINTS,
};

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

const cachedCircuits = new Map<TrackId, CircuitData>();

export function getTrackMeta(trackId: TrackId): TrackMetadata {
  return TRACKS.find((t) => t.id === trackId) ?? TRACKS[0];
}

export function getCircuit(trackId: TrackId = 'technical-gp'): CircuitData {
  const existing = cachedCircuits.get(trackId);
  if (existing) return existing;

  const meta = getTrackMeta(trackId);
  const pts = TRACK_CONTROL_POINTS[meta.id];
  const n = pts.length;
  const subdivisions = 32;
  const totalSamples = n * subdivisions;

  const rawPos: Vec3[] = [];
  const rawBank: number[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < subdivisions; j++) {
      const t = j / subdivisions;
      rawPos.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      });
      rawBank.push((catmullRom(p0.bankDeg, p1.bankDeg, p2.bankDeg, p3.bankDeg, t) * Math.PI) / 180);
    }
  }

  // Cumulative arc length
  const cumS: number[] = new Array(totalSamples).fill(0);
  let totalLength = 0;
  for (let i = 0; i < totalSamples; i++) {
    cumS[i] = totalLength;
    const next = rawPos[(i + 1) % totalSamples];
    totalLength += Math.hypot(
      next.x - rawPos[i].x,
      next.y - rawPos[i].y,
      next.z - rawPos[i].z,
    );
  }

  // Compute tangents, curvatures, and banked frames
  const samples: TrackSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < totalSamples; i++) {
    const prev = rawPos[(i - 1 + totalSamples) % totalSamples];
    const curr = rawPos[i];
    const next = rawPos[(i + 1) % totalSamples];

    minX = Math.min(minX, curr.x);
    maxX = Math.max(maxX, curr.x);
    minZ = Math.min(minZ, curr.z);
    maxZ = Math.max(maxZ, curr.z);

    const tangent = normalize3({
      x: next.x - prev.x,
      y: next.y - prev.y,
      z: next.z - prev.z,
    });

    const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
    // Right vector in right-handed Three.js space: tangent x worldUp
    const flatRight = normalize3(cross3(tangent, worldUp));
    const baseUp = normalize3(cross3(flatRight, tangent));

    // Signed curvature in XZ plane: positive = turning right, negative = turning left
    const tPrev = normalize3({ x: curr.x - prev.x, y: 0, z: curr.z - prev.z });
    const tNext = normalize3({ x: next.x - curr.x, y: 0, z: next.z - curr.z });
    const segLen =
      0.5 *
      (Math.hypot(curr.x - prev.x, curr.z - prev.z) +
        Math.hypot(next.x - curr.x, next.z - curr.z));
    // In XZ with Y up, cross(tPrev, tNext).y < 0 means right turn, > 0 means left turn
    const crossY = tPrev.z * tNext.x - tPrev.x * tNext.z;
    // Let's verify sign: if tPrev = (0, 0, -1) and tNext = (0.1, 0, -0.995) (turning RIGHT toward +X):
    // crossY = (-1)*(0.1) - (0)*(-0.995) = -0.1. So right turn has -crossY > 0.
    const curvature = -crossY / Math.max(0.1, segLen);

    // Bank angle: positive bankAngle tilts road so RIGHT side is LOWER and LEFT side is HIGHER
    // (which helps a RIGHT turn!). Negative bankAngle tilts LEFT side LOWER (helps a LEFT turn).
    const bank = rawBank[i];
    const cosB = Math.cos(bank);
    const sinB = Math.sin(bank);
    const right: Vec3 = normalize3({
      x: flatRight.x * cosB - baseUp.x * sinB,
      y: flatRight.y * cosB - baseUp.y * sinB,
      z: flatRight.z * cosB - baseUp.z * sinB,
    });
    const up: Vec3 = normalize3(cross3(right, tangent));

    const yaw = Math.atan2(tangent.x, tangent.z);
    const frac = cumS[i] / totalLength;
    const sector: 1 | 2 | 3 = frac < 0.333 ? 1 : frac < 0.666 ? 2 : 3;

    samples.push({
      index: i,
      s: cumS[i],
      pos: curr,
      tangent,
      right,
      up,
      flatRight,
      yaw,
      curvature,
      bankAngleRad: bank,
      sector,
    });
  }

  // Smooth curvature slightly to find clean braking zone peaks
  const smoothCurv = samples.map((_, i) => {
    let sum = 0;
    const w = 4;
    for (let k = -w; k <= w; k++) {
      sum += samples[(i + k + totalSamples) % totalSamples].curvature;
    }
    return sum / (2 * w + 1);
  });

  // Detect local curvature peaks for automatic 200m/100m/50m braking zones
  const brakingZones: BrakingZone[] = [];
  const cornerNames =
    meta.id === 'valley-speed'
      ? ['Valley Crest', 'Downhill S-Kink', 'Canyon Entry', 'Canyon Bowl', 'Paddock Sweeper']
      : [
          'Curva Grande',
          'Esses Entry',
          'Ridge Apex',
          'Southern Hairpin',
          'Chicane Left',
          'Stadium Bowl',
        ];
  const minCurvature = meta.id === 'valley-speed' ? 0.0044 : 0.0082;

  for (let i = 0; i < totalSamples; i++) {
    const c = Math.abs(smoothCurv[i]);
    if (c < minCurvature) continue;
    // Check if local maximum within +/- 18 samples (~85m)
    let isPeak = true;
    for (let k = -18; k <= 18; k++) {
      if (k === 0) continue;
      if (Math.abs(smoothCurv[(i + k + totalSamples) % totalSamples]) > c) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak) continue;

    const apexS = samples[i].s;
    // Avoid duplicates too close together
    const tooClose = brakingZones.some((z) => {
      const diff = Math.abs(z.apexS - apexS);
      return Math.min(diff, totalLength - diff) < 165;
    });
    if (tooClose) continue;

    const direction: 'L' | 'R' = smoothCurv[i] >= 0 ? 'R' : 'L';
    // Estimate safe apex speed from curvature radius R = 1/c and ~1.35G lateral capability
    const radiusM = 1 / Math.max(0.002, c);
    const bankBonus = Math.abs(samples[i].bankAngleRad) * 0.7;
    const safeSpeedMs = Math.sqrt(radiusM * 9.81 * (1.28 + bankBonus));
    const suggestedSpeedKmh = Math.round(Math.min(255, Math.max(68, safeSpeedMs * 3.6)));

    let severity: 1 | 2 | 3 | 4 | 5 | 6 = 4;
    if (suggestedSpeedKmh < 95) severity = 1;
    else if (suggestedSpeedKmh < 120) severity = 2;
    else if (suggestedSpeedKmh < 145) severity = 3;
    else if (suggestedSpeedKmh < 175) severity = 4;
    else if (suggestedSpeedKmh < 205) severity = 5;
    else severity = 6;

    const turnInOffset = 45; // meters before apex
    const turnInS = (apexS - turnInOffset + totalLength) % totalLength;
    const entryS = (turnInS - 210 + totalLength) % totalLength;

    brakingZones.push({
      id: brakingZones.length + 1,
      apexS,
      entryS,
      turnInS,
      direction,
      severity,
      suggestedSpeedKmh,
      name: cornerNames[brakingZones.length % cornerNames.length],
    });
  }

  brakingZones.sort((a, b) => a.apexS - b.apexS);

  const built: CircuitData = {
    id: meta.id,
    name: meta.name,
    halfWidth: meta.halfWidth,
    curbWidth: 1.5, // 1.5m red-and-white curbs on each side
    totalLength,
    samples,
    brakingZones,
    bounds: { minX, maxX, minZ, maxZ },
  };

  cachedCircuits.set(meta.id, built);
  return built;
}

/**
 * Sample track frame at any arc-length distance s (wrapping around totalLength).
 */
export function sampleTrackByS(circuit: CircuitData, sRaw: number): TrackSample {
  const len = circuit.totalLength;
  const s = ((sRaw % len) + len) % len;
  const samples = circuit.samples;
  const n = samples.length;

  // Binary search on monotonic s
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  const a = samples[lo];
  const b = samples[(lo + 1) % n];
  const segLen = lo === n - 1 ? len - a.s : b.s - a.s;
  const t = segLen > 0.0001 ? Math.min(1, Math.max(0, (s - a.s) / segLen)) : 0;

  const lerp = (u: number, v: number) => u + (v - u) * t;
  const pos = { x: lerp(a.pos.x, b.pos.x), y: lerp(a.pos.y, b.pos.y), z: lerp(a.pos.z, b.pos.z) };
  const tangent = normalize3({
    x: lerp(a.tangent.x, b.tangent.x),
    y: lerp(a.tangent.y, b.tangent.y),
    z: lerp(a.tangent.z, b.tangent.z),
  });
  const right = normalize3({
    x: lerp(a.right.x, b.right.x),
    y: lerp(a.right.y, b.right.y),
    z: lerp(a.right.z, b.right.z),
  });
  const up = normalize3({
    x: lerp(a.up.x, b.up.x),
    y: lerp(a.up.y, b.up.y),
    z: lerp(a.up.z, b.up.z),
  });
  const flatRight = normalize3({
    x: lerp(a.flatRight.x, b.flatRight.x),
    y: 0,
    z: lerp(a.flatRight.z, b.flatRight.z),
  });

  return {
    index: lo,
    s,
    pos,
    tangent,
    right,
    up,
    flatRight,
    yaw: Math.atan2(tangent.x, tangent.z),
    curvature: lerp(a.curvature, b.curvature),
    bankAngleRad: lerp(a.bankAngleRad, b.bankAngleRad),
    sector: a.sector,
  };
}

/**
 * Find closest point on circuit to world (x, z), optionally hinted by previous sampleIndex.
 */
export function sampleTrackAt(
  circuit: CircuitData,
  x: number,
  z: number,
  hintIndex?: number,
): TrackQueryResult {
  const samples = circuit.samples;
  const n = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    const window = 32;
    for (let k = -window; k <= window; k++) {
      const idx = (hintIndex + k + n) % n;
      const p = samples[idx].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    // Fallback to global search if bike teleported far away
    if (bestDistSq > 900) {
      for (let i = 0; i < n; i++) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  // Refine along segment [bestIdx, bestIdx+1] or [bestIdx-1, bestIdx]
  const curr = samples[bestIdx];
  const next = samples[(bestIdx + 1) % n];
  const prev = samples[(bestIdx - 1 + n) % n];

  const segFwdX = next.pos.x - curr.pos.x;
  const segFwdZ = next.pos.z - curr.pos.z;
  const segFwdLenSq = segFwdX * segFwdX + segFwdZ * segFwdZ || 1;
  const projFwd = ((x - curr.pos.x) * segFwdX + (z - curr.pos.z) * segFwdZ) / segFwdLenSq;

  let sample: TrackSample;
  if (projFwd >= 0 && projFwd <= 1) {
    const segS = bestIdx === n - 1 ? circuit.totalLength - curr.s : next.s - curr.s;
    sample = sampleTrackByS(circuit, curr.s + projFwd * segS);
  } else {
    const segBackX = curr.pos.x - prev.pos.x;
    const segBackZ = curr.pos.z - prev.pos.z;
    const segBackLenSq = segBackX * segBackX + segBackZ * segBackZ || 1;
    const projBack = ((x - prev.pos.x) * segBackX + (z - prev.pos.z) * segBackZ) / segBackLenSq;
    const clamped = Math.min(1, Math.max(0, projBack));
    const segS = bestIdx === 0 ? circuit.totalLength - prev.s : curr.s - prev.s;
    sample = sampleTrackByS(circuit, prev.s + clamped * segS);
  }

  const dx = x - sample.pos.x;
  const dz = z - sample.pos.z;
  // Signed lateral offset along flatRight (+ = right side, - = left side)
  const lateralOffset = dx * sample.flatRight.x + dz * sample.flatRight.z;
  const absLat = Math.abs(lateralOffset);

  let surface: SurfaceType = 'tarmac';
  if (absLat <= circuit.halfWidth) {
    surface = 'tarmac';
  } else if (absLat <= circuit.halfWidth + circuit.curbWidth) {
    surface = 'curb';
  } else {
    surface = 'offtrack';
  }

  // Exact height on banked cross-section
  const clampedLat = Math.min(circuit.halfWidth + circuit.curbWidth + 2.5, Math.max(-(circuit.halfWidth + circuit.curbWidth + 2.5), lateralOffset));
  // Because right.y = -sin(bankAngleRad), positive bank lowers right side and raises left side
  let groundY = sample.pos.y + clampedLat * sample.right.y;
  if (surface === 'curb') {
    groundY += 0.035;
  }

  return {
    s: sample.s,
    lateralOffset,
    surface,
    groundY,
    bankAngleRad: sample.bankAngleRad,
    inwardBankRad: Math.abs(sample.bankAngleRad),
    trackYaw: sample.yaw,
    curvature: sample.curvature,
    sector: sample.sector,
    sampleIndex: bestIdx,
    centerPos: sample.pos,
    right: sample.right,
    up: sample.up,
  };
}

/**
 * Return the next upcoming braking zone within 260m ahead of s.
 */
export function getUpcomingCornerCue(
  circuit: CircuitData,
  currentS: number,
  currentSpeedKmh: number,
): UpcomingCornerCue | null {
  const len = circuit.totalLength;
  let best: UpcomingCornerCue | null = null;
  let bestDist = Infinity;

  for (const zone of circuit.brakingZones) {
    let dist = (zone.turnInS - currentS + len) % len;
    // Allow showing cue slightly past turn-in up to apex
    const distToApex = (zone.apexS - currentS + len) % len;
    if (dist > len - 55 && distToApex < 60) {
      dist = 0;
    }
    if (dist <= 250 && dist < bestDist) {
      bestDist = dist;
      let markerMeters: 200 | 100 | 50 | 0 | null = null;
      if (dist > 155) markerMeters = 200;
      else if (dist > 75) markerMeters = 100;
      else if (dist > 18) markerMeters = 50;
      else markerMeters = 0;

      // Trigger brake alert if approaching significantly faster than safe apex speed
      const speedExcess = currentSpeedKmh - zone.suggestedSpeedKmh;
      const brakeAlert = speedExcess > 24 && dist < Math.min(220, 45 + speedExcess * 1.15);

      best = {
        zone,
        distanceToTurnInM: Math.round(dist),
        markerMeters,
        brakeAlert,
      };
    }
  }

  return best;
}
