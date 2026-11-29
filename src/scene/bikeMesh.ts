import * as THREE from 'three';
import type { BikeSpec } from '../data/bikes';
import {
  computeBikeVisualRotation,
  type BikePhysicsState,
  type RiderInput,
} from '../engine/physics';
import type { GhostSample } from '../engine/ghost';
import type { ProceduralTextureSet } from './textures';
import { createRiderRig, updateRiderRigVisuals, type RiderRig } from './riderMesh';

export interface BikeRig {
  root: THREE.Group;           // World position + yaw
  bankPivot: THREE.Group;      // Road banking alignment
  leanPivot: THREE.Group;      // Lean roll around ground contact patch
  pitchPivot: THREE.Group;     // Wheelie + fork dive pitch around rear axle
  chassisGroup: THREE.Group;   // Main fairing, tank, frame, rider body
  riderRig: RiderRig;          // Articulated MotoGP rider seated on bike
  frontSteerGroup: THREE.Group;// Steering head + clip-on bars + upper forks + gloved hands
  frontLowerFork: THREE.Group; // Telescoping lower fork sliders + front wheel + fender
  frontWheel: THREE.Group;     // Spinning front tire + spokes + rotors
  rearWheel: THREE.Group;      // Spinning rear tire + spokes + sprocket
  rightWristGroup: THREE.Group;// Throttle twist animation
  rightBrakeFingers: THREE.Mesh;// Brake lever pull animation
  leftClutchFingers: THREE.Mesh;// Clutch pull animation
  leftForearmMesh: THREE.Mesh; // Cockpit-only forearm stub (visible in Helmet Cam)
  rightForearmMesh: THREE.Mesh;// Cockpit-only forearm stub (visible in Helmet Cam)
  rainLightMat: THREE.MeshStandardMaterial;
  helmetAnchor: THREE.Object3D;// Reference anchor for Helmet Cam
  dashCanvas: HTMLCanvasElement;
  dashCtx: CanvasRenderingContext2D;
  dashTex: THREE.CanvasTexture;
  contactShadow: THREE.Mesh;
  dispose: () => void;
}

/**
 * Builds a multi-part composite procedural 3D racing motorcycle tailored to each BikeSpec's
 * wheelbase, tire widths, livery, aero winglets, articulated telescoping front forks,
 * spinning wheels, and cockpit handlebars with animated gloved hands.
 */
export function createBikeRig(
  bike: BikeSpec,
  textures: ProceduralTextureSet,
  castShadow: boolean,
): BikeRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Materials with calibrated roughness/metalness contrast (>= 0.25 variance between adjacent parts)
  const paintPrimary = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(bike.livery.primary),
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
  );
  const paintSecondary = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(bike.livery.secondary),
      roughness: 0.34,
      metalness: 0.2,
      clearcoat: 0.75,
      clearcoatRoughness: 0.14,
    }),
  );
  const paintAccent = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.accent),
      roughness: 0.28,
      metalness: 0.35,
    }),
  );
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      roughness: 0.42,
      metalness: 0.25,
    }),
  );
  const frameAlloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.frame),
      roughness: 0.28,
      metalness: 0.86,
    }),
  );
  const engineDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.58,
      metalness: 0.65,
    }),
  );
  const titaniumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4c8b8,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );
  const forkOuterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.forkOuter),
      roughness: 0.2,
      metalness: 0.9,
    }),
  );
  const forkInnerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.forkInner),
      roughness: 0.12,
      metalness: 0.96,
    }),
  );
  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.caliper),
      roughness: 0.3,
      metalness: 0.85,
    }),
  );
  const tireRubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x17181c,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const wheelRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.wheel),
      roughness: 0.32,
      metalness: 0.72,
    }),
  );
  const discSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb8bec8,
      roughness: 0.26,
      metalness: 0.92,
    }),
  );
  const seatLeatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x15161a,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const gloveLeatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d23,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const gloveAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bike.livery.primary),
      roughness: 0.68,
      metalness: 0.08,
    }),
  );
  const suitSleeveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x202229,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );
  const windscreenMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x9ec5e6,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      clearcoat: 1.0,
    }),
  );
  const rainLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 0.3,
      roughness: 0.3,
    }),
  );

  // Live 3D Cockpit TFT Dash texture
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 128;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(dashTex);

  const dashScreenMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: dashTex,
    }),
  );

  // Hierarchy: root (x,y,z,yaw) -> bankPivot -> leanPivot (ground contact) -> pitchPivot (rear axle)
  const root = new THREE.Group();
  const bankPivot = new THREE.Group();
  const leanPivot = new THREE.Group();
  const pitchPivot = new THREE.Group();
  const chassisGroup = new THREE.Group();

  const wb = bike.wheelbaseM;
  const wheelR = bike.rearWheelRadiusM;
  const bw = bike.geometry.bodyWidth;

  // Place pitchPivot at rear axle (0, wheelR, -wb * 0.5) so positive wheelie pitches nose UP!
  // Note: bike faces +Z in local coordinates (matching yaw = atan2(fx, fz), where forward = (sin(yaw), 0, cos(yaw)))
  const rearAxleZ = -wb * 0.48;
  const frontAxleZ = wb * 0.52;

  pitchPivot.position.set(0, wheelR, rearAxleZ);
  chassisGroup.position.set(0, -wheelR, -rearAxleZ);

  root.add(bankPivot);
  bankPivot.add(leanPivot);
  leanPivot.add(pitchPivot);
  pitchPivot.add(chassisGroup);

  // Grounded contact shadow disc beneath tires
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(0.95 * bw, wb + 0.75));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.025, 0.04);
  bankPivot.add(contactShadow);

  const setShadows = (obj: THREE.Object3D) => {
    obj.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = castShadow;
        c.receiveShadow = castShadow;
      }
    });
  };

  // Helper: build composite wheel with tire profile, 5 Y-spokes, rim lip, and brake rotors
  const buildWheel = (radius: number, width: number, isFront: boolean): THREE.Group => {
    const wg = new THREE.Group();
    const tubeR = width * 0.46;
    const majorR = radius - tubeR;

    const tireGeo = trackGeo(new THREE.TorusGeometry(majorR, tubeR, 14, 30));
    tireGeo.rotateY(Math.PI / 2);
    const tireMesh = new THREE.Mesh(tireGeo, tireRubberMat);
    wg.add(tireMesh);

    const rimGeo = trackGeo(new THREE.TorusGeometry(majorR * 0.76, width * 0.16, 10, 24));
    rimGeo.rotateY(Math.PI / 2);
    wg.add(new THREE.Mesh(rimGeo, wheelRimMat));

    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, width * 0.9, 14));
    hubGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(hubGeo, frameAlloyMat));

    const spokeGeo = trackGeo(new THREE.BoxGeometry(0.024, majorR * 1.48, 0.028));
    for (let s = 0; s < 5; s++) {
      const sp = new THREE.Mesh(spokeGeo, wheelRimMat);
      sp.rotation.x = (s * Math.PI) / 5;
      wg.add(sp);
    }

    // Brake discs (dual carbon/steel on front, single on rear)
    const discGeo = trackGeo(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.008, 22));
    discGeo.rotateZ(Math.PI / 2);
    if (isFront) {
      const leftDisc = new THREE.Mesh(discGeo, discSteelMat);
      leftDisc.position.x = width * 0.48;
      const rightDisc = new THREE.Mesh(discGeo, discSteelMat);
      rightDisc.position.x = -width * 0.48;
      wg.add(leftDisc, rightDisc);
    } else {
      const rearDisc = new THREE.Mesh(discGeo, discSteelMat);
      rearDisc.position.x = -width * 0.46;
      wg.add(rearDisc);
    }

    return wg;
  };

  // --- REAR WHEEL & SWINGARM ---
  const rearWheel = buildWheel(wheelR, bike.geometry.tireWidthRear, false);
  rearWheel.position.set(0, wheelR, rearAxleZ);
  chassisGroup.add(rearWheel);

  // Twin-sided aluminum swingarm
  const swingarmGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.085, wb * 0.42));
  const saLeft = new THREE.Mesh(swingarmGeo, frameAlloyMat);
  saLeft.position.set(bike.geometry.tireWidthRear * 0.68, wheelR + 0.03, rearAxleZ + wb * 0.2);
  const saRight = new THREE.Mesh(swingarmGeo, frameAlloyMat);
  saRight.position.set(-bike.geometry.tireWidthRear * 0.68, wheelR + 0.03, rearAxleZ + wb * 0.2);
  chassisGroup.add(saLeft, saRight);

  // --- ENGINE BLOCK, TWIN-SPAR FRAME & BELLY PAN ---
  const engineGeo = trackGeo(new THREE.BoxGeometry(0.28 * bw, 0.30, 0.44));
  const engineMesh = new THREE.Mesh(engineGeo, engineDarkMat);
  engineMesh.position.set(0, wheelR + 0.14, 0.0);
  chassisGroup.add(engineMesh);

  // Twin-spar frame beams
  const sparGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.095, wb * 0.52));
  for (const side of [-1, 1]) {
    const spar = new THREE.Mesh(sparGeo, frameAlloyMat);
    spar.position.set(side * 0.155 * bw, wheelR + 0.34, 0.08);
    spar.rotation.x = -0.22;
    chassisGroup.add(spar);
  }

  // Belly pan / lower fairing
  const bellyShape = new THREE.Shape();
  bellyShape.moveTo(-0.42, 0.0);
  bellyShape.lineTo(0.46, 0.04);
  bellyShape.lineTo(0.56, 0.28);
  bellyShape.lineTo(-0.36, 0.24);
  bellyShape.closePath();
  const bellyGeo = trackGeo(
    new THREE.ExtrudeGeometry(bellyShape, {
      depth: 0.34 * bw,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    }),
  );
  bellyGeo.translate(0, 0, -0.17 * bw);
  bellyGeo.rotateY(-Math.PI / 2);
  const bellyMesh = new THREE.Mesh(bellyGeo, paintSecondary);
  bellyMesh.position.set(0, 0.17, 0.05);
  chassisGroup.add(bellyMesh);

  // --- SCULPTED AERODYNAMIC FAIRING & FUEL TANK ---
  const sideFairingGeo = trackGeo(new THREE.BoxGeometry(0.42 * bw, 0.32, 0.62));
  const fairingCore = new THREE.Mesh(sideFairingGeo, paintPrimary);
  fairingCore.position.set(0, 0.60, 0.28);
  fairingCore.rotation.x = 0.08;
  chassisGroup.add(fairingCore);

  // Sharp aerodynamic nose cowl (lowered deck so cockpit bars/dash stay 100% clear in Helmet Cam)
  const noseShape = new THREE.Shape();
  noseShape.moveTo(0, 0);
  noseShape.lineTo(0.48, 0.08);
  noseShape.lineTo(0.44, 0.20);
  noseShape.lineTo(0.08, 0.26);
  noseShape.lineTo(-0.04, 0.18);
  noseShape.closePath();
  const noseGeo = trackGeo(
    new THREE.ExtrudeGeometry(noseShape, {
      depth: 0.34 * bw,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.024,
      bevelSegments: 3,
    }),
  );
  noseGeo.translate(0, 0, -0.17 * bw);
  noseGeo.rotateY(-Math.PI / 2);
  const noseCowl = new THREE.Mesh(noseGeo, paintPrimary);
  noseCowl.position.set(0, 0.68, 0.44);
  chassisGroup.add(noseCowl);

  // Ram-air intake duct on nose
  const intakeGeo = trackGeo(new THREE.BoxGeometry(0.14 * bw, 0.068, 0.12));
  const intakeMesh = new THREE.Mesh(intakeGeo, carbonMat);
  intakeMesh.position.set(0, 0.78, 0.87);
  chassisGroup.add(intakeMesh);

  // Accent racing stripe along fairing flanks
  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.445 * bw, 0.055, 0.56));
  const stripeMesh = new THREE.Mesh(stripeGeo, paintAccent);
  stripeMesh.position.set(0, 0.62, 0.26);
  stripeMesh.rotation.x = 0.08;
  chassisGroup.add(stripeMesh);

  // MotoGP Aero Winglets (1000cc Prototype)
  if (bike.geometry.hasWinglets) {
    const wingGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.022, 0.18));
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, carbonMat);
      wing.position.set(side * (0.28 * bw), 0.78, 0.56);
      wing.rotation.z = side * -0.18;
      wing.rotation.x = 0.14;
      chassisGroup.add(wing);

      const endplateGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.09, 0.18));
      const endplate = new THREE.Mesh(endplateGeo, paintAccent);
      endplate.position.set(side * (0.39 * bw), 0.77, 0.56);
      chassisGroup.add(endplate);
    }
  }

  // Sculpted Fuel Tank (contoured lower in front to reveal triple clamp & steering damper)
  const tankGeo = trackGeo(new THREE.BoxGeometry(0.34 * bw, 0.20, 0.48));
  const tankMesh = new THREE.Mesh(tankGeo, paintPrimary);
  tankMesh.position.set(0, 0.82, -0.02);
  tankMesh.rotation.x = -0.14;
  chassisGroup.add(tankMesh);

  const tankCapGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.016, 16));
  const tankCap = new THREE.Mesh(tankCapGeo, frameAlloyMat);
  tankCap.position.set(0, 0.93, 0.04);
  chassisGroup.add(tankCap);

  // Racing Seat & Stepped Tail Cowl
  const seatGeo = trackGeo(new THREE.BoxGeometry(0.26 * bw, 0.075, 0.42));
  const seatMesh = new THREE.Mesh(seatGeo, seatLeatherMat);
  seatMesh.position.set(0, 0.80, -0.35);
  chassisGroup.add(seatMesh);

  // Machined Aluminum Rearset Footpegs & Heel Guards (support rider boots)
  const pegGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.09, 10));
  pegGeo.rotateZ(Math.PI / 2);
  const pegBracketGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.095, 0.13));
  for (const side of [-1, 1]) {
    const bracket = new THREE.Mesh(pegBracketGeo, frameAlloyMat);
    bracket.position.set(side * (0.185 * bw), 0.46, -0.34);
    const peg = new THREE.Mesh(pegGeo, frameAlloyMat);
    peg.position.set(side * (0.235 * bw), 0.44, -0.34);
    chassisGroup.add(bracket, peg);
  }

  const tailGeo = trackGeo(new THREE.BoxGeometry(0.24 * bw, 0.16, 0.50 * bike.geometry.tailLength));
  const tailMesh = new THREE.Mesh(tailGeo, paintPrimary);
  tailMesh.position.set(0, 0.89, -0.68);
  tailMesh.rotation.x = 0.22;
  chassisGroup.add(tailMesh);

  // Rear LED Rain Light (lights up brightly in wet mode)
  const rainLightGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.045, 0.03));
  const rainLight = new THREE.Mesh(rainLightGeo, rainLightMat);
  rainLight.position.set(0, 0.93, -0.92 * bike.geometry.tailLength);
  chassisGroup.add(rainLight);

  // --- EXHAUST SYSTEM ---
  if (bike.geometry.exhaustStyle === 'underbelly') {
    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.046, 0.44, 14));
    pipeGeo.rotateX(Math.PI / 2);
    const pipe = new THREE.Mesh(pipeGeo, titaniumMat);
    pipe.position.set(-0.14 * bw, 0.24, -0.14);
    chassisGroup.add(pipe);
  } else if (bike.geometry.exhaustStyle === 'dual-hyper') {
    const canGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.62, 16));
    canGeo.rotateX(Math.PI / 2 - 0.18);
    for (const side of [-1, 1]) {
      const can = new THREE.Mesh(canGeo, titaniumMat);
      can.position.set(side * 0.23 * bw, 0.44, -0.52);
      chassisGroup.add(can);
    }
  } else {
    // MotoGP / Supersport slash-cut titanium side-exit canister
    const canGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.058, 0.54, 16));
    canGeo.rotateX(Math.PI / 2 - 0.28);
    const can = new THREE.Mesh(canGeo, titaniumMat);
    can.position.set(-0.21 * bw, 0.46, -0.46);
    chassisGroup.add(can);
  }

  // Sleek Integrated Clear Bubble Windscreen anchored flush into nose cowl (zero floating hoop)
  const screenGeo = trackGeo(
    new THREE.CylinderGeometry(0.18 * bw, 0.21 * bw, 0.34, 18, 1, true, -Math.PI * 0.38, Math.PI * 0.76),
  );
  screenGeo.rotateX(Math.PI * 0.34);
  const screenMesh = new THREE.Mesh(screenGeo, windscreenMat);
  screenMesh.position.set(0, 0.99, 0.60);
  screenMesh.renderOrder = 10;
  chassisGroup.add(screenMesh);

  // Left & Right aerodynamic fairing mirrors / cockpit side ears anchoring windscreen visually
  const earGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.14, 0.22));
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, paintPrimary);
    ear.position.set(side * (0.20 * bw), 0.94, 0.56);
    ear.rotation.z = side * 0.32;
    ear.rotation.x = 0.22;
    chassisGroup.add(ear);
  }

  // --- ARTICULATED FRONT FORK ASSEMBLY & COCKPIT ---
  const forkRake = 0.40; // ~23 deg MotoGP rake angle
  const frontSteerGroup = new THREE.Group();
  // Steering head pivot raised slightly so triple clamp, TFT dash & gloved hands frame Helmet Cam cleanly
  frontSteerGroup.position.set(0, 0.99, frontAxleZ - 0.30);
  frontSteerGroup.rotation.x = -forkRake;
  chassisGroup.add(frontSteerGroup);

  // Upper & lower machined triple clamps
  const clampGeo = trackGeo(new THREE.BoxGeometry(0.25, 0.026, 0.095));
  const upperClamp = new THREE.Mesh(clampGeo, frameAlloyMat);
  upperClamp.position.set(0, 0.025, 0);
  const lowerClamp = new THREE.Mesh(clampGeo, frameAlloyMat);
  lowerClamp.position.set(0, -0.18, 0);
  frontSteerGroup.add(upperClamp, lowerClamp);

  // Gold fork preload adjuster caps on top of upper triple clamp
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 12));
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, forkOuterMat);
    cap.position.set(side * 0.095, 0.042, 0.02);
    frontSteerGroup.add(cap);
  }

  // Steering stem nut & Ohlins-style transverse steering damper
  const stemNut = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.032, 6)),
    paintAccent,
  );
  stemNut.position.set(0, 0.044, 0);
  frontSteerGroup.add(stemNut);

  const damperBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.17, 10)),
    forkOuterMat,
  );
  damperBody.rotation.z = Math.PI / 2;
  damperBody.position.set(0, 0.052, -0.05);
  frontSteerGroup.add(damperBody);

  // 3D TFT Cockpit Dash Panel bolted above upper triple clamp facing the rider (-Z)
  const dashBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.156, 0.076, 0.022)),
    carbonMat,
  );
  dashBezel.position.set(0, 0.088, 0.088);
  dashBezel.rotation.x = 0.48;
  frontSteerGroup.add(dashBezel);

  // Twin aluminum dash stay brackets supporting the rear of dashBezel cleanly out of view of the TFT screen
  const stayGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.056, 0.012));
  for (const side of [-1, 1]) {
    const stay = new THREE.Mesh(stayGeo, frameAlloyMat);
    stay.position.set(side * 0.048, 0.048, 0.104);
    stay.rotation.x = -0.25;
    frontSteerGroup.add(stay);
  }

  // Glowing TFT LCD screen mounted flush on the rider-facing (-Z) face of dashBezel
  const dashScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.142, 0.064)),
    dashScreenMat,
  );
  dashScreen.position.set(0, 0, -0.012);
  dashScreen.rotation.y = Math.PI;
  dashBezel.add(dashScreen);

  // Upper Inverted Fork Tubes (fixed to triple clamps)
  const outerTubeGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.024, 0.44, 14));
  const forkSpacing = 0.095;
  for (const side of [-1, 1]) {
    const outerLeg = new THREE.Mesh(outerTubeGeo, forkOuterMat);
    outerLeg.position.set(side * forkSpacing, -0.20, 0.02);
    frontSteerGroup.add(outerLeg);
  }

  // Clip-on Handlebars (left = +X, right = -X when facing +Z)
  // Remember: looking along +Z (forward), +X is LEFT and -X is RIGHT in right-handed Three.js!
  // Let's double-check: camera at (0, 1.3, 0) looking at (0, 1.0, 10) with up=(0,1,0):
  // forward = (0,0,1), right = forward x up = (0,0,1) x (0,1,0) = (-1, 0, 0)!
  // So -X is rider's RIGHT hand (throttle & front brake!), and +X is rider's LEFT hand (clutch!).
  const barGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 10));
  barGeo.rotateZ(Math.PI / 2);

  // Left handlebar (+X)
  const leftBarGroup = new THREE.Group();
  leftBarGroup.position.set(0.11, -0.01, -0.02);
  leftBarGroup.rotation.set(0, 0.22, -0.14);
  frontSteerGroup.add(leftBarGroup);
  const leftBarMesh = new THREE.Mesh(barGeo, frameAlloyMat);
  leftBarMesh.position.set(0.11, 0, 0);
  leftBarGroup.add(leftBarMesh);

  const leftGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.13, 12)).rotateZ(Math.PI / 2),
    seatLeatherMat,
  );
  leftGrip.position.set(0.17, 0, 0);
  leftBarGroup.add(leftGrip);

  // Clutch lever
  const leverGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.01, 0.016));
  const clutchLever = new THREE.Mesh(leverGeo, frameAlloyMat);
  clutchLever.position.set(0.16, 0, 0.032);
  clutchLever.rotation.y = 0.12;
  leftBarGroup.add(clutchLever);

  // Left Gloved Hand + Forearm (animated clutch pull)
  const leftHandGroup = new THREE.Group();
  leftHandGroup.position.set(0.17, 0.012, -0.01);
  leftBarGroup.add(leftHandGroup);

  const leftPalm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.044, 0.072)), gloveLeatherMat);
  const leftKnuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.084, 0.02, 0.03)), gloveAccentMat);
  leftKnuckle.position.set(0, 0.024, 0.015);
  const leftClutchFingers = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.026, 0.042)), gloveLeatherMat);
  leftClutchFingers.position.set(0, 0.0, 0.04);
  const leftForearm = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 0.28, 10)).rotateX(Math.PI / 2),
    suitSleeveMat,
  );
  leftForearm.position.set(0.03, -0.02, -0.17);
  leftForearm.rotation.y = -0.18;
  leftHandGroup.add(leftPalm, leftKnuckle, leftClutchFingers, leftForearm);

  // Right handlebar (-X: Throttle + Front Brake Reservoir + Brake Lever)
  const rightBarGroup = new THREE.Group();
  rightBarGroup.position.set(-0.11, -0.01, -0.02);
  rightBarGroup.rotation.set(0, -0.22, 0.14);
  frontSteerGroup.add(rightBarGroup);
  const rightBarMesh = new THREE.Mesh(barGeo, frameAlloyMat);
  rightBarMesh.position.set(-0.11, 0, 0);
  rightBarGroup.add(rightBarMesh);

  // Brake fluid reservoir cup (iconic MotoGP cockpit detail!)
  const fluidCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.016, 0.038, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf5e6c4, roughness: 0.35, metalness: 0.05 })),
  );
  fluidCup.position.set(-0.07, 0.042, 0.024);
  const fluidCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.019, 0.019, 0.01, 12)),
    seatLeatherMat,
  );
  fluidCap.position.set(-0.07, 0.064, 0.024);
  rightBarGroup.add(fluidCup, fluidCap);

  // Front brake lever
  const brakeLever = new THREE.Mesh(leverGeo, frameAlloyMat);
  brakeLever.position.set(-0.16, 0, 0.034);
  brakeLever.rotation.y = -0.12;
  rightBarGroup.add(brakeLever);

  // Right Wrist/Throttle Twist Group + Gloved Hand
  const rightWristGroup = new THREE.Group();
  rightWristGroup.position.set(-0.17, 0, 0);
  rightBarGroup.add(rightWristGroup);

  const rightGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.13, 12)).rotateZ(Math.PI / 2),
    seatLeatherMat,
  );
  rightWristGroup.add(rightGrip);

  const rightPalm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.044, 0.072)), gloveLeatherMat);
  rightPalm.position.set(0, 0.012, -0.01);
  const rightKnuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.084, 0.02, 0.03)), gloveAccentMat);
  rightKnuckle.position.set(0, 0.036, 0.005);
  const rightBrakeFingers = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.024, 0.046)), gloveLeatherMat);
  rightBrakeFingers.position.set(0.005, 0.01, 0.036);
  const rightForearm = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 0.28, 10)).rotateX(Math.PI / 2),
    suitSleeveMat,
  );
  rightForearm.position.set(-0.03, -0.01, -0.18);
  rightForearm.rotation.y = 0.18;
  rightWristGroup.add(rightPalm, rightKnuckle, rightBrakeFingers, rightForearm);

  // --- LOWER TELESCOPING FORK SLIDERS, CALIPERS, FENDER & FRONT WHEEL ---
  const frontLowerFork = new THREE.Group();
  frontSteerGroup.add(frontLowerFork);

  const innerTubeGeo = trackGeo(new THREE.CylinderGeometry(0.019, 0.019, 0.42, 12));
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.09, 0.07));
  for (const side of [-1, 1]) {
    const innerLeg = new THREE.Mesh(innerTubeGeo, forkInnerMat);
    innerLeg.position.set(side * forkSpacing, -0.49, 0.02);
    frontLowerFork.add(innerLeg);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(side * (forkSpacing * 0.85), -0.64, -0.06);
    frontLowerFork.add(caliper);
  }

  // Carbon front fender hugging front wheel
  const fenderGeo = trackGeo(
    new THREE.CylinderGeometry(wheelR + 0.022, wheelR + 0.022, bike.geometry.tireWidthFront + 0.04, 14, 1, true, -0.75, 1.5),
  );
  fenderGeo.rotateZ(Math.PI / 2);
  const fenderMesh = new THREE.Mesh(fenderGeo, carbonMat);
  fenderMesh.position.set(0, -0.68, 0.02);
  frontLowerFork.add(fenderMesh);

  // Spinning Front Wheel
  const frontWheel = buildWheel(wheelR * 0.97, bike.geometry.tireWidthFront, true);
  frontWheel.position.set(0, -0.68, 0.02);
  frontLowerFork.add(frontWheel);

  // Articulated MotoGP Rider mounted in chassisGroup (visible in Title Turntable & Chase Cam)
  const riderRig = createRiderRig(bike, castShadow);
  chassisGroup.add(riderRig.group);
  // Seed neutral seated pose immediately so first frame / turntable renders connected limbs
  updateRiderRigVisuals(
    riderRig,
    { leanAngleRad: 0, aeroTuck: 0, forkCompression: 0, speedKmh: 0 },
    0,
    true,
  );
  leftForearm.visible = false;
  rightForearm.visible = false;

  // Helmet camera reference anchor positioned cleanly behind windscreen bubble
  const helmetAnchor = new THREE.Object3D();
  helmetAnchor.position.set(0, 1.24, -0.06);
  chassisGroup.add(helmetAnchor);

  setShadows(chassisGroup);
  // Keep windscreen and shadow disc unshadowed
  screenMesh.castShadow = false;
  screenMesh.receiveShadow = false;
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;

  return {
    root,
    bankPivot,
    leanPivot,
    pitchPivot,
    chassisGroup,
    riderRig,
    frontSteerGroup,
    frontLowerFork,
    frontWheel,
    rearWheel,
    rightWristGroup,
    rightBrakeFingers,
    leftClutchFingers,
    leftForearmMesh: leftForearm,
    rightForearmMesh: rightForearm,
    rainLightMat,
    helmetAnchor,
    dashCanvas,
    dashCtx,
    dashTex,
    contactShadow,
    dispose: () => {
      riderRig.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

let lastDashRedraw = 0;

/**
 * Sync the procedural 3D motorcycle meshes, articulated forks, spinning wheels,
 * gloved hands, and 3D cockpit TFT dash to the live 120 Hz physics state.
 */
export function updateBikeRigVisuals(
  rig: BikeRig,
  state: BikePhysicsState,
  bike: BikeSpec,
  input: RiderInput,
  wetMode: boolean,
  elapsedSec: number,
  showFullRider = true,
): void {
  const rot = computeBikeVisualRotation(state, elapsedSec);

  // Position and yaw
  rig.root.position.set(state.x, state.y, state.z);
  rig.root.rotation.set(0, rot.yawY, 0);

  // Road banking & lean roll around bike local +Z (positive CCW roll around +Z tilts top toward rider's right -X)
  rig.bankPivot.rotation.z = rot.bankRollZ;
  rig.leanPivot.rotation.z = rot.leanRollZ;

  // Wheelie lift & braking pitch around rear axle
  rig.pitchPivot.rotation.x = rot.pitchX;

  // Articulated Front Fork telescoping compression along local Y axis
  rig.frontLowerFork.position.y = state.forkCompression * bike.forkTravelM * 1.15;

  // Handlebar counter-steer / low-speed steer
  rig.frontSteerGroup.rotation.y = rot.steerYawY;

  // Spinning Front & Rear Wheels (rolling forward toward +Z rotates +X)
  rig.rearWheel.rotation.x = state.wheelSpinRad;
  // Front wheel slows gently in air during sustained wheelies
  const frontSpinFactor = state.wheelieRad > 0.05 ? 0.65 : 1.0;
  rig.frontWheel.rotation.x = state.wheelSpinRad * frontSpinFactor;

  // Gloved hand & lever animations
  // Throttle twist rolls right wrist back (+X rotation)
  rig.rightWristGroup.rotation.x = -input.throttle * 0.42;
  // Right fingers reach forward & squeeze lever under front brake
  rig.rightBrakeFingers.position.z = 0.036 + input.frontBrake * 0.014;
  rig.rightBrakeFingers.rotation.x = input.frontBrake * 0.25;
  // Left clutch fingers pull during shift cut
  const shiftPull = state.shiftTimer > 0 ? 1 : 0;
  rig.leftClutchFingers.position.z = 0.04 - shiftPull * 0.012;

  // Articulated Rider visibility & dynamic MotoGP posture:
  // Show full rider body (with connected IK arms) in Title Showcase & Chase Cam;
  // Hide external rider body in Helmet Cam so first-person camera never clips inside helmet/torso
  rig.leftForearmMesh.visible = !showFullRider;
  rig.rightForearmMesh.visible = !showFullRider;
  updateRiderRigVisuals(rig.riderRig, state, elapsedSec, showFullRider);

  // Rear LED rain light flashes subtly in wet mode or glows bright under braking
  if (wetMode) {
    const blink = Math.sin(elapsedSec * 16) > 0 ? 3.2 : 0.6;
    rig.rainLightMat.emissiveIntensity = input.frontBrake > 0.1 ? 4.0 : blink;
  } else {
    rig.rainLightMat.emissiveIntensity = input.frontBrake > 0.1 || input.rearBrake > 0.1 ? 3.4 : 0.25;
  }

  // Update 3D Cockpit TFT Dash at ~15Hz (cheap 256x128 2D canvas draw)
  if (elapsedSec - lastDashRedraw > 0.065) {
    lastDashRedraw = elapsedSec;
    drawCockpitDash(rig.dashCtx, state, bike);
    rig.dashTex.needsUpdate = true;
  }
}

function drawCockpitDash(
  ctx: CanvasRenderingContext2D,
  state: BikePhysicsState,
  bike: BikeSpec,
): void {
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 256, 128);

  const rpmRatio = Math.max(0, Math.min(1, state.rpm / bike.redlineRpm));
  const segs = 16;
  const lit = Math.round(rpmRatio * segs);
  for (let i = 0; i < segs; i++) {
    const x = 10 + i * 14.8;
    if (i < lit) {
      ctx.fillStyle = i > 12 ? '#ef4444' : i > 9 ? '#f59e0b' : '#22c55e';
    } else {
      ctx.fillStyle = '#1f2430';
    }
    ctx.fillRect(x, 10, 12, 18);
  }

  // Gear numeral on left
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 72px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(state.gear), 54, 78);

  // Speed km/h on right
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 46px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(String(Math.round(state.speedKmh)), 244, 70);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 16px "Chakra Petch", sans-serif';
  ctx.fillText('KM/H', 244, 104);

  // TC / ABS micro indicators on dash
  if (state.tcActive || state.antiWheelieActive) {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(102, 92, 34, 22);
    ctx.fillStyle = '#090b10';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.antiWheelieActive ? 'AW' : 'TC', 119, 104);
  }
}

export interface GhostBikeRig {
  root: THREE.Group;
  leanPivot: THREE.Group;
  pitchPivot: THREE.Group;
  setVisible: (visible: boolean) => void;
  updatePose: (sample: GhostSample, elapsedSec: number) => void;
  dispose: () => void;
}

/**
 * Builds a translucent hologram ghost motorcycle matching the selected bike's
 * geometry silhouette so players can race their personal best or Leaderboard #1 lap.
 */
export function createGhostBikeRig(
  bike: BikeSpec,
  textures: ProceduralTextureSet,
  tintHex = 0x38bdf8,
): GhostBikeRig {
  const baseRig = createBikeRig(bike, textures, false);
  baseRig.contactShadow.visible = false;

  const ghostMat = new THREE.MeshStandardMaterial({
    color: tintHex,
    emissive: tintHex,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.15,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  baseRig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.material = ghostMat;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 4;
    }
  });

  baseRig.root.visible = false;

  return {
    root: baseRig.root,
    leanPivot: baseRig.leanPivot,
    pitchPivot: baseRig.pitchPivot,
    setVisible: (visible: boolean) => {
      baseRig.root.visible = visible;
    },
    updatePose: (sample: GhostSample, elapsedSec: number) => {
      baseRig.root.position.set(sample.x, sample.y, sample.z);
      baseRig.root.rotation.set(0, sample.yaw, 0);
      baseRig.bankPivot.rotation.z = 0;
      baseRig.leanPivot.rotation.z = sample.lean;
      baseRig.pitchPivot.rotation.x = sample.pitch;
      updateRiderRigVisuals(
        baseRig.riderRig,
        {
          leanAngleRad: sample.lean,
          aeroTuck: 0.45,
          forkCompression: 0,
          speedKmh: 160,
        },
        elapsedSec,
        true,
      );
      // Gentle subtle hologram pulse
      ghostMat.opacity = 0.30 + Math.sin(elapsedSec * 5.0) * 0.04;
    },
    dispose: () => {
      ghostMat.dispose();
      baseRig.dispose();
    },
  };
}

export interface RemoteOpponentPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  leanAngle: number;
  pitch: number;
  speedKmh: number;
  wheelieState: number;
}

export interface RemoteOpponentRig {
  root: THREE.Group;
  updatePose: (pose: RemoteOpponentPose, dt: number, elapsedSec: number) => void;
  dispose: () => void;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Builds a solid PBR multiplayer opponent bike + articulated rider with smooth
 * 20 Hz -> frame-rate interpolation for Three.js.
 */
export function createRemoteOpponentRig(
  bike: BikeSpec,
  textures: ProceduralTextureSet,
  castShadow: boolean,
): RemoteOpponentRig {
  const baseRig = createBikeRig(bike, textures, castShadow);
  let initialized = false;
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curYaw = 0;
  let curLean = 0;
  let curPitch = 0;
  let wheelSpin = 0;

  return {
    root: baseRig.root,
    updatePose: (pose: RemoteOpponentPose, dt: number, elapsedSec: number) => {
      const leanRad = (pose.leanAngle * Math.PI) / 180;
      const wheeliePitch = pose.wheelieState === 1 ? -0.14 : pose.wheelieState === 2 ? 0.08 : 0;
      const targetPitch = (pose.pitch * Math.PI) / 180 + wheeliePitch;

      if (!initialized) {
        curX = pose.x;
        curY = pose.y;
        curZ = pose.z;
        curYaw = pose.yaw;
        curLean = leanRad;
        curPitch = targetPitch;
        initialized = true;
      } else {
        const alpha = Math.min(1, dt * 16);
        curX += (pose.x - curX) * alpha;
        curY += (pose.y - curY) * alpha;
        curZ += (pose.z - curZ) * alpha;
        curYaw = lerpAngle(curYaw, pose.yaw, alpha);
        curLean += (leanRad - curLean) * alpha;
        curPitch += (targetPitch - curPitch) * alpha;
      }

      baseRig.root.position.set(curX, curY, curZ);
      baseRig.root.rotation.set(0, curYaw, 0);
      baseRig.bankPivot.rotation.z = 0;
      baseRig.leanPivot.rotation.z = curLean;
      baseRig.pitchPivot.rotation.x = curPitch;

      const speedMs = Math.max(0, pose.speedKmh / 3.6);
      wheelSpin += (speedMs / Math.max(0.25, bike.rearWheelRadiusM)) * dt;
      baseRig.frontWheel.rotation.x = wheelSpin;
      baseRig.rearWheel.rotation.x = wheelSpin;

      updateRiderRigVisuals(
        baseRig.riderRig,
        {
          leanAngleRad: curLean,
          aeroTuck: Math.min(1, pose.speedKmh / 220),
          forkCompression: 0,
          speedKmh: pose.speedKmh,
        },
        elapsedSec,
        true,
      );
    },
    dispose: () => {
      baseRig.dispose();
    },
  };
}
