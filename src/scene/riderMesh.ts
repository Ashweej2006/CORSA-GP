import * as THREE from 'three';
import type { BikeBodyStyle, BikeSpec } from '../data/bikes';
import type { BikePhysicsState } from '../engine/physics';

export interface RiderPose {
  /** Lateral hip shift in chassisGroup space (-X = rider's right, +X = rider's left) */
  hipShiftX: number;
  /** Vertical hip drop as rider hangs off into a turn */
  hipDropY: number;
  /** Forward torso crouch pitch around +X (positive pitches upper torso forward toward +Z) */
  torsoPitchX: number;
  /** Upper-body hang-off roll around +Z (positive rolls torso top toward rider's right -X) */
  torsoRollZ: number;
  /** Slight torso yaw into the apex around +Y (negative turns chest right toward -X) */
  torsoYawY: number;
  /** Helmet pitch compensation around +X so visor looks forward down the track */
  headPitchX: number;
  /** Helmet apex look yaw around +Y (negative looks right toward -X) */
  headYawY: number;
  /** Horizon-stabilizing helmet counter-roll around +Z */
  headRollZ: number;
  /** Left knee outward extension factor (0..1) when leaning left */
  leftKneeOut: number;
  /** Right knee outward extension factor (0..1) when leaning right */
  rightKneeOut: number;
}

export interface RiderRig {
  group: THREE.Group;
  bodyStyle: BikeBodyStyle;
  pelvisBaseY: number;
  pelvisBaseZ: number;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftShoulderAnchor: THREE.Object3D;
  rightShoulderAnchor: THREE.Object3D;
  leftHipAnchor: THREE.Object3D;
  rightHipAnchor: THREE.Object3D;
  leftUpperArm: THREE.Mesh;
  leftLowerArm: THREE.Mesh;
  leftElbowCap: THREE.Mesh;
  rightUpperArm: THREE.Mesh;
  rightLowerArm: THREE.Mesh;
  rightElbowCap: THREE.Mesh;
  leftThigh: THREE.Mesh;
  leftShin: THREE.Mesh;
  leftKneeGroup: THREE.Group;
  rightThigh: THREE.Mesh;
  rightShin: THREE.Mesh;
  rightKneeGroup: THREE.Group;
  leftGripTarget: THREE.Vector3;
  rightGripTarget: THREE.Vector3;
  leftPegTarget: THREE.Vector3;
  rightPegTarget: THREE.Vector3;
  dispose: () => void;
}

// Pre-allocated zero-GC scratch math objects
const _upAxis = new THREE.Vector3(0, 1, 0);
const _diff = new THREE.Vector3();
const _dirU = new THREE.Vector3();
const _dirV = new THREE.Vector3();
const _poleProj = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _shoulderPos = new THREE.Vector3();
const _hipPos = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _kneePos = new THREE.Vector3();
const _pole = new THREE.Vector3();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure, deterministic MotoGP / Cafe / Adventure rider posture solver.
 * Coordinate convention (chassisGroup local frame):
 *   +Z = forward, +Y = up, -X = rider's RIGHT, +X = rider's LEFT.
 *   Positive state.leanAngleRad = leaning RIGHT (bike top tilts toward -X).
 */
export function computeRiderPose(
  state: Pick<BikePhysicsState, 'leanAngleRad' | 'aeroTuck' | 'forkCompression' | 'speedKmh'>,
  elapsedSec: number,
  bodyStyle: BikeBodyStyle = 'sport',
): RiderPose {
  // Normalized lean in [-1, 1] (+1 = full right lean, -1 = full left lean)
  const leanNorm = clamp(state.leanAngleRad / (Math.PI / 3.1), -1, 1);
  const absLean = Math.abs(leanNorm);

  // Hang-off: slide hips off seat toward the inside of the corner (-X when leaning right)
  const hangScale = bodyStyle === 'adventure' ? 0.65 : 1.0;
  const hipShiftX = -leanNorm * 0.135 * hangScale;
  const hipDropY = -absLean * 0.032 * hangScale;

  // Breathing idle micro-motion when stationary on the grid / showroom turntable
  const idleFactor = clamp(1 - state.speedKmh / 25, 0, 1);
  const breathe = Math.sin(elapsedSec * 2.3) * 0.014 * idleFactor;

  // Torso forward crouch: upright rally posture on ADV, low tuck on Cafe & Sport
  const brakeSitUp = Math.max(0, state.forkCompression - 0.35) * 0.22;
  const basePitch =
    bodyStyle === 'adventure' ? 0.26 : bodyStyle === 'cafe-racer' ? 0.72 : 0.66;
  const tuckGain = bodyStyle === 'adventure' ? 0.22 : 0.30;
  const minPitch = bodyStyle === 'adventure' ? 0.14 : 0.48;
  const torsoPitchX = clamp(
    basePitch + state.aeroTuck * tuckGain - brakeSitUp + breathe,
    minPitch,
    1.04,
  );

  // Rider drops shoulders further inside the turn than the bike chassis
  const torsoRollZ = leanNorm * (bodyStyle === 'adventure' ? 0.18 : 0.24);
  const torsoYawY = -leanNorm * 0.15;

  // Helmet looks ahead over windscreen & turns into apex while counter-rolling for level horizon
  const headPitchX = -torsoPitchX * 0.68 - (bodyStyle === 'adventure' ? 0.02 : 0.06);
  const headYawY = -leanNorm * 0.34;
  const headRollZ = -leanNorm * 0.22;

  // MotoGP knee-down: inside knee opens out toward tarmac, outside knee locks against tank
  const kneeScale = bodyStyle === 'adventure' ? 0.55 : 1.0;
  const rightKneeOut = clamp(leanNorm, 0, 1) * kneeScale;
  const leftKneeOut = clamp(-leanNorm, 0, 1) * kneeScale;

  return {
    hipShiftX,
    hipDropY,
    torsoPitchX,
    torsoRollZ,
    torsoYawY,
    headPitchX,
    headYawY,
    headRollZ,
    leftKneeOut,
    rightKneeOut,
  };
}

/**
 * Analytical 2-bone inverse kinematics solver (zero allocations).
 * Computes middle joint `outMid` between `start` and `end` with segment lengths `len1` and `len2`
 * bending cleanly toward `poleDir`.
 */
export function solveTwoBoneIK(
  start: THREE.Vector3,
  end: THREE.Vector3,
  len1: number,
  len2: number,
  poleDir: THREE.Vector3,
  outMid: THREE.Vector3,
): THREE.Vector3 {
  _diff.subVectors(end, start);
  const rawDist = _diff.length();
  if (rawDist < 1e-5) {
    return outMid.copy(start).addScaledVector(poleDir, len1);
  }

  _dirU.copy(_diff).divideScalar(rawDist);
  const minDist = Math.abs(len1 - len2) + 0.015;
  const maxDist = len1 + len2 - 0.008;
  const d = clamp(rawDist, minDist, maxDist);

  // Law of cosines distance along start->end and perpendicular offset
  const a = (len1 * len1 - len2 * len2 + d * d) / (2 * d);
  const hSq = Math.max(0, len1 * len1 - a * a);
  const h = Math.sqrt(hSq);

  // Orthogonalize pole vector against u
  const dot = poleDir.dot(_dirU);
  _poleProj.copy(_dirU).multiplyScalar(dot);
  _dirV.subVectors(poleDir, _poleProj);
  if (_dirV.lengthSq() < 1e-6) {
    _dirV.set(0, 1, 0);
  } else {
    _dirV.normalize();
  }

  return outMid.copy(start).addScaledVector(_dirU, a).addScaledVector(_dirV, h);
}

/**
 * Aligns a Y-axis unit cylinder/capsule mesh (`height = 1`) cleanly between `a` and `b`.
 */
function placeLimbSegment(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  _segDir.subVectors(b, a);
  const len = Math.max(0.02, _segDir.length());
  _mid.addVectors(a, b).multiplyScalar(0.5);
  mesh.position.copy(_mid);
  mesh.scale.set(1, len, 1);
  _segDir.divideScalar(len);
  mesh.quaternion.setFromUnitVectors(_upAxis, _segDir);
}

/**
 * Builds an articulated procedural 3D MotoGP rider in full leather race suit,
 * aerodynamic back hump, team-livery helmet with smoked visor, knee sliders,
 * and armored racing boots, rigged to connect seamlessly to the bike's seat,
 * footpegs, and clip-on handlebars.
 */
export function createRiderRig(bike: BikeSpec, castShadow: boolean): RiderRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const bodyStyle = bike.geometry.bodyStyle;
  const bw = bike.geometry.bodyWidth;
  const wb = bike.wheelbaseM;
  const frontAxleZ = wb * 0.52;
  const pelvisBaseY = bodyStyle === 'adventure' ? 0.965 : bodyStyle === 'cafe-racer' ? 0.835 : 0.855;
  const pelvisBaseZ = bodyStyle === 'adventure' ? -0.22 : bodyStyle === 'cafe-racer' ? -0.36 : -0.37;

  // Materials calibrated for realistic leather vs glossy helmet vs smoked visor vs titanium sliders
  const suitDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1d24,
      roughness: 0.72,
      metalness: 0.06,
    }),
  );
  const suitPrimaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.primary),
      roughness: 0.58,
      metalness: 0.12,
    }),
  );
  const suitSecondaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.secondary),
      roughness: 0.62,
      metalness: 0.08,
    }),
  );
  const suitAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.accent),
      roughness: 0.45,
      metalness: 0.22,
    }),
  );
  const helmetShellMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(bike.livery.primary),
      roughness: 0.16,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
  );
  const visorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x10141c,
      roughness: 0.06,
      metalness: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    }),
  );
  const sliderWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.42,
      metalness: 0.05,
    }),
  );
  const armorMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9aa3b2,
      roughness: 0.26,
      metalness: 0.85,
    }),
  );
  const bootMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14161b,
      roughness: 0.62,
      metalness: 0.14,
    }),
  );

  const group = new THREE.Group();

  // --- 1. PELVIS / HIPS (seated flush on top of saddle per bike bodyStyle) ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, pelvisBaseZ);
  group.add(pelvisGroup);

  const pelvisMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.22)),
    suitDarkMat,
  );
  pelvisMesh.position.set(0, 0.02, 0);
  pelvisGroup.add(pelvisMesh);

  // Side hip leather bolster panels
  const hipPadGeo = trackGeo(new THREE.SphereGeometry(0.092, 12, 10));
  for (const side of [-1, 1]) {
    const pad = new THREE.Mesh(hipPadGeo, suitDarkMat);
    pad.scale.set(0.85, 0.85, 1.15);
    pad.position.set(side * 0.115, 0.01, -0.01);
    pelvisGroup.add(pad);
  }

  // Hip socket anchors for analytical 2-bone leg IK
  const leftHipAnchor = new THREE.Object3D();
  leftHipAnchor.position.set(0.115, -0.01, 0.04);
  const rightHipAnchor = new THREE.Object3D();
  rightHipAnchor.position.set(-0.115, -0.01, 0.04);
  pelvisGroup.add(leftHipAnchor, rightHipAnchor);

  // --- 2. TORSO, CHEST ARMOR & AERO SPEED HUMP ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.07, 0.02);
  pelvisGroup.add(torsoGroup);

  // Lower abdomen / waist
  const waistMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.132, 0.122, 0.22, 12)),
    suitDarkMat,
  );
  waistMesh.scale.set(1.08, 1.0, 0.84);
  waistMesh.position.set(0, 0.11, 0.0);
  torsoGroup.add(waistMesh);

  // Upper chest / back sculpted racing suit
  const chestMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.28, 0.20)),
    suitPrimaryMat,
  );
  chestMesh.position.set(0, 0.31, 0.01);
  torsoGroup.add(chestMesh);

  // Secondary chest/flank color block & racing stripe
  const chestPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.20, 0.214)),
    suitSecondaryMat,
  );
  chestPanel.position.set(0, 0.31, 0.01);
  torsoGroup.add(chestPanel);

  const spineStripe = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.065, 0.29, 0.03)),
    suitAccentMat,
  );
  spineStripe.position.set(0, 0.30, -0.095);
  torsoGroup.add(spineStripe);

  // Iconic MotoGP Aerodynamic Back Speed Hump
  const humpShape = new THREE.Shape();
  humpShape.moveTo(0, 0);
  humpShape.lineTo(0.095, 0.05);
  humpShape.lineTo(0.085, 0.24);
  humpShape.lineTo(0.0, 0.30);
  humpShape.closePath();
  const humpGeo = trackGeo(
    new THREE.ExtrudeGeometry(humpShape, {
      depth: 0.13,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 2,
    }),
  );
  humpGeo.translate(0, 0, -0.065);
  humpGeo.rotateY(Math.PI / 2);
  const humpMesh = new THREE.Mesh(humpGeo, suitPrimaryMat);
  humpMesh.position.set(0, 0.19, -0.095);
  torsoGroup.add(humpMesh);

  // Shoulder caps + titanium armor sliders
  const shoulderGeo = trackGeo(new THREE.SphereGeometry(0.078, 12, 10));
  const shoulderArmorGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.07, 0.075));
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(shoulderGeo, suitPrimaryMat);
    cap.position.set(side * 0.175, 0.40, 0.01);
    torsoGroup.add(cap);

    const armor = new THREE.Mesh(shoulderArmorGeo, armorMetalMat);
    armor.position.set(side * 0.228, 0.41, 0.01);
    armor.rotation.z = side * -0.22;
    torsoGroup.add(armor);
  }

  // Shoulder anchors for analytical 2-bone arm IK
  const leftShoulderAnchor = new THREE.Object3D();
  leftShoulderAnchor.position.set(0.185, 0.395, 0.01);
  const rightShoulderAnchor = new THREE.Object3D();
  rightShoulderAnchor.position.set(-0.185, 0.395, 0.01);
  torsoGroup.add(leftShoulderAnchor, rightShoulderAnchor);

  // --- 3. NECK & FULL-FACE MOTOGP HELMET ---
  const neckMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.09, 10)),
    suitDarkMat,
  );
  neckMesh.position.set(0, 0.48, 0.02);
  torsoGroup.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, 0.03);
  torsoGroup.add(headGroup);

  // Main glossy helmet shell (slightly elongated front-to-back for modern aero helmet silhouette)
  const helmetGeo = trackGeo(new THREE.SphereGeometry(0.128, 18, 14));
  helmetGeo.scale(0.92, 0.98, 1.12);
  const helmetMesh = new THREE.Mesh(helmetGeo, helmetShellMat);
  helmetMesh.position.set(0, 0.035, 0.01);
  headGroup.add(helmetMesh);

  // Helmet racing crest stripe hugging the rounded dome (from forehead above visor to rear spoiler)
  const helmetStripeGeo = trackGeo(new THREE.TorusGeometry(0.122, 0.013, 8, 20, Math.PI * 0.62));
  helmetStripeGeo.rotateZ(Math.PI * 0.19);
  helmetStripeGeo.rotateY(Math.PI / 2);
  helmetStripeGeo.scale(1.0, 0.98, 1.12);
  const helmetStripe = new THREE.Mesh(helmetStripeGeo, suitAccentMat);
  helmetStripe.position.set(0, 0.035, 0.01);
  headGroup.add(helmetStripe);

  // Aerodynamic rear helmet spoiler wing
  const spoilerGeo = trackGeo(new THREE.BoxGeometry(0.135, 0.022, 0.11));
  const helmetSpoiler = new THREE.Mesh(spoilerGeo, suitSecondaryMat);
  helmetSpoiler.position.set(0, 0.088, -0.125);
  helmetSpoiler.rotation.x = 0.26;
  headGroup.add(helmetSpoiler);

  // Chinbar extension
  const chinGeo = trackGeo(new THREE.BoxGeometry(0.145, 0.068, 0.10));
  const chinBar = new THREE.Mesh(chinGeo, suitDarkMat);
  chinBar.position.set(0, -0.025, 0.105);
  chinBar.rotation.x = 0.15;
  headGroup.add(chinBar);

  // Smoked racing visor wrapping the front (+Z) face of the helmet
  const visorGeo = trackGeo(
    new THREE.CylinderGeometry(0.126, 0.122, 0.086, 16, 1, true, -Math.PI * 0.34, Math.PI * 0.68),
  );
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, 0.042, 0.034);
  headGroup.add(visorMesh);

  // --- 4. ANALYTICAL 2-BONE IK ARMS (Shoulder -> Elbow -> Handlebar Grip) ---
  const upperArmGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.056, 1.0, 10));
  const lowerArmGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.046, 1.0, 10));
  const elbowGeo = trackGeo(new THREE.SphereGeometry(0.052, 10, 8));

  const leftUpperArm = new THREE.Mesh(upperArmGeo, suitPrimaryMat);
  const leftLowerArm = new THREE.Mesh(lowerArmGeo, suitDarkMat);
  const leftElbowCap = new THREE.Mesh(elbowGeo, armorMetalMat);

  const rightUpperArm = new THREE.Mesh(upperArmGeo, suitPrimaryMat);
  const rightLowerArm = new THREE.Mesh(lowerArmGeo, suitDarkMat);
  const rightElbowCap = new THREE.Mesh(elbowGeo, armorMetalMat);

  group.add(
    leftUpperArm,
    leftLowerArm,
    leftElbowCap,
    rightUpperArm,
    rightLowerArm,
    rightElbowCap,
  );

  // --- 5. ANALYTICAL 2-BONE IK LEGS (Hip -> Knee + White Knee Slider -> Footpeg Boot) ---
  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.064, 0.082, 1.0, 12));
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.062, 1.0, 12));
  const kneeCapGeo = trackGeo(new THREE.SphereGeometry(0.062, 10, 8));
  const kneeSliderGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.092, 0.064));

  const makeKneeGroup = (side: 1 | -1): THREE.Group => {
    const kg = new THREE.Group();
    const cap = new THREE.Mesh(kneeCapGeo, suitDarkMat);
    kg.add(cap);
    // Iconic white MotoGP knee slider pad mounted on outer side of knee
    const slider = new THREE.Mesh(kneeSliderGeo, sliderWhiteMat);
    slider.position.set(side * 0.054, -0.005, 0.025);
    slider.rotation.y = side * -0.25;
    kg.add(slider);
    return kg;
  };

  const leftThigh = new THREE.Mesh(thighGeo, suitPrimaryMat);
  const leftShin = new THREE.Mesh(shinGeo, suitDarkMat);
  const leftKneeGroup = makeKneeGroup(1);

  const rightThigh = new THREE.Mesh(thighGeo, suitPrimaryMat);
  const rightShin = new THREE.Mesh(shinGeo, suitDarkMat);
  const rightKneeGroup = makeKneeGroup(-1);

  group.add(leftThigh, leftShin, leftKneeGroup, rightThigh, rightShin, rightKneeGroup);

  // --- 6. ARMORED RACING BOOTS PLANTED ON FOOTPEGS ---
  const pegX = (bodyStyle === 'adventure' ? 0.255 : bodyStyle === 'cafe-racer' ? 0.225 : 0.235) * bw;
  const pegY = bodyStyle === 'cafe-racer' ? 0.43 : 0.44;
  const pegZ = bodyStyle === 'adventure' ? -0.16 : bodyStyle === 'cafe-racer' ? -0.31 : -0.34;

  const bootFootGeo = trackGeo(new THREE.BoxGeometry(0.082, 0.068, 0.21));
  const bootAnkleGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.054, 0.13, 10));
  const toeSliderGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.034, 0.062));

  for (const side of [-1, 1] as const) {
    const boot = new THREE.Group();
    boot.position.set(side * pegX, pegY + 0.04, pegZ + 0.02);
    // Balls-of-feet on pegs (flatter on ADV, toe-down racing tuck on Sport/Cafe)
    boot.rotation.x = bodyStyle === 'adventure' ? 0.12 : 0.28;
    boot.rotation.y = side * -0.10;

    const foot = new THREE.Mesh(bootFootGeo, bootMat);
    foot.position.set(0, 0, 0.03);
    const ankle = new THREE.Mesh(bootAnkleGeo, bootMat);
    ankle.position.set(0, 0.07, -0.04);
    const toe = new THREE.Mesh(toeSliderGeo, armorMetalMat);
    toe.position.set(side * 0.036, -0.01, 0.11);

    boot.add(foot, ankle, toe);
    group.add(boot);
  }

  // Exact handle grip targets & footpeg ankle targets in chassisGroup local space
  const steerHeadZ = bodyStyle === 'adventure' ? frontAxleZ - 0.36 : frontAxleZ - 0.30;
  const gripX = bodyStyle === 'adventure' ? 0.34 : bodyStyle === 'cafe-racer' ? 0.265 : 0.275;
  const gripY = bodyStyle === 'adventure' ? 1.21 : bodyStyle === 'cafe-racer' ? 0.94 : 0.96;
  const gripZ = bodyStyle === 'adventure' ? steerHeadZ - 0.12 : steerHeadZ - 0.08;
  const leftGripTarget = new THREE.Vector3(gripX, gripY, gripZ);
  const rightGripTarget = new THREE.Vector3(-gripX, gripY, gripZ);
  const leftPegTarget = new THREE.Vector3(pegX, pegY + 0.11, pegZ - 0.02);
  const rightPegTarget = new THREE.Vector3(-pegX, pegY + 0.11, pegZ - 0.02);

  // Apply shadow flags cleanly
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = castShadow;
      obj.receiveShadow = castShadow;
    }
  });

  return {
    group,
    bodyStyle,
    pelvisBaseY,
    pelvisBaseZ,
    pelvisGroup,
    torsoGroup,
    headGroup,
    leftShoulderAnchor,
    rightShoulderAnchor,
    leftHipAnchor,
    rightHipAnchor,
    leftUpperArm,
    leftLowerArm,
    leftElbowCap,
    rightUpperArm,
    rightLowerArm,
    rightElbowCap,
    leftThigh,
    leftShin,
    leftKneeGroup,
    rightThigh,
    rightShin,
    rightKneeGroup,
    leftGripTarget,
    rightGripTarget,
    leftPegTarget,
    rightPegTarget,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Updates the articulated 3D MotoGP rider posture, hang-off, aero tuck,
 * look-into-corner helmet rotation, and analytical 2-bone IK arms & legs.
 */
export function updateRiderRigVisuals(
  rider: RiderRig,
  state: Pick<BikePhysicsState, 'leanAngleRad' | 'aeroTuck' | 'forkCompression' | 'speedKmh'>,
  elapsedSec: number,
  visible: boolean,
): void {
  rider.group.visible = visible;
  if (!visible) return;

  const pose = computeRiderPose(state, elapsedSec, rider.bodyStyle);

  // 1. Pelvis hang-off position on seat
  rider.pelvisGroup.position.set(
    pose.hipShiftX,
    rider.pelvisBaseY + pose.hipDropY,
    rider.pelvisBaseZ,
  );
  rider.pelvisGroup.rotation.set(0, pose.torsoYawY * 0.4, pose.torsoRollZ * 0.35);

  // 2. Torso aero tuck + hang-off shoulder lean
  rider.torsoGroup.rotation.set(pose.torsoPitchX, pose.torsoYawY, pose.torsoRollZ);

  // 3. Helmet apex gaze + horizon stabilization
  rider.headGroup.rotation.set(pose.headPitchX, pose.headYawY, pose.headRollZ);

  // Update local sub-matrices inside rider.group so shoulder & hip socket coordinates are fresh
  rider.pelvisGroup.updateMatrix();
  rider.torsoGroup.updateMatrix();
  rider.leftShoulderAnchor.updateMatrix();
  rider.rightShoulderAnchor.updateMatrix();
  rider.leftHipAnchor.updateMatrix();
  rider.rightHipAnchor.updateMatrix();

  // Compute socket positions directly in rider.group (= chassisGroup) local space
  const getLocalInGroup = (anchor: THREE.Object3D, out: THREE.Vector3) => {
    out.set(0, 0, 0);
    let curr: THREE.Object3D | null = anchor;
    while (curr && curr !== rider.group) {
      out.applyMatrix4(curr.matrix);
      curr = curr.parent;
    }
    return out;
  };

  // 4. Solve Left & Right Arm 2-bone IK (Shoulder -> Elbow -> Clip-on Grip)
  const upperArmLen = 0.29;
  const lowerArmLen = 0.28;

  getLocalInGroup(rider.leftShoulderAnchor, _shoulderPos);
  _pole.set(0.85, -0.45, -0.25).normalize();
  solveTwoBoneIK(_shoulderPos, rider.leftGripTarget, upperArmLen, lowerArmLen, _pole, _elbowPos);
  placeLimbSegment(rider.leftUpperArm, _shoulderPos, _elbowPos);
  placeLimbSegment(rider.leftLowerArm, _elbowPos, rider.leftGripTarget);
  rider.leftElbowCap.position.copy(_elbowPos);

  getLocalInGroup(rider.rightShoulderAnchor, _shoulderPos);
  _pole.set(-0.85, -0.45, -0.25).normalize();
  solveTwoBoneIK(_shoulderPos, rider.rightGripTarget, upperArmLen, lowerArmLen, _pole, _elbowPos);
  placeLimbSegment(rider.rightUpperArm, _shoulderPos, _elbowPos);
  placeLimbSegment(rider.rightLowerArm, _elbowPos, rider.rightGripTarget);
  rider.rightElbowCap.position.copy(_elbowPos);

  // 5. Solve Left & Right Leg 2-bone IK (Hip -> Knee + Slider -> Footpeg Boot)
  const thighLen = 0.42;
  const shinLen = 0.40;

  // Left leg (+X side): opens outward (+X) when leaning left
  getLocalInGroup(rider.leftHipAnchor, _hipPos);
  _pole.set(0.28 + pose.leftKneeOut * 1.15, 0.14 - pose.leftKneeOut * 0.25, 0.88).normalize();
  solveTwoBoneIK(_hipPos, rider.leftPegTarget, thighLen, shinLen, _pole, _kneePos);
  placeLimbSegment(rider.leftThigh, _hipPos, _kneePos);
  placeLimbSegment(rider.leftShin, _kneePos, rider.leftPegTarget);
  rider.leftKneeGroup.position.copy(_kneePos);
  rider.leftKneeGroup.rotation.y = pose.leftKneeOut * 0.55;

  // Right leg (-X side): opens outward (-X) when leaning right
  getLocalInGroup(rider.rightHipAnchor, _hipPos);
  _pole.set(-(0.28 + pose.rightKneeOut * 1.15), 0.14 - pose.rightKneeOut * 0.25, 0.88).normalize();
  solveTwoBoneIK(_hipPos, rider.rightPegTarget, thighLen, shinLen, _pole, _kneePos);
  placeLimbSegment(rider.rightThigh, _hipPos, _kneePos);
  placeLimbSegment(rider.rightShin, _kneePos, rider.rightPegTarget);
  rider.rightKneeGroup.position.copy(_kneePos);
  rider.rightKneeGroup.rotation.y = -pose.rightKneeOut * 0.55;
}
