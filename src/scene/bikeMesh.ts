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

  const bodyStyle = bike.geometry.bodyStyle;
  const isCafe = bodyStyle === 'cafe-racer';
  const isAdv = bodyStyle === 'adventure';
  const frontWheelR = isAdv ? wheelR * 1.07 : isCafe ? wheelR * 0.99 : wheelR * 0.97;

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.96,
    }),
  );
  const headlightGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8e7,
      emissive: isCafe ? 0xfde68a : 0xe0f2fe,
      emissiveIntensity: 1.85,
      roughness: 0.12,
      metalness: 0.1,
    }),
  );
  const blackExhaustMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d22,
      roughness: 0.46,
      metalness: 0.68,
    }),
  );

  // Helper: build composite wheel with tire profile, cast Y-spokes OR classic wire spokes, rim lip & brake rotors
  const buildWheel = (radius: number, width: number, isFront: boolean): THREE.Group => {
    const wg = new THREE.Group();
    const tubeR = width * (isAdv ? 0.50 : 0.46);
    const majorR = radius - tubeR;

    const tireGeo = trackGeo(new THREE.TorusGeometry(majorR, tubeR, 14, 30));
    tireGeo.rotateY(Math.PI / 2);
    const tireMesh = new THREE.Mesh(tireGeo, tireRubberMat);
    wg.add(tireMesh);

    const rimGeo = trackGeo(new THREE.TorusGeometry(majorR * 0.78, width * 0.15, 10, 26));
    rimGeo.rotateY(Math.PI / 2);
    wg.add(new THREE.Mesh(rimGeo, wheelRimMat));

    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, width * 0.9, 14));
    hubGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(hubGeo, isCafe || isAdv ? chromeMat : frameAlloyMat));

    if (bike.geometry.wheelSpokeStyle === 'wire') {
      // Classic 12-spoke laced wire wheel (Cafe Racer & Rally ADV)
      const wireSpokeGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, majorR * 1.54, 6));
      for (let s = 0; s < 12; s++) {
        const sp = new THREE.Mesh(wireSpokeGeo, chromeMat);
        sp.rotation.x = (s * Math.PI) / 12;
        sp.rotation.z = s % 2 === 0 ? 0.07 : -0.07;
        wg.add(sp);
      }
    } else {
      const spokeGeo = trackGeo(new THREE.BoxGeometry(0.024, majorR * 1.48, 0.028));
      for (let s = 0; s < 5; s++) {
        const sp = new THREE.Mesh(spokeGeo, wheelRimMat);
        sp.rotation.x = (s * Math.PI) / 5;
        wg.add(sp);
      }
    }

    // Hollow vented brake rotor rings (lets chrome wire spokes & cast Y-spokes shine cleanly through!)
    const rotorOuter = radius * 0.57;
    const rotorInner = radius * 0.42;
    const rotorShape = new THREE.Shape();
    rotorShape.absarc(0, 0, rotorOuter, 0, Math.PI * 2, false);
    const rotorHole = new THREE.Path();
    rotorHole.absarc(0, 0, rotorInner, 0, Math.PI * 2, true);
    rotorShape.holes.push(rotorHole);
    const discGeo = trackGeo(
      new THREE.ExtrudeGeometry(rotorShape, {
        depth: 0.008,
        bevelEnabled: false,
        curveSegments: 24,
      }),
    );
    discGeo.translate(0, 0, -0.004);
    discGeo.rotateY(Math.PI / 2);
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

  // Twin-sided swingarm (slender black tubular on Cafe Racer, alloy beam on Sport/ADV)
  const swingarmGeo = trackGeo(
    new THREE.BoxGeometry(isCafe ? 0.036 : 0.045, isCafe ? 0.056 : 0.085, wb * 0.42),
  );
  const swingMat = isCafe ? paintPrimary : frameAlloyMat;
  const saLeft = new THREE.Mesh(swingarmGeo, swingMat);
  saLeft.position.set(bike.geometry.tireWidthRear * 0.68, wheelR + 0.025, rearAxleZ + wb * 0.2);
  const saRight = new THREE.Mesh(swingarmGeo, swingMat);
  saRight.position.set(-bike.geometry.tireWidthRear * 0.68, wheelR + 0.025, rearAxleZ + wb * 0.2);
  chassisGroup.add(saLeft, saRight);

  // Keep reference to any windscreen mesh so shadows can be disabled on clear glass
  let screenMesh: THREE.Mesh | null = null;

  // --- BODYWORK, FRAME, ENGINE, TANK, SEAT & EXHAUST PER BODY STYLE ---
  if (isCafe) {
    // =========================================================================
    // 650cc CAFE RACER (Stripped-down matte-black parallel-twin, teardrop tank,
    // exposed finned cylinders, open rear triangle, twin shocks & megaphones)
    // =========================================================================
    const crankcaseGeo = trackGeo(new THREE.BoxGeometry(0.27, 0.21, 0.38));
    const crankcase = new THREE.Mesh(crankcaseGeo, engineDarkMat);
    crankcase.position.set(0, wheelR + 0.11, -0.02);
    chassisGroup.add(crankcase);

    // Finned side engine clutch/stator covers (signature Bonneville/Thruxton ribbed profile)
    const coverGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.31, 16));
    coverGeo.rotateZ(Math.PI / 2);
    const engineCover = new THREE.Mesh(coverGeo, engineDarkMat);
    engineCover.position.set(0, wheelR + 0.09, -0.04);
    chassisGroup.add(engineCover);

    // Twin air-cooled vertical cylinder jugs with metallic horizontal cooling fins
    const cylGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.072, 0.22, 12));
    const finGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.012, 0.19));
    for (const side of [-1, 1]) {
      const jug = new THREE.Mesh(cylGeo, engineDarkMat);
      jug.position.set(side * 0.078, wheelR + 0.30, 0.05);
      jug.rotation.x = 0.12;
      chassisGroup.add(jug);
    }
    for (let f = 0; f < 6; f++) {
      const fin = new THREE.Mesh(finGeo, chromeMat);
      fin.position.set(0, wheelR + 0.22 + f * 0.032, 0.05 + f * 0.004);
      chassisGroup.add(fin);
    }

    // Twin velocity-stack carburetors behind cylinders
    const carbGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 0.14, 10));
    carbGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const carb = new THREE.Mesh(carbGeo, chromeMat);
      carb.position.set(side * 0.082, wheelR + 0.32, -0.10);
      chassisGroup.add(carb);
    }

    // Classic Black Double-Cradle Tubular Frame & Open Rear Subframe Rails
    const cradleCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.075, 0.90, frontAxleZ - 0.30),
      new THREE.Vector3(0.11, 0.56, 0.26),
      new THREE.Vector3(0.11, 0.27, 0.18),
      new THREE.Vector3(0.11, 0.27, -0.22),
      new THREE.Vector3(0.10, 0.72, -0.25),
    ]);
    const cradleCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, 0.90, frontAxleZ - 0.30),
      new THREE.Vector3(-0.11, 0.56, 0.26),
      new THREE.Vector3(-0.11, 0.27, 0.18),
      new THREE.Vector3(-0.11, 0.27, -0.22),
      new THREE.Vector3(-0.10, 0.72, -0.25),
    ]);
    chassisGroup.add(
      new THREE.Mesh(trackGeo(new THREE.TubeGeometry(cradleCurveL, 20, 0.018, 8, false)), frameAlloyMat),
      new THREE.Mesh(trackGeo(new THREE.TubeGeometry(cradleCurveR, 20, 0.018, 8, false)), frameAlloyMat),
    );

    // Exposed Twin Angled Rear Coilover Shocks (matte-black spring + chrome piston rod)
    const shockSpringGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 10));
    const shockRodGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 8));
    for (const side of [-1, 1]) {
      const shockGrp = new THREE.Group();
      shockGrp.position.set(side * 0.135, 0.56, -0.44);
      shockGrp.rotation.x = -0.52;
      shockGrp.add(
        new THREE.Mesh(shockRodGeo, chromeMat),
        new THREE.Mesh(shockSpringGeo, paintSecondary),
      );
      chassisGroup.add(shockGrp);
    }

    // Sculpted Rounded Teardrop Cafe Fuel Tank + Vintage Gold Pinstripe + Chrome Monza Cap
    const tankGeo = trackGeo(new THREE.SphereGeometry(0.24, 20, 16));
    tankGeo.scale(0.84, 0.56, 1.42);
    const tankMesh = new THREE.Mesh(tankGeo, paintPrimary);
    tankMesh.position.set(0, 0.83, 0.03);
    tankMesh.rotation.x = -0.06;
    chassisGroup.add(tankMesh);

    // Gold tank knee-line pinstripes (matching vintage gold script accent on matte-black tank)
    const goldStripeGeo = trackGeo(new THREE.BoxGeometry(0.39, 0.022, 0.42));
    const goldStripe = new THREE.Mesh(goldStripeGeo, paintAccent);
    goldStripe.position.set(0, 0.825, 0.03);
    chassisGroup.add(goldStripe);

    const tankCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.024, 16)),
      chromeMat,
    );
    tankCap.position.set(0, 0.96, 0.08);
    chassisGroup.add(tankCap);

    // Minimalist Flat Solo Cafe Seat + Compact Ducktail Hump (leaves rear tire cleanly exposed!)
    const seatBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.23, 0.055, 0.44)),
      seatLeatherMat,
    );
    seatBase.position.set(0, 0.77, -0.37);
    chassisGroup.add(seatBase);

    const tailHumpGeo = trackGeo(new THREE.SphereGeometry(0.145, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55));
    tailHumpGeo.scale(0.82, 0.65, 1.45);
    const tailHump = new THREE.Mesh(tailHumpGeo, paintPrimary);
    tailHump.position.set(0, 0.77, -0.58);
    chassisGroup.add(tailHump);

    // Compact round cafe LED tail light tucked neatly under ducktail
    const rainLight = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 12)).rotateX(Math.PI / 2),
      rainLightMat,
    );
    rainLight.position.set(0, 0.77, -0.76);
    chassisGroup.add(rainLight);

    // Swept Dual Black Exhaust Headers + Low-Slung Reverse-Cone Megaphones
    for (const side of [-1, 1]) {
      const headerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.09, wheelR + 0.30, 0.16),
        new THREE.Vector3(side * 0.15, wheelR + 0.16, 0.28),
        new THREE.Vector3(side * 0.17, 0.22, 0.18),
        new THREE.Vector3(side * 0.18, 0.22, -0.20),
      ]);
      chassisGroup.add(
        new THREE.Mesh(trackGeo(new THREE.TubeGeometry(headerCurve, 20, 0.022, 8, false)), blackExhaustMat),
      );

      // Reverse-cone black megaphone muffler
      const megaGeo = trackGeo(new THREE.CylinderGeometry(0.054, 0.026, 0.48, 14));
      megaGeo.rotateX(Math.PI / 2 - 0.08);
      const mega = new THREE.Mesh(megaGeo, blackExhaustMat);
      mega.position.set(side * 0.19, 0.26, -0.44);
      chassisGroup.add(mega);
    }

    // Cafe Rearset Footpegs
    const pegGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.085, 10)).rotateZ(Math.PI / 2);
    const pegBracketGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.085, 0.11));
    for (const side of [-1, 1]) {
      const bracket = new THREE.Mesh(pegBracketGeo, engineDarkMat);
      bracket.position.set(side * (0.18 * bw), 0.44, -0.31);
      const peg = new THREE.Mesh(pegGeo, chromeMat);
      peg.position.set(side * (0.225 * bw), 0.43, -0.31);
      chassisGroup.add(bracket, peg);
    }
  } else if (isAdv) {
    // =========================================================================
    // 1200cc ADVENTURE (Triumph Tiger 1200 Rally silhouette: tall stance, silver
    // trellis subframe, front ADV beak, aluminum bash plate, crash bars, tall
    // touring windscreen, stepped rally seat & upswept aluminum exhaust)
    // =========================================================================
    const engineBlock = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.34, 0.44)),
      engineDarkMat,
    );
    engineBlock.position.set(0, wheelR + 0.17, 0.06);
    chassisGroup.add(engineBlock);

    // Heavy-Duty Brushed Aluminum Skid / Bash Plate under sump
    const skidShape = new THREE.Shape();
    skidShape.moveTo(-0.22, 0.0);
    skidShape.lineTo(0.24, 0.02);
    skidShape.lineTo(0.36, 0.18);
    skidShape.lineTo(0.30, 0.22);
    skidShape.lineTo(0.20, 0.07);
    skidShape.lineTo(-0.20, 0.05);
    skidShape.closePath();
    const skidGeo = trackGeo(
      new THREE.ExtrudeGeometry(skidShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.01,
        bevelSegments: 2,
      }),
    );
    skidGeo.translate(0, 0, -0.14);
    skidGeo.rotateY(-Math.PI / 2);
    const skidMesh = new THREE.Mesh(skidGeo, chromeMat);
    skidMesh.position.set(0, 0.24, 0.10);
    chassisGroup.add(skidMesh);

    // Silver Tubular Engine Crash Bars wrapping both flanks
    for (const side of [-1, 1]) {
      const crashCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 0.36, -0.04),
        new THREE.Vector3(side * 0.26, 0.42, 0.16),
        new THREE.Vector3(side * 0.27, 0.62, 0.28),
        new THREE.Vector3(side * 0.16, 0.72, 0.20),
      ]);
      chassisGroup.add(
        new THREE.Mesh(trackGeo(new THREE.TubeGeometry(crashCurve, 18, 0.017, 8, false)), chromeMat),
      );
    }

    // Exposed Silver Tubular Steel Trellis Main Frame & Rear Subframe
    for (const side of [-1, 1]) {
      const trellisTop = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 0.96, 0.36),
        new THREE.Vector3(side * 0.15, 0.78, -0.05),
        new THREE.Vector3(side * 0.13, 0.88, -0.45),
        new THREE.Vector3(side * 0.11, 0.96, -0.82),
      ]);
      const trellisLow = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 0.62, -0.10),
        new THREE.Vector3(side * 0.13, 0.76, -0.44),
        new THREE.Vector3(side * 0.11, 0.92, -0.80),
      ]);
      const trellisStrut = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 0.78, -0.18),
        new THREE.Vector3(side * 0.13, 0.74, -0.42),
      ]);
      chassisGroup.add(
        new THREE.Mesh(trackGeo(new THREE.TubeGeometry(trellisTop, 16, 0.017, 8, false)), frameAlloyMat),
        new THREE.Mesh(trackGeo(new THREE.TubeGeometry(trellisLow, 14, 0.015, 8, false)), frameAlloyMat),
        new THREE.Mesh(trackGeo(new THREE.TubeGeometry(trellisStrut, 8, 0.013, 6, false)), frameAlloyMat),
      );
    }

    // High Sculpted Silver ADV Fuel Tank + Sleek Angular Matte-Black Radiator Side Shrouds
    const advTankShape = new THREE.Shape();
    advTankShape.moveTo(-0.30, 0.02);
    advTankShape.lineTo(-0.14, 0.04);
    advTankShape.lineTo(0.06, 0.24);
    advTankShape.lineTo(0.28, 0.22);
    advTankShape.lineTo(0.32, 0.06);
    advTankShape.lineTo(0.10, -0.02);
    advTankShape.closePath();
    const advTankGeo = trackGeo(
      new THREE.ExtrudeGeometry(advTankShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelThickness: 0.032,
        bevelSize: 0.026,
        bevelSegments: 3,
      }),
    );
    advTankGeo.translate(0, 0, -0.17);
    advTankGeo.rotateY(-Math.PI / 2);
    const advTank = new THREE.Mesh(advTankGeo, paintPrimary);
    advTank.position.set(0, 0.87, 0.14);
    chassisGroup.add(advTank);

    const tankTopCap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.045, 0.28)),
      paintSecondary,
    );
    tankTopCap.position.set(0, 1.13, 0.14);
    tankTopCap.rotation.x = -0.10;
    chassisGroup.add(tankTopCap);

    // Sleek sculpted angular matte-black radiator shrouds flanking the tank flanks
    const shroudShape = new THREE.Shape();
    shroudShape.moveTo(-0.04, 0.02);
    shroudShape.lineTo(0.24, 0.04);
    shroudShape.lineTo(0.34, 0.22);
    shroudShape.lineTo(0.14, 0.28);
    shroudShape.lineTo(-0.08, 0.16);
    shroudShape.closePath();
    const shroudGeo = trackGeo(
      new THREE.ExtrudeGeometry(shroudShape, {
        depth: 0.042,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.012,
        bevelSegments: 2,
      }),
    );
    shroudGeo.translate(0, 0, -0.021);
    shroudGeo.rotateY(-Math.PI / 2);
    for (const side of [-1, 1]) {
      const shroudSide = new THREE.Mesh(shroudGeo, paintSecondary);
      shroudSide.position.set(side * 0.215, 0.74, 0.30);
      chassisGroup.add(shroudSide);
    }

    // Signature ADV Front "Beak" High Fender projecting boldly above the tall 21" front wheel
    const beakShape = new THREE.Shape();
    beakShape.moveTo(0, 0.10);
    beakShape.lineTo(0.42, -0.02);
    beakShape.lineTo(0.40, 0.04);
    beakShape.lineTo(0.06, 0.18);
    beakShape.lineTo(-0.04, 0.14);
    beakShape.closePath();
    const beakGeo = trackGeo(
      new THREE.ExtrudeGeometry(beakShape, {
        depth: 0.19,
        bevelEnabled: true,
        bevelThickness: 0.016,
        bevelSize: 0.014,
        bevelSegments: 2,
      }),
    );
    beakGeo.translate(0, 0, -0.095);
    beakGeo.rotateY(-Math.PI / 2);
    const beakMesh = new THREE.Mesh(beakGeo, paintSecondary);
    beakMesh.position.set(0, 0.90, 0.56);
    chassisGroup.add(beakMesh);

    // Twin Slim LED Adventure Headlights & Upper Cowl Nose
    const advNose = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.20)),
      paintSecondary,
    );
    advNose.position.set(0, 1.08, 0.62);
    chassisGroup.add(advNose);

    const ledEyeGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.042, 0.03));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(ledEyeGeo, headlightGlowMat);
      eye.position.set(side * 0.075, 1.07, 0.725);
      eye.rotation.z = side * -0.14;
      chassisGroup.add(eye);
    }

    // Tall Clear Upright Touring Windscreen rising above ADV nose
    const advScreenGeo = trackGeo(
      new THREE.CylinderGeometry(0.20, 0.23, 0.44, 16, 1, true, -Math.PI * 0.34, Math.PI * 0.68),
    );
    advScreenGeo.rotateX(Math.PI * 0.16);
    screenMesh = new THREE.Mesh(advScreenGeo, windscreenMat);
    screenMesh.position.set(0, 1.32, 0.62);
    screenMesh.renderOrder = 10;
    chassisGroup.add(screenMesh);

    // Stepped Two-Piece Upright Rally Saddle (Rider seat + raised Pillion seat + Alloy Grab Rails)
    const riderSeat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.29, 0.085, 0.44)),
      seatLeatherMat,
    );
    riderSeat.position.set(0, 0.90, -0.22);
    chassisGroup.add(riderSeat);

    const pillionSeat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.26, 0.09, 0.38)),
      seatLeatherMat,
    );
    pillionSeat.position.set(0, 0.99, -0.60);
    pillionSeat.rotation.x = 0.08;
    chassisGroup.add(pillionSeat);

    // Rear Alloy Luggage Rack & Tail Light
    const rackMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.032, 0.24)),
      frameAlloyMat,
    );
    rackMesh.position.set(0, 1.02, -0.84);
    chassisGroup.add(rackMesh);

    const rainLight = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.09, 0.042, 0.03)),
      rainLightMat,
    );
    rainLight.position.set(0, 0.96, -0.96);
    chassisGroup.add(rainLight);

    // Rear Mudguard / Tire Hugger
    const rearMudGeo = trackGeo(
      new THREE.CylinderGeometry(wheelR + 0.03, wheelR + 0.03, 0.19, 12, 1, true, -0.9, 1.4),
    );
    rearMudGeo.rotateZ(Math.PI / 2);
    const rearMud = new THREE.Mesh(rearMudGeo, paintSecondary);
    rearMud.position.set(0, wheelR, rearAxleZ);
    chassisGroup.add(rearMud);

    // Upswept Brushed-Aluminum Rally Exhaust Canister (Right side, -X)
    const advCanGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.052, 0.56, 14));
    advCanGeo.rotateX(Math.PI / 2 - 0.52);
    const advCan = new THREE.Mesh(advCanGeo, chromeMat);
    advCan.position.set(-0.24, 0.68, -0.52);
    chassisGroup.add(advCan);

    const advCanTip = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.09, 14)).rotateX(Math.PI / 2 - 0.52),
      paintSecondary,
    );
    advCanTip.position.set(-0.24, 0.83, -0.77);
    chassisGroup.add(advCanTip);

    // Neutral Mid-Mounted Rally Adventure Footpegs
    const pegGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.10, 10)).rotateZ(Math.PI / 2);
    const pegBracketGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.095, 0.12));
    for (const side of [-1, 1]) {
      const bracket = new THREE.Mesh(pegBracketGeo, frameAlloyMat);
      bracket.position.set(side * (0.20 * bw), 0.46, -0.16);
      const peg = new THREE.Mesh(pegGeo, chromeMat);
      peg.position.set(side * (0.255 * bw), 0.44, -0.16);
      chassisGroup.add(bracket, peg);
    }
  } else {
    // =========================================================================
    // SPORT / MOTOGP / HYPERBIKE FULL-FAIRING BUILD (125cc, 300cc, 600cc, 1000cc, 1300cc)
    // =========================================================================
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

    // Sculpted aerodynamic fairing
    const sideFairingGeo = trackGeo(new THREE.BoxGeometry(0.42 * bw, 0.32, 0.62));
    const fairingCore = new THREE.Mesh(sideFairingGeo, paintPrimary);
    fairingCore.position.set(0, 0.60, 0.28);
    fairingCore.rotation.x = 0.08;
    chassisGroup.add(fairingCore);

    // Sharp aerodynamic nose cowl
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

    // Sculpted Fuel Tank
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

    // Machined Aluminum Rearset Footpegs & Heel Guards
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

    // Rear LED Rain Light
    const rainLightGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.045, 0.03));
    const rainLight = new THREE.Mesh(rainLightGeo, rainLightMat);
    rainLight.position.set(0, 0.93, -0.92 * bike.geometry.tailLength);
    chassisGroup.add(rainLight);

    // Exhaust System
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
      const canGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.058, 0.54, 16));
      canGeo.rotateX(Math.PI / 2 - 0.28);
      const can = new THREE.Mesh(canGeo, titaniumMat);
      can.position.set(-0.21 * bw, 0.46, -0.46);
      chassisGroup.add(can);
    }

    // Sleek Integrated Clear Bubble Windscreen
    const screenGeo = trackGeo(
      new THREE.CylinderGeometry(0.18 * bw, 0.21 * bw, 0.34, 18, 1, true, -Math.PI * 0.38, Math.PI * 0.76),
    );
    screenGeo.rotateX(Math.PI * 0.34);
    screenMesh = new THREE.Mesh(screenGeo, windscreenMat);
    screenMesh.position.set(0, 0.99, 0.60);
    screenMesh.renderOrder = 10;
    chassisGroup.add(screenMesh);

    // Cockpit side ears
    const earGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.14, 0.22));
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, paintPrimary);
      ear.position.set(side * (0.20 * bw), 0.94, 0.56);
      ear.rotation.z = side * 0.32;
      ear.rotation.x = 0.22;
      chassisGroup.add(ear);
    }
  }

  // --- ARTICULATED FRONT FORK ASSEMBLY & COCKPIT ---
  const forkRake = isAdv ? 0.42 : isCafe ? 0.41 : 0.40;
  const frontSteerGroup = new THREE.Group();
  const steerHeadY = isAdv ? 1.18 : isCafe ? 0.97 : 0.99;
  const steerHeadZ = isAdv ? frontAxleZ - 0.36 : frontAxleZ - 0.30;
  frontSteerGroup.position.set(0, steerHeadY, steerHeadZ);
  frontSteerGroup.rotation.x = -forkRake;
  chassisGroup.add(frontSteerGroup);

  // Classic fork-mounted cafe bikini fairing & round headlamp (tucked cleanly to forks)
  if (isCafe) {
    const cowlShellGeo = trackGeo(
      new THREE.CylinderGeometry(0.115, 0.132, 0.17, 18, 1, false),
    );
    cowlShellGeo.rotateX(Math.PI / 2 + 0.34);
    const cowlShell = new THREE.Mesh(cowlShellGeo, paintPrimary);
    cowlShell.position.set(0, -0.055, 0.115);
    frontSteerGroup.add(cowlShell);

    // Upper cafe bikini lip visor curving neatly over the speedometer
    const visorLipGeo = trackGeo(
      new THREE.CylinderGeometry(0.118, 0.128, 0.14, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    );
    visorLipGeo.rotateX(Math.PI * 0.30);
    const visorLip = new THREE.Mesh(visorLipGeo, paintPrimary);
    visorLip.position.set(0, 0.035, 0.105);
    frontSteerGroup.add(visorLip);

    // Chrome headlight bezel ring & glowing round cafe headlamp
    const bezelGeo = trackGeo(new THREE.TorusGeometry(0.095, 0.012, 10, 22));
    const bezel = new THREE.Mesh(bezelGeo, chromeMat);
    bezel.position.set(0, -0.085, 0.195);
    bezel.rotation.x = 0.34;
    frontSteerGroup.add(bezel);

    const lampLens = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.092, 20)),
      headlightGlowMat,
    );
    lampLens.position.set(0, -0.085, 0.20);
    lampLens.rotation.x = 0.34;
    frontSteerGroup.add(lampLens);
  }

  // Upper & lower machined triple clamps
  const clampGeo = trackGeo(new THREE.BoxGeometry(0.25, 0.026, 0.095));
  const upperClamp = new THREE.Mesh(clampGeo, frameAlloyMat);
  upperClamp.position.set(0, 0.025, 0);
  const lowerClamp = new THREE.Mesh(clampGeo, frameAlloyMat);
  lowerClamp.position.set(0, isAdv ? -0.22 : -0.18, 0);
  frontSteerGroup.add(upperClamp, lowerClamp);

  // Fork preload adjuster caps on top of upper triple clamp
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 12));
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, forkOuterMat);
    cap.position.set(side * 0.095, 0.042, 0.02);
    frontSteerGroup.add(cap);
  }

  // Steering stem nut & steering damper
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
  dashBezel.position.set(0, isAdv ? 0.115 : 0.088, isAdv ? 0.105 : 0.088);
  dashBezel.rotation.x = 0.48;
  frontSteerGroup.add(dashBezel);

  // Twin aluminum dash stay brackets
  const stayGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.056, 0.012));
  for (const side of [-1, 1]) {
    const stay = new THREE.Mesh(stayGeo, frameAlloyMat);
    stay.position.set(side * 0.048, isAdv ? 0.072 : 0.048, isAdv ? 0.118 : 0.104);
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

  // Upper Inverted Fork Tubes (longer golden USD forks on 1200cc ADV!)
  const outerTubeLen = isAdv ? 0.56 : 0.44;
  const outerTubeGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.024, outerTubeLen, 14));
  const forkSpacing = 0.095;
  for (const side of [-1, 1]) {
    const outerLeg = new THREE.Mesh(outerTubeGeo, forkOuterMat);
    outerLeg.position.set(side * forkSpacing, isAdv ? -0.26 : -0.20, 0.02);
    frontSteerGroup.add(outerLeg);
  }

  // Handlebars (wide raised adventure bars with handguards & mirrors for ADV; clip-ons for Sport/Cafe)
  const barLen = isAdv ? 0.31 : 0.24;
  const barGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, barLen, 10));
  barGeo.rotateZ(Math.PI / 2);

  // ADV handlebar riser clamp
  if (isAdv) {
    const riserGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.075, 10));
    for (const side of [-1, 1]) {
      const riser = new THREE.Mesh(riserGeo, frameAlloyMat);
      riser.position.set(side * 0.055, 0.055, -0.04);
      frontSteerGroup.add(riser);
    }
  }

  // Left handlebar (+X)
  const leftBarGroup = new THREE.Group();
  if (isAdv) {
    leftBarGroup.position.set(0.07, 0.082, -0.06);
    leftBarGroup.rotation.set(0, 0.14, 0.04);
  } else {
    leftBarGroup.position.set(0.11, -0.01, -0.02);
    leftBarGroup.rotation.set(0, 0.22, -0.14);
  }
  frontSteerGroup.add(leftBarGroup);
  const leftBarMesh = new THREE.Mesh(barGeo, frameAlloyMat);
  leftBarMesh.position.set(barLen * 0.5, 0, 0);
  leftBarGroup.add(leftBarMesh);

  const gripOffset = isAdv ? 0.245 : 0.17;
  const leftGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.13, 12)).rotateZ(Math.PI / 2),
    seatLeatherMat,
  );
  leftGrip.position.set(gripOffset, 0, 0);
  leftBarGroup.add(leftGrip);

  // ADV Knuckle Handguard & Tall Adventure Mirror (Left)
  if (isAdv) {
    const guardL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.07, 0.022)), paintSecondary);
    guardL.position.set(gripOffset + 0.01, 0.008, 0.058);
    const stalkL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8)), engineDarkMat);
    stalkL.position.set(0.14, 0.09, 0.01);
    stalkL.rotation.z = -0.25;
    const mirrorL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.055, 0.02)), paintSecondary);
    mirrorL.position.set(0.18, 0.18, 0.01);
    leftBarGroup.add(guardL, stalkL, mirrorL);
  } else if (isCafe) {
    // Classic round bar-end mirror on Cafe Racer
    const barEndL = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 14)).rotateX(Math.PI / 2),
      paintPrimary,
    );
    barEndL.position.set(gripOffset + 0.08, 0.032, 0);
    leftBarGroup.add(barEndL);
  }

  // Clutch lever
  const leverGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.01, 0.016));
  const clutchLever = new THREE.Mesh(leverGeo, frameAlloyMat);
  clutchLever.position.set(gripOffset - 0.01, 0, 0.032);
  clutchLever.rotation.y = 0.12;
  leftBarGroup.add(clutchLever);

  // Left Gloved Hand + Forearm (animated clutch pull)
  const leftHandGroup = new THREE.Group();
  leftHandGroup.position.set(gripOffset, 0.012, -0.01);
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
  if (isAdv) {
    rightBarGroup.position.set(-0.07, 0.082, -0.06);
    rightBarGroup.rotation.set(0, -0.14, -0.04);
  } else {
    rightBarGroup.position.set(-0.11, -0.01, -0.02);
    rightBarGroup.rotation.set(0, -0.22, 0.14);
  }
  frontSteerGroup.add(rightBarGroup);
  const rightBarMesh = new THREE.Mesh(barGeo, frameAlloyMat);
  rightBarMesh.position.set(-barLen * 0.5, 0, 0);
  rightBarGroup.add(rightBarMesh);

  if (isAdv) {
    const guardR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.07, 0.022)), paintSecondary);
    guardR.position.set(-(gripOffset + 0.01), 0.008, 0.058);
    const stalkR = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8)), engineDarkMat);
    stalkR.position.set(-0.14, 0.09, 0.01);
    stalkR.rotation.z = 0.25;
    const mirrorR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.055, 0.02)), paintSecondary);
    mirrorR.position.set(-0.18, 0.18, 0.01);
    rightBarGroup.add(guardR, stalkR, mirrorR);
  } else if (isCafe) {
    const barEndR = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 14)).rotateX(Math.PI / 2),
      paintPrimary,
    );
    barEndR.position.set(-(gripOffset + 0.08), 0.032, 0);
    rightBarGroup.add(barEndR);
  }

  // Brake fluid reservoir cup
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
  brakeLever.position.set(-(gripOffset - 0.01), 0, 0.034);
  brakeLever.rotation.y = -0.12;
  rightBarGroup.add(brakeLever);

  // Right Wrist/Throttle Twist Group + Gloved Hand
  const rightWristGroup = new THREE.Group();
  rightWristGroup.position.set(-gripOffset, 0, 0);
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

  const frontAxleOffsetY = isAdv ? -0.89 : -0.68;
  const innerTubeLen = isAdv ? 0.50 : 0.42;
  const innerTubeGeo = trackGeo(new THREE.CylinderGeometry(0.019, 0.019, innerTubeLen, 12));
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.09, 0.07));
  for (const side of [-1, 1]) {
    const innerLeg = new THREE.Mesh(innerTubeGeo, forkInnerMat);
    innerLeg.position.set(side * forkSpacing, isAdv ? -0.66 : -0.49, 0.02);
    frontLowerFork.add(innerLeg);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(side * (forkSpacing * 0.85), frontAxleOffsetY + 0.04, -0.06);
    frontLowerFork.add(caliper);
  }

  // Front wheel hugger fender
  const fenderGeo = trackGeo(
    new THREE.CylinderGeometry(
      frontWheelR + 0.024,
      frontWheelR + 0.024,
      bike.geometry.tireWidthFront + 0.04,
      14,
      1,
      true,
      -0.75,
      1.5,
    ),
  );
  fenderGeo.rotateZ(Math.PI / 2);
  const fenderMesh = new THREE.Mesh(fenderGeo, isCafe || isAdv ? paintSecondary : carbonMat);
  fenderMesh.position.set(0, frontAxleOffsetY, 0.02);
  frontLowerFork.add(fenderMesh);

  // Spinning Front Wheel (21"-style larger front wheel on 1200cc ADV!)
  const frontWheel = buildWheel(frontWheelR, bike.geometry.tireWidthFront, true);
  frontWheel.position.set(0, frontAxleOffsetY, 0.02);
  frontLowerFork.add(frontWheel);

  // Articulated Rider mounted in chassisGroup (visible in Title Turntable & Chase Cam)
  const riderRig = createRiderRig(bike, castShadow);
  chassisGroup.add(riderRig.group);
  updateRiderRigVisuals(
    riderRig,
    { leanAngleRad: 0, aeroTuck: 0, forkCompression: 0, speedKmh: 0 },
    0,
    true,
  );
  leftForearm.visible = false;
  rightForearm.visible = false;

  // Helmet camera reference anchor tailored per bodyStyle
  const helmetAnchor = new THREE.Object3D();
  helmetAnchor.position.set(0, isAdv ? 1.50 : isCafe ? 1.29 : 1.31, -0.18);
  chassisGroup.add(helmetAnchor);

  setShadows(chassisGroup);
  if (screenMesh) {
    screenMesh.castShadow = false;
    screenMesh.receiveShadow = false;
  }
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
