import * as THREE from 'three';
import { type CircuitData, sampleTrackByS } from '../engine/track';
import type { BikePhysicsState } from '../engine/physics';
import type { GraphicsFlags } from '../engine/AutoOptimize';
import type { ProceduralTextureSet } from './textures';

export interface TrackSceneBundle {
  group: THREE.Group;
  asphaltMat: THREE.MeshPhysicalMaterial;
  rainLines: THREE.LineSegments;
  sprayPoints: THREE.Points;
  updateWeatherVisuals: (
    wetMode: boolean,
    cameraPos: THREE.Vector3,
    bikeState: BikePhysicsState,
    dt: number,
  ) => void;
  setWetMode: (wetMode: boolean) => void;
  setGraphicsFlags: (flags: GraphicsFlags, wetMode: boolean) => void;
  dispose: () => void;
}

/**
 * Helper to extrude a closed cross-section ribbon along the banked track spline.
 */
function buildTrackRibbonGeometry(
  circuit: CircuitData,
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  uvRepeatPerMeter: number,
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const n = samples.length;
  const vertCount = (n + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const distS = i === n ? circuit.totalLength : s.s;
    const vCoord = distS * uvRepeatPerMeter;

    // Left edge vertex (lateralOffset = leftOffset)
    const lx = s.pos.x + s.right.x * leftOffset + s.up.x * yOffset;
    const ly = s.pos.y + s.right.y * leftOffset + s.up.y * yOffset;
    const lz = s.pos.z + s.right.z * leftOffset + s.up.z * yOffset;

    // Right edge vertex (lateralOffset = rightOffset)
    const rx = s.pos.x + s.right.x * rightOffset + s.up.x * yOffset;
    const ry = s.pos.y + s.right.y * rightOffset + s.up.y * yOffset;
    const rz = s.pos.z + s.right.z * rightOffset + s.up.z * yOffset;

    const vi = i * 2;
    positions[vi * 3] = lx;
    positions[vi * 3 + 1] = ly;
    positions[vi * 3 + 2] = lz;

    positions[(vi + 1) * 3] = rx;
    positions[(vi + 1) * 3 + 1] = ry;
    positions[(vi + 1) * 3 + 2] = rz;

    normals[vi * 3] = s.up.x;
    normals[vi * 3 + 1] = s.up.y;
    normals[vi * 3 + 2] = s.up.z;

    normals[(vi + 1) * 3] = s.up.x;
    normals[(vi + 1) * 3 + 1] = s.up.y;
    normals[(vi + 1) * 3 + 2] = s.up.z;

    uvs[vi * 2] = 0;
    uvs[vi * 2 + 1] = vCoord;
    uvs[(vi + 1) * 2] = 1;
    uvs[(vi + 1) * 2 + 1] = vCoord;

    if (i < n) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      // Front-facing upward winding: (right) x (tangent) = +up in Three.js right-handed space
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Deterministic rolling hills height outside the circuit corridor so the terrain
 * stretches smoothly to horizon fog with zero floating edges or rectangular walls.
 */
function terrainElevation(x: number, z: number, circuit: CircuitData): number {
  let minDistSq = Infinity;
  let nearestY = 0;
  // Check every 4th sample for fast terrain sculpting
  const samples = circuit.samples;
  for (let i = 0; i < samples.length; i += 4) {
    const p = samples[i].pos;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < minDistSq) {
      minDistSq = d2;
      nearestY = p.y;
    }
  }
  const dist = Math.sqrt(minDistSq);
  // Keep corridor under track depressed cleanly below banked asphalt & gravel edges
  const trackBlend = THREE.MathUtils.smoothstep(dist, 22, 72);
  const hills =
    Math.sin(x * 0.0085) * Math.cos(z * 0.0075) * 18 +
    Math.sin((x + z) * 0.004) * 14 +
    Math.max(0, (dist - 190) * 0.12);
  const baseY = nearestY - 0.85;
  return baseY + trackBlend * hills;
}

export function createTrackScene(
  circuit: CircuitData,
  textures: ProceduralTextureSet,
  castShadow: boolean,
): TrackSceneBundle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // 1. Banked Asphalt Road Surface
  const asphaltMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.03,
      roughness: 0.80,
      metalness: 0.04,
      clearcoat: 0.0,
      clearcoatRoughness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const roadGeo = trackGeo(
    buildTrackRibbonGeometry(circuit, -circuit.halfWidth, circuit.halfWidth, 0.0, 1 / 12),
  );
  const roadMesh = new THREE.Mesh(roadGeo, asphaltMat);
  roadMesh.receiveShadow = castShadow;
  group.add(roadMesh);

  // 2. Red-and-White Raised Curbs (Left & Right)
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      roughness: 0.62,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const leftCurbGeo = trackGeo(
    buildTrackRibbonGeometry(
      circuit,
      -(circuit.halfWidth + circuit.curbWidth),
      -circuit.halfWidth,
      0.035,
      1 / 4.2,
    ),
  );
  const rightCurbGeo = trackGeo(
    buildTrackRibbonGeometry(
      circuit,
      circuit.halfWidth,
      circuit.halfWidth + circuit.curbWidth,
      0.035,
      1 / 4.2,
    ),
  );
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = castShadow;
  rightCurb.receiveShadow = castShadow;
  group.add(leftCurb, rightCurb);

  // 3. Gravel Runoff Aprons (Outer and Inner shoulders)
  const gravelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.gravelMap,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const leftGravelGeo = trackGeo(
    buildTrackRibbonGeometry(
      circuit,
      -(circuit.halfWidth + circuit.curbWidth + 9.2),
      -(circuit.halfWidth + circuit.curbWidth - 0.1),
      -0.06,
      1 / 8,
    ),
  );
  const rightGravelGeo = trackGeo(
    buildTrackRibbonGeometry(
      circuit,
      circuit.halfWidth + circuit.curbWidth - 0.1,
      circuit.halfWidth + circuit.curbWidth + 9.2,
      -0.06,
      1 / 8,
    ),
  );
  const leftGravel = new THREE.Mesh(leftGravelGeo, gravelMat);
  const rightGravel = new THREE.Mesh(rightGravelGeo, gravelMat);
  leftGravel.receiveShadow = castShadow;
  rightGravel.receiveShadow = castShadow;
  group.add(leftGravel, rightGravel);

  // 4. Sweeping Rolling Landscape Terrain extending to Horizon
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(1800, 1800, 92, 92));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + 210;
    const vz = posAttr.getZ(i) - 50;
    posAttr.setXYZ(i, vx, terrainElevation(vx, vz, circuit), vz);
  }
  terrainGeo.computeVertexNormals();
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.grassMap,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, grassMat);
  terrainMesh.receiveShadow = castShadow;
  group.add(terrainMesh);

  // 5. Start/Finish Line, Overhead Truss Gantry, Pit Wall & Grandstands (Landmark Vista!)
  const startS = sampleTrackByS(circuit, 36);
  const sfLineGeo = trackGeo(new THREE.PlaneGeometry(circuit.halfWidth * 2, 3.2));
  sfLineGeo.rotateX(-Math.PI / 2);
  const sfLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.startGridMap,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const sfLine = new THREE.Mesh(sfLineGeo, sfLineMat);
  sfLine.position.set(startS.pos.x, startS.pos.y + 0.03, startS.pos.z);
  sfLine.rotation.y = startS.yaw;
  group.add(sfLine);

  // Start/Finish Overhead Gantry
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(startS.pos.x, startS.pos.y, startS.pos.z);
  gantryGroup.rotation.y = startS.yaw;

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x333944, roughness: 0.4, metalness: 0.8 }),
  );
  const redAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 }),
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd2da, roughness: 0.86, metalness: 0.04 }),
  );

  const pillarSpan = circuit.halfWidth + 2.8;
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.85, 8.8, 0.85));
  const leftPillar = new THREE.Mesh(pillarGeo, steelMat);
  leftPillar.position.set(-pillarSpan, 4.4, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, steelMat);
  rightPillar.position.set(pillarSpan, 4.4, 0);
  gantryGroup.add(leftPillar, rightPillar);

  const beamGeo = trackGeo(new THREE.BoxGeometry(pillarSpan * 2 + 1.4, 1.9, 1.1));
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.gantryBannerMap, roughness: 0.45 }),
  );
  const beam = new THREE.Mesh(beamGeo, [steelMat, steelMat, steelMat, steelMat, bannerMat, bannerMat]);
  beam.position.set(0, 7.6, 0);
  gantryGroup.add(beam);

  // 5 Race Start Lights beneath gantry beam
  const lightBoxMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.6 }));
  const lightGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  const lightPodGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.9, 0.4));
  const bulbGeo = trackGeo(new THREE.CircleGeometry(0.16, 12));
  for (let k = -2; k <= 2; k++) {
    const pod = new THREE.Mesh(lightPodGeo, lightBoxMat);
    pod.position.set(k * 1.45, 6.2, 0);
    gantryGroup.add(pod);
    const bulb = new THREE.Mesh(bulbGeo, lightGlowMat);
    bulb.position.set(k * 1.45, 6.2, -0.22);
    bulb.rotation.y = Math.PI;
    gantryGroup.add(bulb);
  }
  group.add(gantryGroup);

  // Grandstands & Pit Wall flanking the main straight
  const seatTierDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f4754, roughness: 0.78, metalness: 0.1 }),
  );
  const buildGrandstand = (sPos: number, side: -1 | 1, length: number) => {
    const samp = sampleTrackByS(circuit, sPos);
    const stand = new THREE.Group();
    const offset = side * (circuit.halfWidth + 19.5);
    stand.position.set(
      samp.pos.x + samp.flatRight.x * offset,
      samp.pos.y,
      samp.pos.z + samp.flatRight.z * offset,
    );
    stand.rotation.y = samp.yaw;

    // Low concrete front balustrade
    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 1.4, length)), concreteMat);
    wall.position.set(-side * 1.4, 0.7, 0);
    stand.add(wall);

    // Racing red fascia stripe along front edge
    const fascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.35, length)), redAccentMat);
    fascia.position.set(-side * 1.4, 1.35, 0);
    stand.add(fascia);

    // Stepped stadium seating tiers
    for (let t = 0; t < 5; t++) {
      const tier = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.9, 0.9 + t * 0.85, length)),
        t % 2 === 0 ? concreteMat : seatTierDarkMat,
      );
      tier.position.set(side * (t * 1.75), (0.9 + t * 0.85) * 0.5, 0);
      stand.add(tier);
    }
    // Cantilevered steel canopy roof
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 0.38, length + 2)), steelMat);
    roof.position.set(side * 3.6, 9.8, 0);
    roof.rotation.z = side * 0.12;
    stand.add(roof);

    // Roof support columns
    const colGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.24, 9.8, 8));
    for (let zOff = -length * 0.45; zOff <= length * 0.46; zOff += length * 0.3) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(side * 7.8, 4.9, zOff);
      stand.add(col);
    }
    group.add(stand);
  };

  buildGrandstand(45, -1, 78);
  buildGrandstand(155, -1, 72);
  buildGrandstand(75, 1, 64);

  // 6. 200m / 100m / 50m Braking Marker Boards for every Braking Zone!
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8));
  const boardGeo = trackGeo(new THREE.BoxGeometry(1.75, 1.75, 0.12));
  const boardBackMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.7 }));

  const boardTexMap: Record<number, THREE.CanvasTexture> = {
    200: textures.brakeBoard200,
    100: textures.brakeBoard100,
    50: textures.brakeBoard50,
  };
  const boardFaceMats: Record<number, THREE.MeshStandardMaterial> = {
    200: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: boardTexMap[200], roughness: 0.42 })),
    100: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: boardTexMap[100], roughness: 0.42 })),
    50: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: boardTexMap[50], roughness: 0.42 })),
  };

  for (const zone of circuit.brakingZones) {
    // Place boards on the OUTSIDE of the approaching corner (left side for right turn, right side for left turn)
    const outsideSign = zone.direction === 'R' ? -1 : 1;
    for (const distM of [200, 100, 50] as const) {
      const boardS = (zone.turnInS - distM + circuit.totalLength) % circuit.totalLength;
      const samp = sampleTrackByS(circuit, boardS);
      const latOffset = outsideSign * (circuit.halfWidth + circuit.curbWidth + 2.3);

      const boardGroup = new THREE.Group();
      boardGroup.position.set(
        samp.pos.x + samp.right.x * latOffset,
        samp.pos.y + samp.right.y * latOffset,
        samp.pos.z + samp.right.z * latOffset,
      );
      boardGroup.rotation.y = samp.yaw;

      const pL = new THREE.Mesh(postGeo, steelMat);
      pL.position.set(-0.62, 1.1, 0);
      const pR = new THREE.Mesh(postGeo, steelMat);
      pR.position.set(0.62, 1.1, 0);

      const faceMat = boardFaceMats[distM];
      // Face both sides (+Z and -Z) so board is readable from oncoming direction
      const board = new THREE.Mesh(boardGeo, [
        boardBackMat,
        boardBackMat,
        boardBackMat,
        boardBackMat,
        faceMat,
        faceMat,
      ]);
      board.position.set(0, 2.05, 0);
      boardGroup.add(pL, pR, board);
      group.add(boardGroup);
    }
  }

  // 7. Instanced Red/White Safety Barriers along Track Perimeter
  const barrierCount = Math.floor(circuit.samples.length / 2) * 2;
  const barrierGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.95, 5.2));
  const barrierMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.1 }));
  const barrierInst = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierCount);
  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();
  let bi = 0;
  for (let i = 0; i < circuit.samples.length; i += 2) {
    const samp = circuit.samples[i];
    for (const side of [-1, 1]) {
      if (bi >= barrierCount) break;
      const off = side * (circuit.halfWidth + circuit.curbWidth + 9.4);
      dummy.position.set(
        samp.pos.x + samp.flatRight.x * off,
        samp.pos.y + 0.42,
        samp.pos.z + samp.flatRight.z * off,
      );
      dummy.rotation.set(0, samp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barrierInst.setMatrixAt(bi, dummy.matrix);
      // Alternating red/white tire wall color
      const isRed = ((i >> 1) + (side > 0 ? 1 : 0)) % 2 === 0;
      colorTmp.setHex(isRed ? 0xc81e1e : 0xe4e4e7);
      barrierInst.setColorAt(bi, colorTmp);
      bi++;
    }
  }
  barrierInst.count = bi;
  barrierInst.instanceMatrix.needsUpdate = true;
  if (barrierInst.instanceColor) barrierInst.instanceColor.needsUpdate = true;
  barrierInst.computeBoundingSphere();
  group.add(barrierInst);

  // 8. Instanced Multi-Part Pine & Cypress Trees (Trunk + 2-Tier Foliage Cones with ±15% scale & tint)
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < circuit.samples.length; i += 3) {
    const samp = circuit.samples[i];
    for (const side of [-1, 1]) {
      // Keep main straight grandstand clear
      if (samp.s < 210 && side === -1) continue;
      if (samp.s > 30 && samp.s < 120 && side === 1) continue;

      const distFromTrack = circuit.halfWidth + circuit.curbWidth + 16 + rand() * 52;
      const tx = samp.pos.x + samp.flatRight.x * side * distFromTrack + (rand() - 0.5) * 14;
      const tz = samp.pos.z + samp.flatRight.z * side * distFromTrack + (rand() - 0.5) * 14;

      // Verify tree isn't encroaching on another nearby track segment
      let clear = true;
      for (let j = 0; j < circuit.samples.length; j += 6) {
        const sp = circuit.samples[j].pos;
        const d2 = (tx - sp.x) * (tx - sp.x) + (tz - sp.z) * (tz - sp.z);
        if (d2 < 23 * 23) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;

      const ty = terrainElevation(tx, tz, circuit);
      treePositions.push({
        x: tx,
        y: ty,
        z: tz,
        scale: 0.85 + rand() * 0.35, // ±15%+ organic scale variation
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
  }

  const treeCount = treePositions.length;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.44, 3.8, 7));
  trunkGeo.translate(0, 1.9, 0);
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.92 }));

  const foliageLowerGeo = trackGeo(new THREE.ConeGeometry(2.6, 6.2, 8));
  foliageLowerGeo.translate(0, 5.8, 0);
  const foliageUpperGeo = trackGeo(new THREE.ConeGeometry(1.9, 5.2, 8));
  foliageUpperGeo.translate(0, 9.2, 0);
  const foliageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 }));

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliageLowInst = new THREE.InstancedMesh(foliageLowerGeo, foliageMat, treeCount);
  const foliageUpInst = new THREE.InstancedMesh(foliageUpperGeo, foliageMat, treeCount);

  for (let i = 0; i < treeCount; i++) {
    const tp = treePositions[i];
    dummy.position.set(tp.x, tp.y, tp.z);
    dummy.rotation.set(0, tp.rot, 0);
    dummy.scale.set(tp.scale, tp.scale * (0.95 + tp.tint * 0.25), tp.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    foliageLowInst.setMatrixAt(i, dummy.matrix);
    foliageUpInst.setMatrixAt(i, dummy.matrix);

    // Rich Mediterranean cypress / pine forest tints
    const hue = 0.28 + tp.tint * 0.08;
    const sat = 0.32 + tp.tint * 0.14;
    const lit = 0.22 + tp.tint * 0.10;
    colorTmp.setHSL(hue, sat, lit);
    foliageLowInst.setColorAt(i, colorTmp);
    colorTmp.setHSL(hue, sat, lit + 0.05);
    foliageUpInst.setColorAt(i, colorTmp);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  foliageLowInst.instanceMatrix.needsUpdate = true;
  foliageUpInst.instanceMatrix.needsUpdate = true;
  if (foliageLowInst.instanceColor) foliageLowInst.instanceColor.needsUpdate = true;
  if (foliageUpInst.instanceColor) foliageUpInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  foliageLowInst.computeBoundingSphere();
  foliageUpInst.computeBoundingSphere();
  group.add(trunkInst, foliageLowInst, foliageUpInst);

  // 9. Pooled Zero-GC Raindrop Streaks (LineSegments around camera)
  const rainCount = 520;
  const rainPos = new Float32Array(rainCount * 6);
  const rainLocal = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainLocal[i * 3] = (Math.random() - 0.5) * 34;
    rainLocal[i * 3 + 1] = Math.random() * 16;
    rainLocal[i * 3 + 2] = (Math.random() - 0.5) * 34;
  }
  const rainGeo = trackGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  group.add(rainLines);

  // 10. Pooled Zero-GC Rear-Tire Water Spray Rooster Tail (Wet Mode)
  const sprayCount = 90;
  const sprayPos = new Float32Array(sprayCount * 3);
  const sprayVel = new Float32Array(sprayCount * 3);
  const sprayLife = new Float32Array(sprayCount);
  let sprayCursor = 0;

  const sprayGeo = trackGeo(new THREE.BufferGeometry());
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 0.55,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  );
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  sprayPoints.visible = false;
  group.add(sprayPoints);

  let particlesEnabled = true;
  let wetReflectionsEnabled = true;

  const setWetMode = (wetMode: boolean) => {
    rainLines.visible = wetMode && particlesEnabled;
    sprayPoints.visible = wetMode && particlesEnabled;
    if (wetMode && wetReflectionsEnabled) {
      asphaltMat.roughness = 0.24;
      asphaltMat.roughnessMap = textures.asphaltWetRoughness;
      asphaltMat.clearcoat = 0.85;
      asphaltMat.clearcoatRoughness = 0.14;
      asphaltMat.color.setHex(0xbcc6d4); // Darker damp sheen
    } else if (wetMode) {
      asphaltMat.roughness = 0.72;
      asphaltMat.roughnessMap = null;
      asphaltMat.clearcoat = 0.0;
      asphaltMat.color.setHex(0x9eaab8); // Damp matte tarmac (reflections off)
    } else {
      asphaltMat.roughness = 0.80;
      asphaltMat.roughnessMap = null;
      asphaltMat.clearcoat = 0.0;
      asphaltMat.color.setHex(0xffffff);
    }
    asphaltMat.needsUpdate = true;
  };

  const setGraphicsFlags = (flags: GraphicsFlags, wetMode: boolean) => {
    particlesEnabled = flags.particles;
    wetReflectionsEnabled = flags.wetReflections;

    trunkInst.visible = flags.roadDetailTrees;
    foliageLowInst.visible = flags.roadDetailTrees;
    foliageUpInst.visible = flags.roadDetailTrees;
    asphaltMat.bumpScale = flags.roadDetailTrees ? 0.035 : 0.0;
    setWetMode(wetMode);
  };

  const updateWeatherVisuals = (
    wetMode: boolean,
    cameraPos: THREE.Vector3,
    bikeState: BikePhysicsState,
    dt: number,
  ) => {
    if (!wetMode || !particlesEnabled) return;

    // Update falling rain streaks around camera
    const posAttrRain = rainGeo.attributes.position as THREE.BufferAttribute;
    const fallSpeed = 24;
    for (let i = 0; i < rainCount; i++) {
      let rx = rainLocal[i * 3];
      let ry = rainLocal[i * 3 + 1] - fallSpeed * dt;
      let rz = rainLocal[i * 3 + 2];
      if (ry < -1.5) {
        ry += 16;
        rx = (Math.random() - 0.5) * 34;
        rz = (Math.random() - 0.5) * 34;
      }
      rainLocal[i * 3] = rx;
      rainLocal[i * 3 + 1] = ry;
      rainLocal[i * 3 + 2] = rz;

      const wx = cameraPos.x + rx;
      const wy = cameraPos.y + ry - 4;
      const wz = cameraPos.z + rz;
      const idx6 = i * 6;
      rainPos[idx6] = wx;
      rainPos[idx6 + 1] = wy;
      rainPos[idx6 + 2] = wz;
      rainPos[idx6 + 3] = wx;
      rainPos[idx6 + 4] = wy + 0.72;
      rainPos[idx6 + 5] = wz;
    }
    posAttrRain.needsUpdate = true;

    // Emit rear-tire water spray particles proportional to speed
    const emitCount = bikeState.speedKmh > 35 ? 3 : 0;
    const sinY = Math.sin(bikeState.yaw);
    const cosY = Math.cos(bikeState.yaw);
    for (let e = 0; e < emitCount; e++) {
      const idx = sprayCursor;
      sprayCursor = (sprayCursor + 1) % sprayCount;
      sprayPos[idx * 3] = bikeState.x - sinY * 0.8 + (Math.random() - 0.5) * 0.25;
      sprayPos[idx * 3 + 1] = bikeState.y + 0.25;
      sprayPos[idx * 3 + 2] = bikeState.z - cosY * 0.8 + (Math.random() - 0.5) * 0.25;

      sprayVel[idx * 3] = -sinY * (bikeState.speedMs * 0.22) + (Math.random() - 0.5) * 1.4;
      sprayVel[idx * 3 + 1] = 1.6 + Math.random() * 2.2;
      sprayVel[idx * 3 + 2] = -cosY * (bikeState.speedMs * 0.22) + (Math.random() - 0.5) * 1.4;
      sprayLife[idx] = 0.45 + Math.random() * 0.35;
    }

    const posAttrSpray = sprayGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sprayCount; i++) {
      if (sprayLife[i] > 0) {
        sprayLife[i] -= dt;
        sprayPos[i * 3] += sprayVel[i * 3] * dt;
        sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
        sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
        sprayVel[i * 3 + 1] -= 4.2 * dt;
      } else {
        sprayPos[i * 3 + 1] = -999;
      }
    }
    posAttrSpray.needsUpdate = true;
  };

  return {
    group,
    asphaltMat,
    rainLines,
    sprayPoints,
    updateWeatherVisuals,
    setWetMode,
    setGraphicsFlags,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
