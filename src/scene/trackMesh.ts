import * as THREE from 'three';
import { type CircuitData, getTrackMeta, sampleTrackByS } from '../engine/track';
import type { BikePhysicsState } from '../engine/physics';
import type { GraphicsFlags } from '../engine/AutoOptimize';
import { buildGantryBannerTexture, type ProceduralTextureSet } from './textures';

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
 * Deterministic rolling hills / alpine ridges / desert dunes height outside the circuit corridor
 * so the terrain stretches smoothly to horizon fog with zero floating edges.
 */
function terrainElevation(x: number, z: number, circuit: CircuitData): number {
  let minDistSq = Infinity;
  let nearestY = 0;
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
  const trackBlend = THREE.MathUtils.smoothstep(dist, 22, 72);

  let hills =
    Math.sin(x * 0.0085) * Math.cos(z * 0.0075) * 18 +
    Math.sin((x + z) * 0.004) * 14 +
    Math.max(0, (dist - 190) * 0.12);

  if (circuit.biome === 'alpine') {
    // Dramatic alpine valley walls climbing rapidly outside the circuit
    hills =
      Math.abs(Math.sin(x * 0.009) * Math.cos(z * 0.008)) * 34 +
      Math.sin((x - z) * 0.005) * 18 +
      Math.max(0, (dist - 135) * 0.25);
  } else if (circuit.biome === 'desert') {
    // Broad rolling sand dunes and stepped canyon shelves
    const rawDune =
      Math.sin(x * 0.0065 + Math.cos(z * 0.004) * 1.4) * 14 +
      Math.cos(z * 0.007) * 11;
    hills = rawDune + Math.max(0, (dist - 210) * 0.10);
  } else if (circuit.biome === 'sakura') {
    // Gentle Japanese terraced mountain hills
    hills =
      Math.sin(x * 0.008) * Math.cos(z * 0.007) * 20 +
      Math.sin((x + z * 0.7) * 0.0045) * 16 +
      Math.max(0, (dist - 175) * 0.14);
  }

  const baseY = nearestY - 0.85;
  return baseY + trackBlend * hills;
}

export function createTrackScene(
  circuit: CircuitData,
  textures: ProceduralTextureSet,
  castShadow: boolean,
): TrackSceneBundle {
  const group = new THREE.Group();
  const meta = getTrackMeta(circuit.id);
  const biome = circuit.biome;
  const disposables: Array<{ dispose: () => void }> = [];
  const foliageToggleObjects: THREE.Object3D[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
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

  // 2. Biome-Matched Raised Curbs (Left & Right)
  const curbTex =
    biome === 'sakura'
      ? textures.sakuraCurbMap
      : biome === 'desert'
        ? textures.desertCurbMap
        : biome === 'alpine'
          ? textures.alpineCurbMap
          : textures.curbMap;

  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: curbTex,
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

  // 3. Gravel Runoff Aprons (Biome-tinted shoulders)
  const gravelTint =
    biome === 'desert'
      ? 0xdba474
      : biome === 'alpine'
        ? 0xc8d8e8
        : biome === 'sakura'
          ? 0xe8dbe0
          : 0xffffff;
  const gravelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: gravelTint,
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

  // 4. Sweeping Biome Landscape Terrain extending to Horizon
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(1900, 1900, 96, 96));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + 210;
    const vz = posAttr.getZ(i) - 50;
    posAttr.setXYZ(i, vx, terrainElevation(vx, vz, circuit), vz);
  }
  terrainGeo.computeVertexNormals();

  const terrainMap =
    biome === 'sakura'
      ? textures.sakuraGrassMap
      : biome === 'desert'
        ? textures.desertSandMap
        : biome === 'alpine'
          ? textures.alpineSnowMap
          : textures.grassMap;

  const terrainColorTint = biome === 'valley' ? 0xeef5d8 : 0xffffff;
  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: terrainColorTint,
      map: terrainMap,
      roughness: biome === 'alpine' ? 0.82 : 0.92,
      metalness: 0.0,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = castShadow;
  group.add(terrainMesh);

  // 5. Start/Finish Line, Overhead Truss Gantry, Pit Wall & Grandstands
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

  // Start/Finish Overhead Gantry with per-circuit title & biome accent
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(startS.pos.x, startS.pos.y, startS.pos.z);
  gantryGroup.rotation.y = startS.yaw;

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x333944, roughness: 0.4, metalness: 0.8 }),
  );
  const accentColorHex = new THREE.Color(meta.accentHex).getHex();
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: accentColorHex, roughness: 0.35, metalness: 0.25 }),
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: biome === 'desert' ? 0xd9c7b4 : biome === 'alpine' ? 0xd8e2ec : 0xcbd2da,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const pillarSpan = circuit.halfWidth + 2.8;
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.85, 8.8, 0.85));
  const leftPillar = new THREE.Mesh(pillarGeo, biome === 'sakura' ? accentMat : steelMat);
  leftPillar.position.set(-pillarSpan, 4.4, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, biome === 'sakura' ? accentMat : steelMat);
  rightPillar.position.set(pillarSpan, 4.4, 0);
  gantryGroup.add(leftPillar, rightPillar);

  const customBannerTex = trackTex(buildGantryBannerTexture(circuit.gantryTitle, meta.accentHex, 8));
  const beamGeo = trackGeo(new THREE.BoxGeometry(pillarSpan * 2 + 1.4, 1.9, 1.1));
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: customBannerTex, roughness: 0.45 }),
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

    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 1.4, length)), concreteMat);
    wall.position.set(-side * 1.4, 0.7, 0);
    stand.add(wall);

    const fascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.35, length)), accentMat);
    fascia.position.set(-side * 1.4, 1.35, 0);
    stand.add(fascia);

    for (let t = 0; t < 5; t++) {
      const tier = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.9, 0.9 + t * 0.85, length)),
        t % 2 === 0 ? concreteMat : seatTierDarkMat,
      );
      tier.position.set(side * (t * 1.75), (0.9 + t * 0.85) * 0.5, 0);
      stand.add(tier);
    }
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 0.38, length + 2)), steelMat);
    roof.position.set(side * 3.6, 9.8, 0);
    roof.rotation.z = side * 0.12;
    stand.add(roof);

    const colGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.24, 9.8, 8));
    for (let zOff = -length * 0.45; zOff <= length * 0.46; zOff += length * 0.3) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(side * 7.8, 4.9, zOff);
      stand.add(col);
    }
    group.add(stand);
  };

  if (biome === 'sakura' || biome === 'desert' || biome === 'alpine') {
    // Shift grandstands slightly further down the main straight so the Title Paddock turntable
    // showcases unobstructed sakura blossoms, red-rock mesas/palms, or snowy alpine spruce peaks!
    buildGrandstand(118, -1, 66);
    if (biome !== 'sakura') {
      buildGrandstand(108, 1, 56);
    }
  } else {
    buildGrandstand(48, -1, 72);
    buildGrandstand(155, -1, 68);
    buildGrandstand(75, 1, 60);
  }

  // 6. 200m / 100m / 50m Braking Marker Boards for every Braking Zone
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

  // 7. Instanced Biome-Colored Safety Barriers along Track Perimeter
  const barrierPrimaryHex =
    biome === 'sakura'
      ? 0xe11d48
      : biome === 'desert'
        ? 0xc2410c
        : biome === 'alpine'
          ? 0x0284c7
          : 0xc81e1e;
  const barrierSecondaryHex =
    biome === 'sakura'
      ? 0xfff1f5
      : biome === 'desert'
        ? 0xfef3c7
        : biome === 'alpine'
          ? 0xf8fafc
          : 0xe4e4e7;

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
      const isPrimary = ((i >> 1) + (side > 0 ? 1 : 0)) % 2 === 0;
      colorTmp.setHex(isPrimary ? barrierPrimaryHex : barrierSecondaryHex);
      barrierInst.setColorAt(bi, colorTmp);
      bi++;
    }
  }
  barrierInst.count = bi;
  barrierInst.instanceMatrix.needsUpdate = true;
  if (barrierInst.instanceColor) barrierInst.instanceColor.needsUpdate = true;
  barrierInst.computeBoundingSphere();
  group.add(barrierInst);

  // 8. Biome-Specific Foliage Placement Sampler
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
  let seed = 4219 + circuit.id.length * 131;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const sampleStep = biome === 'sakura' ? 2 : biome === 'desert' ? 4 : 3;
  for (let i = 0; i < circuit.samples.length; i += sampleStep) {
    const samp = circuit.samples[i];
    for (const side of [-1, 1]) {
      // Keep main straight grandstands clear
      if (samp.s < 210 && side === -1) continue;
      if (biome !== 'sakura' && samp.s > 30 && samp.s < 120 && side === 1) continue;

      const minDist = biome === 'sakura' ? 14 : 16;
      const spread = biome === 'desert' ? 68 : 54;
      const distFromTrack = circuit.halfWidth + circuit.curbWidth + minDist + rand() * spread;
      const tx = samp.pos.x + samp.flatRight.x * side * distFromTrack + (rand() - 0.5) * 14;
      const tz = samp.pos.z + samp.flatRight.z * side * distFromTrack + (rand() - 0.5) * 14;

      let clear = true;
      for (let j = 0; j < circuit.samples.length; j += 6) {
        const sp = circuit.samples[j].pos;
        const d2 = (tx - sp.x) * (tx - sp.x) + (tz - sp.z) * (tz - sp.z);
        if (d2 < 21 * 21) {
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
        scale: 0.85 + rand() * 0.42,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
  }

  // Curated hero scenic backdrop trees framing the Title Paddock & start straight vista!
  if (biome === 'sakura') {
    const heroSakuraCoords: Array<[number, number, number]> = [
      [21, 126, 1.25],
      [25, 146, 1.35],
      [22, 165, 1.2],
      [28, 95, 1.3],
      [24, 62, 1.38],
      [23, 28, 1.28],
      [26, -12, 1.32],
      [-21, 128, 1.32],
      [-23, 144, 1.42],
      [-22, 162, 1.28],
      [-28, 134, 1.36],
      [-24, 108, 1.25],
      [-26, 186, 1.3],
      [34, 134, 1.42],
      [36, 112, 1.28],
    ];
    for (const [hx, hz, hs] of heroSakuraCoords) {
      treePositions.push({
        x: hx,
        y: terrainElevation(hx, hz, circuit),
        z: hz,
        scale: hs,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
  } else if (biome === 'alpine') {
    const heroAlpineCoords: Array<[number, number, number]> = [
      [-22, 118, 1.25],
      [-25, 136, 1.35],
      [-23, 152, 1.2],
      [-31, 126, 1.38],
      [23, 118, 1.22],
      [26, 142, 1.3],
    ];
    for (const [hx, hz, hs] of heroAlpineCoords) {
      treePositions.push({
        x: hx,
        y: terrainElevation(hx, hz, circuit),
        z: hz,
        scale: hs,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
  } else if (biome === 'desert') {
    const heroDesertCoords: Array<[number, number, number]> = [
      [-22, 165, 1.22],
      [-25, 182, 1.32],
      [-23, 198, 1.18],
      [-32, 174, 1.28],
      [23, 168, 1.25],
      [26, 188, 1.3],
    ];
    for (const [hx, hz, hs] of heroDesertCoords) {
      treePositions.push({
        x: hx,
        y: terrainElevation(hx, hz, circuit),
        z: hz,
        scale: hs,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
  }

  const treeCount = treePositions.length;

  // =========================================================================
  // BIOME A: JAPANESE SAKURA CHERRY BLOSSOM CIRCUIT
  // =========================================================================
  if (biome === 'sakura') {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.46, 4.2, 7));
    trunkGeo.translate(0, 2.0, 0);
    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2a26, roughness: 0.94 }));

    // 3 overlapping wide organic cherry blossom crown clusters per tree
    const crownMainGeo = trackGeo(new THREE.IcosahedronGeometry(3.2, 1));
    crownMainGeo.scale(1.22, 0.72, 1.22);
    crownMainGeo.translate(0, 5.5, 0);

    const crownSideAGeo = trackGeo(new THREE.IcosahedronGeometry(2.35, 1));
    crownSideAGeo.scale(1.18, 0.68, 1.15);
    crownSideAGeo.translate(2.0, 4.7, 0.85);

    const crownSideBGeo = trackGeo(new THREE.IcosahedronGeometry(2.25, 1));
    crownSideBGeo.scale(1.15, 0.7, 1.18);
    crownSideBGeo.translate(-1.85, 4.9, -0.95);

    const blossomMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0 }),
    );

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownMainInst = new THREE.InstancedMesh(crownMainGeo, blossomMat, treeCount);
    const crownAInst = new THREE.InstancedMesh(crownSideAGeo, blossomMat, treeCount);
    const crownBInst = new THREE.InstancedMesh(crownSideBGeo, blossomMat, treeCount);

    const sakuraShades = [0xf9a8d4, 0xfbcfe8, 0xf472b6, 0xfda4af, 0xfce7f3];
    for (let i = 0; i < treeCount; i++) {
      const tp = treePositions[i];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, tp.rot, 0);
      dummy.scale.set(tp.scale, tp.scale * (0.92 + tp.tint * 0.22), tp.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownMainInst.setMatrixAt(i, dummy.matrix);
      crownAInst.setMatrixAt(i, dummy.matrix);
      crownBInst.setMatrixAt(i, dummy.matrix);

      const cIdx = Math.floor(tp.tint * sakuraShades.length) % sakuraShades.length;
      colorTmp.setHex(sakuraShades[cIdx]);
      crownMainInst.setColorAt(i, colorTmp);
      colorTmp.setHex(sakuraShades[(cIdx + 1) % sakuraShades.length]);
      crownAInst.setColorAt(i, colorTmp);
      colorTmp.setHex(sakuraShades[(cIdx + 2) % sakuraShades.length]);
      crownBInst.setColorAt(i, colorTmp);
    }
    for (const inst of [trunkInst, crownMainInst, crownAInst, crownBInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      foliageToggleObjects.push(inst);
    }

    // Iconic Japanese Vermilion Torii Gates
    const vermilionMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.08 }),
    );
    const toriiCapMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.52, metalness: 0.2 }),
    );
    const toriiGoldMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.3, metalness: 0.75 }),
    );

    const buildToriiGate = (x: number, z: number, rotY: number, scale = 1.0) => {
      const torii = new THREE.Group();
      const baseY = terrainElevation(x, z, circuit);
      torii.position.set(x, baseY - 0.3, z);
      torii.rotation.y = rotY;
      torii.scale.setScalar(scale);

      const colGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.52, 9.6, 12));
      const plinthGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.76, 1.1, 10));
      for (const sx of [-3.6, 3.6]) {
        const col = new THREE.Mesh(colGeo, vermilionMat);
        col.position.set(sx, 4.8, 0);
        const plinth = new THREE.Mesh(plinthGeo, toriiCapMat);
        plinth.position.set(sx, 0.55, 0);
        torii.add(col, plinth);
      }

      // Lower nuki tie-beam
      const nuki = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.4, 0.65, 0.55)), vermilionMat);
      nuki.position.set(0, 7.6, 0);
      torii.add(nuki);

      // Upper kasagi curved lintel + dark slate cap
      const kasagi = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.8, 0.85, 0.88)), vermilionMat);
      kasagi.position.set(0, 9.55, 0);
      torii.add(kasagi);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.34, 0.98)), toriiCapMat);
      cap.position.set(0, 10.12, 0);
      torii.add(cap);

      // Upturned end-tips of kasagi
      for (const sx of [-5.85, 5.85]) {
        const tip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.72, 0.86)), vermilionMat);
        tip.position.set(sx, 9.85, 0);
        tip.rotation.z = sx > 0 ? 0.32 : -0.32;
        const tipCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.3, 0.94)), toriiCapMat);
        tipCap.position.set(sx, 10.32, 0);
        tipCap.rotation.z = sx > 0 ? 0.32 : -0.32;
        torii.add(tip, tipCap);
      }

      // Center vertical tablet (gakuzuka) with gold trim
      const plaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.65, 0.45)), toriiCapMat);
      plaque.position.set(0, 8.6, 0);
      const plaqueTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 1.2, 0.5)), toriiGoldMat);
      plaqueTrim.position.set(0, 8.6, 0);
      torii.add(plaque, plaqueTrim);

      group.add(torii);
    };

    // Place grand Torii gates flanking the paddock vista, T1 approach, and hillside overlook
    buildToriiGate(23, 86, -Math.PI * 0.42, 1.15);
    buildToriiGate(24, -185, -Math.PI * 0.48, 1.25);
    buildToriiGate(345, -135, Math.PI * 0.25, 1.3);

    // 3-Tier Traditional Japanese Pagoda overlooking the start straight & S-curves
    const pagoda = new THREE.Group();
    const pagX = 72;
    const pagZ = 112;
    pagoda.position.set(pagX, terrainElevation(pagX, pagZ, circuit) - 0.5, pagZ);
    const pagWallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 }));
    const pagRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x272a33, roughness: 0.65, metalness: 0.15 }));
    const pagBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12, 3.2, 12)), concreteMat);
    pagBase.position.y = 1.6;
    pagoda.add(pagBase);

    for (let tier = 0; tier < 3; tier++) {
      const w = 9.2 - tier * 1.8;
      const yBase = 3.2 + tier * 5.2;
      const story = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 3.6, w)), pagWallMat);
      story.position.y = yBase + 1.8;
      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.35, 0.55, w + 0.35)), vermilionMat);
      trim.position.y = yBase + 3.4;
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(w * 0.92, 2.3, 4)), pagRoofMat);
      roof.position.y = yBase + 4.45;
      roof.rotation.y = Math.PI / 4;
      pagoda.add(story, trim, roof);
    }
    const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.34, 5.2, 8)), toriiGoldMat);
    spire.position.y = 21.8;
    pagoda.add(spire);
    group.add(pagoda);

    // Majestic Distant Snow-Capped Mount Fuji on the Northern (-Z) Horizon Vista
    const fujiGroup = new THREE.Group();
    fujiGroup.position.set(-145, -12, -880);
    const fujiBaseMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x566480, roughness: 0.92, metalness: 0.0 }),
    );
    const fujiSnowMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75, metalness: 0.0 }),
    );
    const fujiCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(340, 215, 24, 1, false)), fujiBaseMat);
    fujiCone.position.y = 107;
    const fujiSnow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(132, 86, 24, 1, false)), fujiSnowMat);
    fujiSnow.position.y = 175;
    // Truncated volcanic summit crater feel via subtle scale
    fujiGroup.add(fujiCone, fujiSnow);
    group.add(fujiGroup);
  }
  // =========================================================================
  // BIOME B: RED-ROCK SUNSET DESERT (MIRAGE DUNES GP)
  // =========================================================================
  else if (biome === 'desert') {
    // 1. Sculpted Red-Rock Sandstone Mesas / Buttes ringing the circuit
    const mesaMatA = trackMat(new THREE.MeshStandardMaterial({ color: 0xb6552f, roughness: 0.9 }));
    const mesaMatB = trackMat(new THREE.MeshStandardMaterial({ color: 0xc96d3f, roughness: 0.88 }));
    const mesaCapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x993e22, roughness: 0.92 }));

    const mesaSpecs: Array<[number, number, number, number, number]> = [
      [-125, -420, 62, 54, 0.3],
      [95, -790, 96, 78, 0.8],
      [445, -690, 82, 68, 1.4],
      [685, -180, 88, 72, 2.1],
      [560, 395, 76, 62, 0.5],
      [-155, 215, 72, 58, 1.9],
      [185, 595, 86, 66, 1.1],
      [145, -165, 38, 34, 0.6], // Inner canyon butte landmark
      [-92, -65, 44, 38, 2.4],  // Visible right from start paddock!
      [125, 195, 46, 40, 1.2],
    ];
    for (let m = 0; m < mesaSpecs.length; m++) {
      const [mx, mz, rad, h, rot] = mesaSpecs[m];
      const mesa = new THREE.Group();
      mesa.position.set(mx, terrainElevation(mx, mz, circuit) - 4, mz);
      mesa.rotation.y = rot;

      const lower = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(rad * 0.72, rad, h * 0.68, 7)),
        m % 2 === 0 ? mesaMatA : mesaMatB,
      );
      lower.position.y = h * 0.34;
      const upper = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(rad * 0.56, rad * 0.66, h * 0.36, 7)),
        mesaCapMat,
      );
      upper.position.y = h * 0.82;
      mesa.add(lower, upper);
      group.add(mesa);
    }

    // 2. Instanced Desert Oasis Palm Trees + Saguaro Cacti
    const palmIndices: number[] = [];
    const cactusIndices: number[] = [];
    for (let i = 0; i < treeCount; i++) {
      if (i % 2 === 0) palmIndices.push(i);
      else cactusIndices.push(i);
    }

    // Palm Trees (tall slender trunk + 4 radiating arching palm fronds)
    const palmTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 6.8, 7));
    palmTrunkGeo.translate(0, 3.4, 0);
    const palmTrunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c5334, roughness: 0.92 }));

    const frondGeo = trackGeo(new THREE.ConeGeometry(2.9, 1.35, 6));
    frondGeo.scale(1.25, 0.55, 1.25);
    frondGeo.translate(0, 6.9, 0);
    const frondUpperGeo = trackGeo(new THREE.ConeGeometry(2.1, 1.25, 5));
    frondUpperGeo.scale(1.1, 0.65, 1.1);
    frondUpperGeo.translate(0, 7.6, 0);
    const frondMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));

    const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmIndices.length);
    const palmCrownInst = new THREE.InstancedMesh(frondGeo, frondMat, palmIndices.length);
    const palmTopInst = new THREE.InstancedMesh(frondUpperGeo, frondMat, palmIndices.length);

    for (let k = 0; k < palmIndices.length; k++) {
      const tp = treePositions[palmIndices[k]];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set((tp.tint - 0.5) * 0.14, tp.rot, (0.5 - tp.tint) * 0.12);
      dummy.scale.set(tp.scale, tp.scale * (0.95 + tp.tint * 0.25), tp.scale);
      dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(k, dummy.matrix);
      palmCrownInst.setMatrixAt(k, dummy.matrix);
      palmTopInst.setMatrixAt(k, dummy.matrix);

      colorTmp.setHSL(0.24 + tp.tint * 0.05, 0.42, 0.28 + tp.tint * 0.08);
      palmCrownInst.setColorAt(k, colorTmp);
      colorTmp.setHSL(0.24 + tp.tint * 0.05, 0.46, 0.34 + tp.tint * 0.08);
      palmTopInst.setColorAt(k, colorTmp);
    }
    for (const inst of [palmTrunkInst, palmCrownInst, palmTopInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      foliageToggleObjects.push(inst);
    }

    // Saguaro Cacti (main stem + twin classic upright arms)
    const cactusMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b6e3f, roughness: 0.85 }));
    const cactusBodyGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 4.4, 7));
    cactusBodyGeo.translate(0, 2.2, 0);
    const cactusArmLGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 1.85, 6));
    cactusArmLGeo.translate(-0.72, 2.85, 0);
    const cactusArmRGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 1.55, 6));
    cactusArmRGeo.translate(0.68, 2.35, 0);

    const cacBodyInst = new THREE.InstancedMesh(cactusBodyGeo, cactusMat, cactusIndices.length);
    const cacLInst = new THREE.InstancedMesh(cactusArmLGeo, cactusMat, cactusIndices.length);
    const cacRInst = new THREE.InstancedMesh(cactusArmRGeo, cactusMat, cactusIndices.length);

    for (let k = 0; k < cactusIndices.length; k++) {
      const tp = treePositions[cactusIndices[k]];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, tp.rot, 0);
      dummy.scale.setScalar(tp.scale * 0.92);
      dummy.updateMatrix();
      cacBodyInst.setMatrixAt(k, dummy.matrix);
      cacLInst.setMatrixAt(k, dummy.matrix);
      cacRInst.setMatrixAt(k, dummy.matrix);
    }
    for (const inst of [cacBodyInst, cacLInst, cacRInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      foliageToggleObjects.push(inst);
    }
  }
  // =========================================================================
  // BIOME C: ALPINE GLACIER SNOW CIRCUIT (STELVIO GLACIER GP)
  // =========================================================================
  else if (biome === 'alpine') {
    // 1. Towering Jagged Snow-Capped Glacial Mountain Peaks around Horizon
    const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5868, roughness: 0.9 }));
    const snowCapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f7fc, roughness: 0.72 }));

    const peakSpecs: Array<[number, number, number, number, number]> = [
      [-160, -680, 175, 190, 0.2],
      [110, -760, 210, 220, 1.1],
      [440, -640, 185, 195, 2.0],
      [680, -190, 190, 185, 0.7],
      [620, 340, 175, 175, 1.5],
      [210, 620, 185, 170, 2.6],
      [-210, 480, 170, 165, 0.9],
      [-260, -90, 165, 160, 1.8],
      [-115, 250, 95, 92, 0.4], // Close dramatic snowy ridge near start paddock
    ];
    for (const [px, pz, rad, h, rot] of peakSpecs) {
      const peak = new THREE.Group();
      peak.position.set(px, terrainElevation(px, pz, circuit) - 18, pz);
      peak.rotation.y = rot;

      const baseRock = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(rad, h, 7)), rockMat);
      baseRock.position.y = h * 0.5;
      const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(rad * 0.54, h * 0.54, 7)), snowCapMat);
      cap.position.y = h * 0.75;
      peak.add(baseRock, cap);
      group.add(peak);
    }

    // 2. Instanced Snow-Dusted Alpine Spruce Evergreens
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.42, 3.6, 7));
    trunkGeo.translate(0, 1.8, 0);
    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.92 }));

    const pineLowerGeo = trackGeo(new THREE.ConeGeometry(2.6, 6.4, 8));
    pineLowerGeo.translate(0, 5.5, 0);
    const snowUpperGeo = trackGeo(new THREE.ConeGeometry(1.95, 5.2, 8));
    snowUpperGeo.translate(0, 8.9, 0);

    const spruceMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }));
    const frostTipMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xeef6fc, roughness: 0.78 }));

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const spruceInst = new THREE.InstancedMesh(pineLowerGeo, spruceMat, treeCount);
    const snowTipInst = new THREE.InstancedMesh(snowUpperGeo, frostTipMat, treeCount);

    for (let i = 0; i < treeCount; i++) {
      const tp = treePositions[i];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, tp.rot, 0);
      dummy.scale.set(tp.scale, tp.scale * (0.95 + tp.tint * 0.25), tp.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      spruceInst.setMatrixAt(i, dummy.matrix);
      snowTipInst.setMatrixAt(i, dummy.matrix);

      colorTmp.setHSL(0.42 + tp.tint * 0.05, 0.28, 0.18 + tp.tint * 0.08);
      spruceInst.setColorAt(i, colorTmp);
    }
    for (const inst of [trunkInst, spruceInst, snowTipInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      foliageToggleObjects.push(inst);
    }

    // 3. Cozy Wooden Alpine Chalets with Pitched Snow Roofs & Warm Windows
    const timberMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b442a, roughness: 0.88 }));
    const glowWinMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
    );

    const buildChalet = (cx: number, cz: number, rotY: number) => {
      const chalet = new THREE.Group();
      chalet.position.set(cx, terrainElevation(cx, cz, circuit) - 0.3, cz);
      chalet.rotation.y = rotY;
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 4.6, 10.5)), timberMat);
      body.position.y = 2.3;
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.6, 3.6, 4)), snowCapMat);
      roof.position.y = 6.35;
      roof.rotation.y = Math.PI / 4;
      const winL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.32, 1.3, 1.8)), glowWinMat);
      winL.position.set(0, 2.5, -2.4);
      const winR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.32, 1.3, 1.8)), glowWinMat);
      winR.position.set(0, 2.5, 2.4);
      chalet.add(body, roof, winL, winR);
      group.add(chalet);
    };

    buildChalet(34, 96, -0.35);
    buildChalet(42, 145, -0.2);
    buildChalet(310, -185, 0.8);
  }
  // =========================================================================
  // BIOME D: CLASSIC MEDITERRANEAN & GREEN VALLEY PINE / CYPRESS FOREST
  // =========================================================================
  else {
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

      const hue = (biome === 'valley' ? 0.25 : 0.28) + tp.tint * 0.08;
      const sat = 0.32 + tp.tint * 0.14;
      const lit = 0.22 + tp.tint * 0.10;
      colorTmp.setHSL(hue, sat, lit);
      foliageLowInst.setColorAt(i, colorTmp);
      colorTmp.setHSL(hue, sat, lit + 0.05);
      foliageUpInst.setColorAt(i, colorTmp);
    }
    for (const inst of [trunkInst, foliageLowInst, foliageUpInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      foliageToggleObjects.push(inst);
    }
  }

  // 9. Pooled Zero-GC Ambient Biome Particles (Sakura Petals, Alpine Snowflakes, Desert Dust)
  const hasAmbientParticles = biome === 'sakura' || biome === 'alpine' || biome === 'desert';
  const ambientCount = biome === 'sakura' ? 320 : biome === 'alpine' ? 360 : biome === 'desert' ? 180 : 0;
  const ambientPos = new Float32Array(Math.max(1, ambientCount) * 3);
  const ambientLocal = new Float32Array(Math.max(1, ambientCount) * 3);
  const ambientPhase = new Float32Array(Math.max(1, ambientCount));

  for (let i = 0; i < ambientCount; i++) {
    ambientLocal[i * 3] = (Math.random() - 0.5) * 42;
    ambientLocal[i * 3 + 1] = Math.random() * 14;
    ambientLocal[i * 3 + 2] = (Math.random() - 0.5) * 42;
    ambientPhase[i] = Math.random() * Math.PI * 2;
  }

  const ambientGeo = trackGeo(new THREE.BufferGeometry());
  ambientGeo.setAttribute('position', new THREE.BufferAttribute(ambientPos, 3));
  const ambientMat = trackMat(
    new THREE.PointsMaterial({
      color: biome === 'sakura' ? 0xf9a8d4 : biome === 'alpine' ? 0xf8fafc : 0xfde68a,
      size: biome === 'sakura' ? 0.28 : biome === 'alpine' ? 0.24 : 0.22,
      transparent: true,
      opacity: biome === 'desert' ? 0.42 : 0.82,
      depthWrite: false,
    }),
  );
  const ambientPoints = new THREE.Points(ambientGeo, ambientMat);
  ambientPoints.frustumCulled = false;
  ambientPoints.visible = hasAmbientParticles;
  if (hasAmbientParticles) {
    group.add(ambientPoints);
  }

  // 10. Pooled Zero-GC Raindrop Streaks (LineSegments around camera)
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

  // 11. Pooled Zero-GC Rear-Tire Water Spray Rooster Tail (Wet Mode)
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
  let ambientClock = 0;

  const setWetMode = (wetMode: boolean) => {
    rainLines.visible = wetMode && particlesEnabled;
    sprayPoints.visible = wetMode && particlesEnabled;
    ambientPoints.visible = hasAmbientParticles && particlesEnabled;

    if (wetMode && wetReflectionsEnabled) {
      asphaltMat.roughness = 0.24;
      asphaltMat.roughnessMap = textures.asphaltWetRoughness;
      asphaltMat.clearcoat = 0.85;
      asphaltMat.clearcoatRoughness = 0.14;
      asphaltMat.color.setHex(0xbcc6d4);
    } else if (wetMode) {
      asphaltMat.roughness = 0.72;
      asphaltMat.roughnessMap = null;
      asphaltMat.clearcoat = 0.0;
      asphaltMat.color.setHex(0x9eaab8);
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

    for (const obj of foliageToggleObjects) {
      obj.visible = flags.roadDetailTrees;
    }
    asphaltMat.bumpScale = flags.roadDetailTrees ? 0.035 : 0.0;
    setWetMode(wetMode);
  };

  const updateWeatherVisuals = (
    wetMode: boolean,
    cameraPos: THREE.Vector3,
    bikeState: BikePhysicsState,
    dt: number,
  ) => {
    if (!particlesEnabled) return;

    // 1. Ambient Biome Particles (Sakura petals, Alpine snow, Desert dust) active in Dry & Wet!
    if (hasAmbientParticles && ambientCount > 0) {
      ambientClock += dt;
      const posAttrAmb = ambientGeo.attributes.position as THREE.BufferAttribute;
      const fallSpeed = biome === 'sakura' ? 1.55 : biome === 'alpine' ? 2.6 : 0.35;
      const windX = biome === 'sakura' ? 1.85 : biome === 'desert' ? 3.2 : 1.05;
      for (let i = 0; i < ambientCount; i++) {
        const ph = ambientPhase[i];
        let ax = ambientLocal[i * 3] + (windX + Math.sin(ambientClock * 1.6 + ph) * 0.9) * dt;
        let ay = ambientLocal[i * 3 + 1] - fallSpeed * dt;
        let az = ambientLocal[i * 3 + 2] + Math.cos(ambientClock * 1.3 + ph) * 0.85 * dt;

        if (ay < -1.8) {
          ay += 15;
          ax = (Math.random() - 0.5) * 42;
          az = (Math.random() - 0.5) * 42;
        }
        if (ax > 21) ax -= 42;
        if (ax < -21) ax += 42;
        if (az > 21) az -= 42;
        if (az < -21) az += 42;

        ambientLocal[i * 3] = ax;
        ambientLocal[i * 3 + 1] = ay;
        ambientLocal[i * 3 + 2] = az;

        ambientPos[i * 3] = cameraPos.x + ax;
        ambientPos[i * 3 + 1] = Math.max(0.15, cameraPos.y + ay - 3.5);
        ambientPos[i * 3 + 2] = cameraPos.z + az;
      }
      posAttrAmb.needsUpdate = true;
    }

    if (!wetMode) return;

    // 2. Falling Rain Streaks around camera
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

    // 3. Emit rear-tire water spray particles proportional to speed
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
