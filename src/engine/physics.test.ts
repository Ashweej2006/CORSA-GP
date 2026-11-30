import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BIKES, computeBikeRatings, getBikeById, sampleTorqueNm } from '../data/bikes';
import { getCircuit, sampleTrackAt, sampleTrackByS } from './track';
import {
  PHYSICS_DT,
  RESET_PENALTY_SEC,
  computeBikeVisualRotation,
  createInitialPhysicsState,
  stepPhysics120Hz,
  updatePhysics,
  type PhysicsAssists,
  type RiderInput,
} from './physics';
import { createCameraRigState, updateCameraRig } from '../scene/cameraRig';
import type { BikeRig } from '../scene/bikeMesh';
import { computeRiderPose, solveTwoBoneIK } from '../scene/riderMesh';
import { AutoOptimizeGovernor, DEFAULT_GRAPHICS_SETTINGS } from './AutoOptimize';
import { computeTiltSteerValue } from './input';
import {
  GhostLapRecorder,
  compressGhostSamples,
  decompressGhostSamples,
  sampleGhostAtTime,
} from './ghost';
import {
  calculateRunRewards,
  consumeTestDriveLocally,
  createDefaultProgress,
  unlockBikeLocally,
} from './progression';

const IDLE_INPUT: RiderInput = {
  throttle: 0,
  frontBrake: 0,
  rearBrake: 0,
  steer: 0,
  shiftUp: false,
  shiftDown: false,
  reset: false,
  isAnalogSteer: false,
};

const DRY_ASSISTS: PhysicsAssists = {
  autoShift: true,
  abs: true,
  tc: true,
  wetMode: false,
};

test('all 7 multi-class bikes derive realistic engineering ratings (including 650cc Cafe Racer & 1200cc ADV)', () => {
  assert.equal(BIKES.length, 7);
  const r125 = computeBikeRatings(getBikeById('gp-125'));
  const r300 = computeBikeRatings(getBikeById('ss-300'));
  const r600 = computeBikeRatings(getBikeById('moto2-600'));
  const rCafe = computeBikeRatings(getBikeById('cafe-650'));
  const r1000 = computeBikeRatings(getBikeById('motogp-1000'));
  const rAdv = computeBikeRatings(getBikeById('adv-1200'));
  const r1300 = computeBikeRatings(getBikeById('hyper-1300'));

  assert.ok(r1000.topSpeed > r600.topSpeed && r600.topSpeed > r300.topSpeed && r300.topSpeed > r125.topSpeed);
  assert.ok(r1000.acceleration > r600.acceleration && r600.acceleration > r125.acceleration);
  assert.ok(r125.control > r1300.control, '125cc must be nimbler than 245kg 1300cc hyperbike');
  assert.ok(r1000.braking > r1300.braking, 'MotoGP carbon brakes must outrate 1300cc heavy hyperbike');
  assert.ok(r1000.theoreticalTopSpeedKmh >= 320, `Expected MotoGP top speed >= 320, got ${r1000.theoreticalTopSpeedKmh}`);
  assert.ok(r125.theoreticalTopSpeedKmh >= 110 && r125.theoreticalTopSpeedKmh <= 155);

  // Verify 650cc Cafe Racer & 1200cc Adventure realistic specs
  const cafeBike = getBikeById('cafe-650');
  const advBike = getBikeById('adv-1200');
  assert.equal(cafeBike.displacementCc, 650);
  assert.equal(cafeBike.geometry.bodyStyle, 'cafe-racer');
  assert.equal(cafeBike.geometry.wheelSpokeStyle, 'wire');
  assert.ok(rCafe.theoreticalTopSpeedKmh >= 175 && rCafe.theoreticalTopSpeedKmh <= 225);

  assert.equal(advBike.displacementCc, 1200);
  assert.equal(advBike.geometry.bodyStyle, 'adventure');
  assert.equal(advBike.geometry.wheelSpokeStyle, 'wire');
  assert.ok(rAdv.acceleration > rCafe.acceleration, '1200cc ADV must out-accelerate 650cc Cafe Racer');
  assert.ok(rAdv.theoreticalTopSpeedKmh >= 210 && rAdv.theoreticalTopSpeedKmh <= 265);
});

test('torque curve lookup interpolates and falls off cleanly past redline', () => {
  const gp = getBikeById('motogp-1000');
  const peak = sampleTorqueNm(gp, gp.peakTorqueRpm);
  const mid = sampleTorqueNm(gp, 6500);
  const over = sampleTorqueNm(gp, gp.redlineRpm + 2000);

  assert.equal(peak, gp.peakTorqueNm);
  assert.ok(mid > 74 && mid < 96);
  assert.ok(over < peak * 0.4, 'Rev limiter must cut torque past redline');
});

test('circuit forms a continuous banked loop with braking zones and surface zones', () => {
  const circuit = getCircuit();
  assert.ok(circuit.totalLength > 1800 && circuit.totalLength < 3500);
  assert.ok(circuit.brakingZones.length >= 4, 'Circuit must detect major braking zones');

  const maxBankDeg = Math.max(...circuit.samples.map((s) => (Math.abs(s.bankAngleRad) * 180) / Math.PI));
  assert.ok(maxBankDeg >= 10, `Expected banked corners >= 10 deg, got ${maxBankDeg}`);

  const s0 = sampleTrackByS(circuit, 20);
  const centerQuery = sampleTrackAt(circuit, s0.pos.x, s0.pos.z, s0.index);
  assert.equal(centerQuery.surface, 'tarmac');

  const curbX = s0.pos.x + s0.flatRight.x * (circuit.halfWidth + 0.6);
  const curbZ = s0.pos.z + s0.flatRight.z * (circuit.halfWidth + 0.6);
  assert.equal(sampleTrackAt(circuit, curbX, curbZ, s0.index).surface, 'curb');

  const offX = s0.pos.x + s0.flatRight.x * (circuit.halfWidth + circuit.curbWidth + 2.5);
  const offZ = s0.pos.z + s0.flatRight.z * (circuit.halfWidth + circuit.curbWidth + 2.5);
  assert.equal(sampleTrackAt(circuit, offX, offZ, s0.index).surface, 'offtrack');
});

test('120Hz physics accelerates through gears and compresses forks under hard braking', () => {
  const circuit = getCircuit();
  const gp = getBikeById('motogp-1000');
  const state = createInitialPhysicsState(gp, circuit);

  // Full throttle for 6.5 seconds
  const steps = updatePhysics(state, gp, circuit, { ...IDLE_INPUT, throttle: 1 }, DRY_ASSISTS, 0.05);
  assert.equal(steps, 6, '0.05s at 120Hz should execute exactly 6 fixed substeps');

  for (let i = 0; i < 120 * 6.5; i++) {
    stepPhysics120Hz(state, gp, circuit, { ...IDLE_INPUT, throttle: 1 }, DRY_ASSISTS);
  }
  assert.ok(state.speedKmh > 220, `Expected MotoGP > 220 km/h after 6.5s, got ${state.speedKmh.toFixed(1)}`);
  assert.ok(state.gear >= 3, `Expected auto-shift into 3rd+ gear, got gear ${state.gear}`);

  const preBrakeSpeed = state.speedKmh;
  for (let i = 0; i < 60; i++) {
    stepPhysics120Hz(state, gp, circuit, { ...IDLE_INPUT, frontBrake: 1 }, DRY_ASSISTS);
  }
  assert.ok(state.speedKmh < preBrakeSpeed - 25, 'Heavy front braking must scrub speed');
  assert.ok(state.forkCompression > 0.35, `Expected fork dive compression > 0.35, got ${state.forkCompression.toFixed(2)}`);
});

test('1000cc MotoGP lifts front wheel (wheelie) under hard throttle with TC off, capped with anti-wheelie TC on', () => {
  const circuit = getCircuit();
  const gp = getBikeById('motogp-1000');

  const stateTcOff = createInitialPhysicsState(gp, circuit);
  const stateTcOn = createInitialPhysicsState(gp, circuit);

  let maxWheelieOff = 0;
  let maxWheelieOn = 0;
  for (let i = 0; i < 120 * 2.5; i++) {
    stepPhysics120Hz(stateTcOff, gp, circuit, { ...IDLE_INPUT, throttle: 1 }, { ...DRY_ASSISTS, tc: false });
    stepPhysics120Hz(stateTcOn, gp, circuit, { ...IDLE_INPUT, throttle: 1 }, { ...DRY_ASSISTS, tc: true });
    maxWheelieOff = Math.max(maxWheelieOff, stateTcOff.wheelieRad);
    maxWheelieOn = Math.max(maxWheelieOn, stateTcOn.wheelieRad);
  }

  assert.ok(maxWheelieOff > 0.09, `Expected aggressive wheelie with TC off, got ${maxWheelieOff.toFixed(3)} rad`);
  assert.ok(maxWheelieOff > maxWheelieOn, 'Anti-wheelie TC must restrain front wheel lift compared to TC off');
});

test('lean dynamics respect bike class max lean angle and wet mode increases friction-circle grip usage', () => {
  const circuit = getCircuit();
  const gp = getBikeById('motogp-1000');
  const hyper = getBikeById('hyper-1300');

  const dryState = createInitialPhysicsState(gp, circuit);
  const wetState = createInitialPhysicsState(gp, circuit);
  dryState.speedMs = 45;
  wetState.speedMs = 45;

  for (let i = 0; i < 120; i++) {
    stepPhysics120Hz(dryState, gp, circuit, { ...IDLE_INPUT, throttle: 0.4, steer: 1, isAnalogSteer: true }, DRY_ASSISTS);
    stepPhysics120Hz(wetState, gp, circuit, { ...IDLE_INPUT, throttle: 0.4, steer: 1, isAnalogSteer: true }, { ...DRY_ASSISTS, wetMode: true });
  }

  assert.ok(dryState.leanDeg > 40 && dryState.leanDeg <= gp.maxLeanDeg + 0.1);
  assert.ok(wetState.gripUsage > dryState.gripUsage, 'Wet tarmac must push tires closer to traction ceiling');

  const hyperState = createInitialPhysicsState(hyper, circuit);
  hyperState.speedMs = 45;
  for (let i = 0; i < 120; i++) {
    stepPhysics120Hz(hyperState, hyper, circuit, { ...IDLE_INPUT, throttle: 0.3, steer: 1, isAnalogSteer: true }, DRY_ASSISTS);
  }
  assert.ok(hyperState.leanDeg <= hyper.maxLeanDeg + 0.1, 'Hyperbike must respect 48 deg max lean limit');
});

test('manual reset applies +5.0s penalty and centers bike cleanly', () => {
  const circuit = getCircuit();
  const bike = getBikeById('ss-300');
  const state = createInitialPhysicsState(bike, circuit);
  state.x += 5;
  state.leanAngleRad = 0.6;
  const beforeLapTime = state.lapTimeSec;

  stepPhysics120Hz(state, bike, circuit, { ...IDLE_INPUT, reset: true }, DRY_ASSISTS);

  assert.equal(state.penaltySec, RESET_PENALTY_SEC);
  assert.ok(Math.abs(state.lapTimeSec - (beforeLapTime + PHYSICS_DT + RESET_PENALTY_SEC)) < 0.02);
  assert.equal(state.leanAngleRad, 0);
});

test('positive steer input maps to CCW +Z roll in 3D coordinate space, tilting bike and helmet cam right while turning right', () => {
  const circuit = getCircuit();
  const gp = getBikeById('motogp-1000');

  const buildMinimalRig = () => {
    const root = new THREE.Group();
    const bankPivot = new THREE.Group();
    const leanPivot = new THREE.Group();
    const pitchPivot = new THREE.Group();
    const chassisGroup = new THREE.Group();
    root.add(bankPivot);
    bankPivot.add(leanPivot);
    leanPivot.add(pitchPivot);
    pitchPivot.add(chassisGroup);
    return { root, bankPivot, leanPivot, pitchPivot, chassisGroup };
  };

  for (const steerSign of [1, -1] as const) {
    const state = createInitialPhysicsState(gp, circuit);
    state.speedMs = 36;
    state.speedKmh = 36 * 3.6;

    const startX = state.x;
    const startZ = state.z;
    const startRight = new THREE.Vector3(-Math.cos(state.yaw), 0, Math.sin(state.yaw));

    for (let i = 0; i < 90; i++) {
      stepPhysics120Hz(
        state,
        gp,
        circuit,
        { ...IDLE_INPUT, throttle: 0.3, steer: steerSign, isAnalogSteer: true },
        DRY_ASSISTS,
      );
    }

    // 1. Physics lean & lateral displacement match steer sign
    assert.ok(
      state.leanAngleRad * steerSign > 0.35,
      `Expected leanAngleRad to match steer sign ${steerSign}, got ${state.leanAngleRad}`,
    );
    const displacement = new THREE.Vector3(state.x - startX, 0, state.z - startZ);
    const latDot = displacement.dot(startRight);
    assert.ok(
      latDot * steerSign > 0.5,
      `Expected bike trajectory to curve in steer direction ${steerSign}, got latDot=${latDot.toFixed(3)}`,
    );

    // 2. Visual rotation around local +Z is positive (CCW around +Z) for positive right steer
    const rot = computeBikeVisualRotation(state, 0);
    assert.ok(
      rot.leanRollZ * steerSign > 0.35,
      `Expected positive CCW +Z roll for right steer (sign ${steerSign}), got ${rot.leanRollZ}`,
    );

    // 3. Apply transforms to exact Three.js pivot hierarchy and inspect world-space bike up vector
    const rig = buildMinimalRig();
    rig.root.position.set(state.x, state.y, state.z);
    rig.root.rotation.set(0, rot.yawY, 0);
    rig.bankPivot.rotation.z = rot.bankRollZ;
    rig.leanPivot.rotation.z = rot.leanRollZ;
    rig.pitchPivot.rotation.x = rot.pitchX;
    rig.root.updateMatrixWorld(true);

    const bikeWorldQuat = new THREE.Quaternion();
    rig.chassisGroup.getWorldQuaternion(bikeWorldQuat);
    const bikeWorldUp = new THREE.Vector3(0, 1, 0).applyQuaternion(bikeWorldQuat);
    const bikeRight = new THREE.Vector3(-Math.cos(state.yaw), 0, Math.sin(state.yaw));
    const leanRightProjection = bikeWorldUp.dot(bikeRight);

    assert.ok(
      leanRightProjection * steerSign > 0.3,
      `Expected world bike up vector to tilt toward side ${steerSign}, got dot=${leanRightProjection.toFixed(3)}`,
    );

    // 4. Helmet cam must also lean toward the same side (horizon-stabilized) and look into the corner
    const camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.1, 1000);
    const camRig = createCameraRigState();
    for (let f = 0; f < 30; f++) {
      updateCameraRig(
        camera,
        camRig,
        rig as unknown as BikeRig,
        state,
        'helmet',
        false,
        1 / 60,
        f / 60,
      );
    }
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const camUpRightDot = camUp.dot(bikeRight);
    const camLookRightDot = camForward.dot(bikeRight);

    assert.ok(
      camUpRightDot * steerSign > 0.12 && Math.abs(camUpRightDot) < Math.abs(leanRightProjection),
      `Expected helmet cam up to lean with bike (stabilized), camDot=${camUpRightDot.toFixed(3)} vs bikeDot=${leanRightProjection.toFixed(3)}`,
    );
    assert.ok(
      camLookRightDot * steerSign > 0.08,
      `Expected helmet cam to look into corner side ${steerSign}, got dot=${camLookRightDot.toFixed(3)}`,
    );
  }

  // 5. Verify road banking aligns bankPivot world up with the banked track surface normal
  const bankedSample = circuit.samples.find((s) => s.bankAngleRad > 0.15);
  assert.ok(bankedSample, 'Circuit must have a > 8.5 deg right-banked corner');

  const bankState = createInitialPhysicsState(gp, circuit);
  bankState.x = bankedSample.pos.x;
  bankState.y = bankedSample.pos.y;
  bankState.z = bankedSample.pos.z;
  bankState.yaw = bankedSample.yaw;
  bankState.trackS = bankedSample.s;
  bankState.trackSampleIndex = bankedSample.index;

  stepPhysics120Hz(bankState, gp, circuit, IDLE_INPUT, DRY_ASSISTS);
  const bankRot = computeBikeVisualRotation(bankState, 0);
  const bankRig = buildMinimalRig();
  bankRig.root.rotation.set(0, bankRot.yawY, 0);
  bankRig.bankPivot.rotation.z = bankRot.bankRollZ;
  bankRig.root.updateMatrixWorld(true);

  const bankWorldQuat = new THREE.Quaternion();
  bankRig.bankPivot.getWorldQuaternion(bankWorldQuat);
  const bankWorldUp = new THREE.Vector3(0, 1, 0).applyQuaternion(bankWorldQuat);
  const trackUp = new THREE.Vector3(bankedSample.up.x, bankedSample.up.y, bankedSample.up.z).normalize();
  assert.ok(
    bankWorldUp.dot(trackUp) > 0.995,
    `Expected bankPivot up to align with banked road normal, got dot=${bankWorldUp.dot(trackUp).toFixed(4)}`,
  );
});

test('AutoOptimizeGovernor steps down shadows -> wetReflections -> roadDetailTrees -> antialiasing -> resolutionScale in exact order', () => {
  const gov = new AutoOptimizeGovernor(
    { ...DEFAULT_GRAPHICS_SETTINGS, mode: 'realistic', autoOptimize: true, targetFps: 60 },
    false,
  );
  assert.equal(gov.getFlags().shadows, true);
  assert.equal(gov.getFlags().wetReflections, true);
  assert.equal(gov.getFlags().roadDetailTrees, true);
  assert.equal(gov.getFlags().antialiasing, true);
  assert.equal(gov.getFlags().resolutionScale, 1.0);

  // Feed sustained low FPS (30 FPS = 33.3ms per frame) and collect degradation steps
  const actions: string[] = [];
  let now = 0;
  for (let i = 0; i < 600; i++) {
    now += 33.4;
    const res = gov.recordFrame(33.4, now);
    if (res.changed && res.snapshot.lastAction) {
      actions.push(res.snapshot.lastAction);
    }
  }

  assert.ok(actions.length >= 5, `Expected >= 5 step-down actions, got ${actions.length}`);
  assert.match(actions[0], /shadows/i);
  assert.match(actions[1], /wet reflections/i);
  assert.match(actions[2], /detail|trees/i);
  assert.match(actions[3], /antialiasing/i);
  assert.match(actions[4], /resolution/i);
  assert.ok(gov.getFlags().resolutionScale < 1.0);

  // Switching to Classic mode sets ultra-performance baseline cleanly
  gov.updateSettings({ ...DEFAULT_GRAPHICS_SETTINGS, mode: 'classic', autoOptimize: true, targetFps: 45 });
  assert.equal(gov.getFlags().shadows, false);
  assert.equal(gov.getFlags().skybox, false);
  assert.equal(gov.getFlags().particles, false);
});

test('High-Speed Valley Circuit builds distinct high-speed banked layout separate from Technical GP', () => {
  const tech = getCircuit('technical-gp');
  const valley = getCircuit('valley-speed');

  assert.equal(tech.id, 'technical-gp');
  assert.equal(valley.id, 'valley-speed');
  assert.ok(valley.totalLength > tech.totalLength + 400, 'Valley circuit should be longer than Technical GP');
  assert.ok(valley.brakingZones.length >= 3, 'Valley circuit must detect braking zones');

  const maxBankDeg = Math.max(...valley.samples.map((s) => (Math.abs(s.bankAngleRad) * 180) / Math.PI));
  assert.ok(maxBankDeg >= 13, `Expected Valley banking >= 13 deg, got ${maxBankDeg.toFixed(1)}`);
});

test('GhostLapRecorder samples at 15 Hz, round-trips compact quantization, and interpolates poses smoothly', () => {
  const rec = new GhostLapRecorder();
  for (let ms = 0; ms <= 2000; ms += 10) {
    const t = ms / 1000;
    rec.maybeRecord({
      t,
      x: t * 25,
      y: 0.5,
      z: -t * 10,
      yaw: 0.2 + t * 0.1,
      lean: 0.4 * Math.sin(t),
      pitch: -0.05,
    });
  }
  const best = rec.commitCompletedLap(2.0);
  assert.ok(best !== null);
  assert.ok(best.length >= 28 && best.length <= 32, `Expected ~30 samples for 2s at 15Hz, got ${best.length}`);

  const packed = compressGhostSamples(best);
  const unpacked = decompressGhostSamples(packed);
  assert.equal(unpacked.length, best.length);

  const mid = sampleGhostAtTime(unpacked, 1.0);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.x - 25) < 0.2, `Expected interpolated x ~ 25, got ${mid.x}`);
  assert.ok(Math.abs(mid.z - -10) < 0.2, `Expected interpolated z ~ -10, got ${mid.z}`);
});

test('Guest-first garage progression awards clean lap credits, unlocks bikes, and gates 2 Free Test Drives to signed-in accounts', () => {
  let state = createDefaultProgress();
  assert.deepEqual(state.ownedBikeIds, ['gp-125']);
  assert.equal(state.credits, 0);

  // Guest cannot consume free test drive until signed in
  const guestDrive = consumeTestDriveLocally(state, 'motogp-1000');
  assert.equal(guestDrive.ok, false);

  // Earning credits from clean laps + personal best unlocks 300cc bike
  const reward = calculateRunRewards({
    completedLaps: 3,
    cleanLaps: 3,
    isNewPersonalBest: true,
    sessionCompleted: true,
    wetMode: false,
  });
  assert.ok(reward.totalCredits >= 250, `Expected >= 250 Cr for 3 clean laps + PB, got ${reward.totalCredits}`);
  state = { ...state, credits: state.credits + reward.totalCredits };

  const unlock = unlockBikeLocally(state, 'ss-300');
  assert.equal(unlock.ok, true);
  assert.ok(unlock.nextState.ownedBikeIds.includes('ss-300'));
  state = unlock.nextState;

  // Signed-in account gets exactly 2 Free Test Drives on locked 1000cc bike
  state = {
    ...state,
    auth: {
      token: 'jwt-test',
      user: { id: 'u1', username: 'ApexRider', email: 'apex@corsagp.com' },
    },
  };
  const td1 = consumeTestDriveLocally(state, 'motogp-1000');
  assert.equal(td1.ok, true);
  assert.equal(td1.remaining, 1);

  const td2 = consumeTestDriveLocally(td1.nextState, 'motogp-1000');
  assert.equal(td2.ok, true);
  assert.equal(td2.remaining, 0);

  const td3 = consumeTestDriveLocally(td2.nextState, 'motogp-1000');
  assert.equal(td3.ok, false);
});

test('MotoGP rider pose hangs off inside the turn, opens inside knee, tucks at speed, and 2-bone IK preserves limb lengths', () => {
  const rightLeanPose = computeRiderPose(
    { leanAngleRad: 0.78, aeroTuck: 0.2, forkCompression: 0.1, speedKmh: 165 },
    1.5,
  );
  // Leaning right (+leanAngleRad): hips shift right (-X), right knee opens, left knee stays tucked, helmet looks right (-Y)
  assert.ok(rightLeanPose.hipShiftX < -0.08, `Expected hipShiftX < -0.08, got ${rightLeanPose.hipShiftX}`);
  assert.ok(rightLeanPose.rightKneeOut > 0.65, `Expected right knee out > 0.65, got ${rightLeanPose.rightKneeOut}`);
  assert.equal(rightLeanPose.leftKneeOut, 0);
  assert.ok(rightLeanPose.headYawY < -0.2, `Expected headYawY < -0.2 (looking right), got ${rightLeanPose.headYawY}`);

  const leftLeanPose = computeRiderPose(
    { leanAngleRad: -0.78, aeroTuck: 0.2, forkCompression: 0.1, speedKmh: 165 },
    1.5,
  );
  assert.ok(leftLeanPose.hipShiftX > 0.08);
  assert.ok(leftLeanPose.leftKneeOut > 0.65);
  assert.equal(leftLeanPose.rightKneeOut, 0);
  assert.ok(leftLeanPose.headYawY > 0.2);

  // High-speed aero tuck pitches torso further forward than upright cruising
  const uprightPose = computeRiderPose(
    { leanAngleRad: 0, aeroTuck: 0, forkCompression: 0, speedKmh: 60 },
    1.5,
  );
  const tuckedPose = computeRiderPose(
    { leanAngleRad: 0, aeroTuck: 1, forkCompression: 0, speedKmh: 290 },
    1.5,
  );
  assert.ok(
    tuckedPose.torsoPitchX > uprightPose.torsoPitchX + 0.2,
    `Expected tucked torsoPitchX (${tuckedPose.torsoPitchX}) > upright (${uprightPose.torsoPitchX}) + 0.2`,
  );

  // 2-bone analytical IK preserves thigh & shin lengths cleanly
  const hip = new THREE.Vector3(-0.12, 0.87, -0.33);
  const peg = new THREE.Vector3(-0.24, 0.55, -0.36);
  const pole = new THREE.Vector3(-0.9, 0.0, 0.8).normalize();
  const knee = solveTwoBoneIK(hip, peg, 0.42, 0.40, pole, new THREE.Vector3());
  const d1 = hip.distanceTo(knee);
  const d2 = knee.distanceTo(peg);
  assert.ok(Math.abs(d1 - 0.42) < 1e-4, `Expected thigh length 0.42, got ${d1}`);
  assert.ok(Math.abs(d2 - 0.40) < 1e-4, `Expected shin length 0.40, got ${d2}`);
  assert.ok(knee.x < hip.x, 'Right knee should bend outward toward -X');

  // Adventure 1200cc uses a noticeably more upright posture than Sport / Cafe Racer
  const advPose = computeRiderPose(
    { leanAngleRad: 0, aeroTuck: 0, forkCompression: 0, speedKmh: 80 },
    1.5,
    'adventure',
  );
  const cafePose = computeRiderPose(
    { leanAngleRad: 0, aeroTuck: 0, forkCompression: 0, speedKmh: 80 },
    1.5,
    'cafe-racer',
  );
  assert.ok(
    advPose.torsoPitchX < cafePose.torsoPitchX - 0.3,
    `Expected ADV rider (${advPose.torsoPitchX.toFixed(2)}) to sit far more upright than Cafe Racer (${cafePose.torsoPitchX.toFixed(2)})`,
  );
});

test('all 3 new biome circuits (Sakura Suzuka, Mirage Dunes, Stelvio Glacier) build continuous banked loops', () => {
  const sakura = getCircuit('sakura-suzuka');
  const desert = getCircuit('desert-dunes');
  const alpine = getCircuit('alpine-glacier');

  assert.equal(sakura.biome, 'sakura');
  assert.equal(desert.biome, 'desert');
  assert.equal(alpine.biome, 'alpine');

  for (const c of [sakura, desert, alpine]) {
    assert.ok(c.totalLength > 2000 && c.totalLength < 4200, `${c.id} length out of expected range: ${c.totalLength}`);
    assert.ok(c.brakingZones.length >= 4, `${c.id} should detect >= 4 braking zones, got ${c.brakingZones.length}`);
    const maxBankDeg = Math.max(...c.samples.map((s) => (Math.abs(s.bankAngleRad) * 180) / Math.PI));
    assert.ok(maxBankDeg >= 11, `${c.id} max banking should be >= 11 deg, got ${maxBankDeg.toFixed(1)}`);
  }

  // Alpine glacier circuit has dramatic mountain elevation climb (>= 20m)
  const alpineMaxY = Math.max(...alpine.samples.map((s) => s.pos.y));
  const alpineMinY = Math.min(...alpine.samples.map((s) => s.pos.y));
  assert.ok(alpineMaxY - alpineMinY >= 20, `Expected Alpine climb >= 20m, got ${(alpineMaxY - alpineMinY).toFixed(1)}m`);
});

test('computeTiltSteerValue maps portrait and landscape gyroscope angles cleanly with deadzone and calibration', () => {
  // Portrait: gamma drives left/right steer, small tilt inside deadzone yields 0
  const center = computeTiltSteerValue({ beta: 40, gamma: 1.5, screenAngle: 0, baselineDeg: 0 });
  assert.ok(center);
  assert.equal(center.steer, 0);

  const rightPortrait = computeTiltSteerValue({ beta: 40, gamma: 20, screenAngle: 0, baselineDeg: 0 });
  const leftPortrait = computeTiltSteerValue({ beta: 40, gamma: -20, screenAngle: 0, baselineDeg: 0 });
  assert.ok(rightPortrait && rightPortrait.steer > 0.45 && rightPortrait.steer < 0.8);
  assert.ok(leftPortrait && leftPortrait.steer < -0.45 && leftPortrait.steer > -0.8);

  // Landscape 90° uses beta relative to calibrated baseline and clamps at maxTiltDeg
  const rightLandscape = computeTiltSteerValue({ beta: 38, gamma: -45, screenAngle: 90, baselineDeg: 4 });
  assert.ok(rightLandscape && rightLandscape.steer === 1);

  // Reverse landscape 270° flips beta sign cleanly and supports axis invert
  const revLandscape = computeTiltSteerValue({ beta: 22, gamma: 0, screenAngle: 270, baselineDeg: 0 });
  const revInverted = computeTiltSteerValue({ beta: 22, gamma: 0, screenAngle: 270, baselineDeg: 0, invert: true });
  assert.ok(revLandscape && revLandscape.steer < -0.5);
  assert.ok(revInverted && revInverted.steer > 0.5);
});

