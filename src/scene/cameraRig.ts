import * as THREE from 'three';
import type { BikePhysicsState } from '../engine/physics';
import type { BikeRig } from './bikeMesh';

export type CameraMode = 'helmet' | 'chase';

export interface CameraRigState {
  currentPos: THREE.Vector3;
  currentLook: THREE.Vector3;
  currentFov: number;
  accelOffsetZ: number;
  lookIntoCornerYaw: number;
  headRoll: number;
  tuckDropY: number;
  trauma: number;
  orbitAngle: number;
  initialized: boolean;
}

// Pre-allocated zero-GC scratch vectors & quaternions
const _localPos = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _bikeWorldQuat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qExtra = new THREE.Quaternion();

export function createCameraRigState(): CameraRigState {
  return {
    currentPos: new THREE.Vector3(),
    currentLook: new THREE.Vector3(),
    currentFov: 64,
    accelOffsetZ: 0,
    lookIntoCornerYaw: 0,
    headRoll: 0,
    tuckDropY: 0,
    trauma: 0,
    orbitAngle: 0.55,
    initialized: false,
  };
}

/**
 * Updates the Three.js PerspectiveCamera across:
 * 1. Title Showcase Orbit (cinematic grid hero turntable)
 * 2. Pacenote-Inspired Helmet Cam (push-back on accel, push-forward on brake, speed-widening FOV,
 *    aero tuck behind windscreen, automatic Look-Into-Corners apex rotation, tarmac/curb rumble)
 * 3. Smooth Chase Cam (frame-rate independent exponential damping)
 */
export function updateCameraRig(
  camera: THREE.PerspectiveCamera,
  rigState: CameraRigState,
  bikeRig: BikeRig,
  physics: BikePhysicsState,
  mode: CameraMode,
  isTitleScreen: boolean,
  dt: number,
  elapsedSec: number,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

  if (isTitleScreen) {
    // Showcase orbit around the parked motorcycle on the starting grid
    // Frame bike slightly right-of-center so left paddock overlay sits over calm space
    rigState.orbitAngle += safeDt * 0.24;
    const radius = 3.55;
    const angle = Math.sin(rigState.orbitAngle) * 0.65 + 0.68; // Sweeps front-3/4 view cleanly
    const sinY = Math.sin(physics.yaw);
    const cosY = Math.cos(physics.yaw);
    const rightX = -cosY;
    const rightZ = sinY;

    // Position camera in front-right 3/4 view of the bike on the starting grid
    const localX = Math.sin(angle) * radius;
    const localZ = Math.cos(angle) * radius;
    const targetX = physics.x + sinY * localZ + rightX * localX;
    const targetY = physics.y + 1.18 + Math.sin(rigState.orbitAngle * 1.4) * 0.10;
    const targetZ = physics.z + cosY * localZ + rightZ * localX;

    // Shift look-at slightly left so bike sits cleanly in the open right 60% of the viewport
    const lookX = physics.x - rightX * 0.72;
    const lookY = physics.y + 0.72;
    const lookZ = physics.z - rightZ * 0.72;

    const damp = 1 - Math.exp(-6 * safeDt);
    if (!rigState.initialized) {
      rigState.currentPos.set(targetX, targetY, targetZ);
      rigState.currentLook.set(lookX, lookY, lookZ);
      rigState.initialized = true;
    } else {
      rigState.currentPos.lerp(_targetPos.set(targetX, targetY, targetZ), damp);
      rigState.currentLook.lerp(_lookTarget.set(lookX, lookY, lookZ), damp);
    }

    camera.position.copy(rigState.currentPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(rigState.currentLook);
    if (Math.abs(camera.fov - 46) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, 46, 5, safeDt);
      camera.updateProjectionMatrix();
    }
    return;
  }

  // Ensure world matrices of bike rig are fresh for exact helmet attachment
  bikeRig.root.updateMatrixWorld(true);

  // Speed-widening FOV (65 deg standstill -> 85 deg at 320 km/h)
  const speedNorm = THREE.MathUtils.clamp(physics.speedKmh / 315, 0, 1);
  const targetFov = mode === 'helmet' ? 66 + speedNorm * 20 : 58 + speedNorm * 16;
  rigState.currentFov = THREE.MathUtils.damp(rigState.currentFov, targetFov, 6.5, safeDt);
  if (Math.abs(camera.fov - rigState.currentFov) > 0.02) {
    camera.fov = rigState.currentFov;
    camera.updateProjectionMatrix();
  }

  // Subtle tarmac micro-vibration + curb rumble + crash shake
  if (physics.crashState !== 'none') {
    rigState.trauma = Math.min(1, rigState.trauma + safeDt * 3.5);
  } else {
    rigState.trauma = Math.max(0, rigState.trauma - safeDt * 2.4);
  }
  const curbAmp = physics.surface === 'curb' ? 0.018 : physics.surface === 'offtrack' ? 0.028 : 0.0025;
  const rumbleScale = curbAmp * THREE.MathUtils.clamp(physics.speedKmh / 90, 0, 1.3);
  const shakeX =
    Math.sin(elapsedSec * 52) * rumbleScale +
    Math.sin(elapsedSec * 37) * rigState.trauma * rigState.trauma * 0.14;
  const shakeY =
    Math.cos(elapsedSec * 67) * rumbleScale +
    Math.cos(elapsedSec * 43) * rigState.trauma * rigState.trauma * 0.14;

  if (mode === 'helmet') {
    // --- PACENOTE-INSPIRED HELMET / COCKPIT CAM ---
    // 1. Acceleration push-back (-Z) & braking push-forward (+Z)
    const targetAccelZ = THREE.MathUtils.clamp(-physics.accelG * 0.075, -0.095, 0.11);
    rigState.accelOffsetZ = THREE.MathUtils.damp(rigState.accelOffsetZ, targetAccelZ, 8.5, safeDt);

    // 2. High-speed aero tuck behind windscreen bubble
    const targetTuckY = -physics.aeroTuck * 0.14;
    rigState.tuckDropY = THREE.MathUtils.damp(rigState.tuckDropY, targetTuckY, 5.5, safeDt);

    // 3. Automatic "Look into corners" head yaw proportional to lean angle!
    // Leaning RIGHT (+leanAngleRad) => rider turns head RIGHT (-Y rotation in Three.js)
    const targetLookYaw = -physics.leanAngleRad * 0.42;
    rigState.lookIntoCornerYaw = THREE.MathUtils.damp(rigState.lookIntoCornerYaw, targetLookYaw, 7.2, safeDt);

    // 4. Natural MotoGP horizon stabilization: rider's head counter-rolls ~38% of bike lean
    // so you feel extreme lean while keeping the apex horizon readable!
    const targetCounterRoll = physics.leanAngleRad * 0.38;
    rigState.headRoll = THREE.MathUtils.damp(rigState.headRoll, targetCounterRoll, 8.0, safeDt);

    // Rider hangs head slightly inside the turn (body position)
    const hangOffX = -Math.sin(physics.leanAngleRad) * 0.16;

    // Position relative to chassisGroup (bike faces +Z)
    // Framed right behind the triple clamp so gloved hands, bars & 3D TFT dash anchor the bottom third
    const anchorY = bikeRig.helmetAnchor ? bikeRig.helmetAnchor.position.y : 1.31;
    const anchorZ = bikeRig.helmetAnchor ? bikeRig.helmetAnchor.position.z : -0.18;
    _localPos.set(
      hangOffX + shakeX,
      anchorY + rigState.tuckDropY + shakeY,
      anchorZ + rigState.accelOffsetZ + physics.aeroTuck * 0.10,
    );
    bikeRig.chassisGroup.localToWorld(_localPos);
    camera.position.copy(_localPos);

    // Build camera orientation from chassis world quaternion, rotated to look along +Z
    bikeRig.chassisGroup.getWorldQuaternion(_bikeWorldQuat);
    // Three.js camera looks down -Z by default; rotate 180 deg around Y to look forward along bike +Z
    _euler.set(0, Math.PI, 0, 'YXZ');
    _qExtra.setFromEuler(_euler);
    _camQuat.copy(_bikeWorldQuat).multiply(_qExtra);

    // Apply Look-Into-Corners yaw, natural helmet downward pitch over cockpit, and horizon stabilization roll
    const pitchAdjust = -0.15 - physics.aeroTuck * 0.03 + physics.forkCompression * 0.035;
    _euler.set(pitchAdjust, rigState.lookIntoCornerYaw, rigState.headRoll, 'YXZ');
    _qExtra.setFromEuler(_euler);
    _camQuat.multiply(_qExtra);

    camera.quaternion.copy(_camQuat);
    rigState.currentPos.copy(camera.position);
    return;
  }

  // --- SMOOTH CHASE CAM ---
  const sinY = Math.sin(physics.yaw);
  const cosY = Math.cos(physics.yaw);
  _forward.set(sinY, 0, cosY);
  _right.set(-cosY, 0, sinY);
  _up.set(0, 1, 0);

  // Pull back slightly with speed and swing slightly outward into corners to reveal full lean silhouette
  const chaseDist = 3.55 + speedNorm * 0.75 + Math.max(0, physics.accelG) * 0.28;
  const chaseHeight = 1.62 + speedNorm * 0.16;
  const cornerSwing = Math.sin(physics.leanAngleRad) * 0.65;

  _targetPos
    .set(physics.x, physics.y, physics.z)
    .addScaledVector(_forward, -chaseDist)
    .addScaledVector(_right, cornerSwing);
  _targetPos.y += chaseHeight;

  _lookTarget
    .set(physics.x, physics.y + 0.92, physics.z)
    .addScaledVector(_forward, 5.5)
    .addScaledVector(_right, Math.sin(physics.leanAngleRad) * 1.4);

  const posDamp = 1 - Math.exp(-10.5 * safeDt);
  const lookDamp = 1 - Math.exp(-12.5 * safeDt);

  if (!rigState.initialized) {
    rigState.currentPos.copy(_targetPos);
    rigState.currentLook.copy(_lookTarget);
    rigState.initialized = true;
  } else {
    rigState.currentPos.lerp(_targetPos, posDamp);
    rigState.currentLook.lerp(_lookTarget, lookDamp);
  }

  _worldPos.copy(rigState.currentPos);
  _worldPos.x += shakeX * 1.4;
  _worldPos.y += shakeY * 1.4;
  camera.position.copy(_worldPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(rigState.currentLook);
}
