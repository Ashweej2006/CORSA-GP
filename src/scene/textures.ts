import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltWetRoughness: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  sakuraCurbMap: THREE.CanvasTexture;
  desertCurbMap: THREE.CanvasTexture;
  alpineCurbMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  sakuraGrassMap: THREE.CanvasTexture;
  desertSandMap: THREE.CanvasTexture;
  alpineSnowMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  startGridMap: THREE.CanvasTexture;
  brakeBoard200: THREE.CanvasTexture;
  brakeBoard100: THREE.CanvasTexture;
  brakeBoard50: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildCurbTexture(primaryHex: string, secondaryHex: string, anisotropy: number): THREE.CanvasTexture {
  const [cCanvas, cCtx] = makeCanvas(128, 256);
  cCtx.fillStyle = primaryHex;
  cCtx.fillRect(0, 0, 128, 128);
  cCtx.fillStyle = secondaryHex;
  cCtx.fillRect(0, 128, 128, 128);
  // Subtle rubber scuffing across curb edge
  cCtx.fillStyle = 'rgba(18, 18, 22, 0.16)';
  cCtx.fillRect(0, 0, 26, 256);
  return configureTex(cCanvas, anisotropy, true, 1, 1);
}

export function buildGantryBannerTexture(
  title: string,
  accentHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [gbCanvas, gbCtx] = makeCanvas(1024, 160);
  gbCtx.fillStyle = '#111318';
  gbCtx.fillRect(0, 0, 1024, 160);
  // Checkered left & right bands
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      gbCtx.fillStyle = (row + col) % 2 === 0 ? '#f4f4f5' : '#18181b';
      gbCtx.fillRect(col * 36, row * 40, 36, 40);
      gbCtx.fillRect(1024 - 144 + col * 36, row * 40, 36, 40);
    }
  }
  gbCtx.fillStyle = accentHex;
  gbCtx.fillRect(144, 0, 736, 14);
  gbCtx.fillRect(144, 146, 736, 14);
  gbCtx.fillStyle = '#f8fafc';
  gbCtx.font = 'bold 42px "Chakra Petch", sans-serif';
  gbCtx.textAlign = 'center';
  gbCtx.textBaseline = 'middle';
  gbCtx.fillText(title, 512, 82);
  const tex = new THREE.CanvasTexture(gbCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(anisotropy, 16));
  tex.needsUpdate = true;
  return tex;
}

function buildBrakeBoardTexture(meters: number, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);

  // Crisp motorsport white board with dark border
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);

  // Top racing red stripe
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(14, 14, 228, 38);

  // Distance bars (3 bars = 200m, 2 bars = 100m, 1 bar = 50m)
  const bars = meters >= 200 ? 3 : meters >= 100 ? 2 : 1;
  ctx.fillStyle = '#18181b';
  for (let i = 0; i < bars; i++) {
    ctx.fillRect(32 + i * 68, 210, 52, 20);
  }

  // Bold number
  ctx.fillStyle = '#09090b';
  ctx.font = 'bold 116px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(meters), 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));

  // 1. Asphalt Albedo + Bump + Wet Puddle Roughness
  const [aCanvas, aCtx] = makeCanvas(512, 512);
  aCtx.fillStyle = '#30343a';
  aCtx.fillRect(0, 0, 512, 512);

  // Subtle racing line rubber darken in center
  const rubberGrad = aCtx.createLinearGradient(0, 0, 512, 0);
  rubberGrad.addColorStop(0.0, 'rgba(18, 20, 24, 0.0)');
  rubberGrad.addColorStop(0.32, 'rgba(16, 18, 22, 0.25)');
  rubberGrad.addColorStop(0.5, 'rgba(14, 16, 20, 0.34)');
  rubberGrad.addColorStop(0.68, 'rgba(16, 18, 22, 0.25)');
  rubberGrad.addColorStop(1.0, 'rgba(18, 20, 24, 0.0)');
  aCtx.fillStyle = rubberGrad;
  aCtx.fillRect(0, 0, 512, 512);

  // Asphalt aggregate speckle
  const [bCanvas, bCtx] = makeCanvas(256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 9000; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + ((i * 13) % 41)) % 512;
    const shade = 34 + ((i * 29) % 34);
    aCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    aCtx.fillRect(x, y, 2, 2);

    if (i < 4500) {
      const bx = x >> 1;
      const by = y >> 1;
      const bv = 90 + ((i * 47) % 80);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(bx, by, 2, 2);
    }
  }

  // Crisp white track edge lines
  aCtx.fillStyle = '#e5e7eb';
  aCtx.fillRect(14, 0, 12, 512);
  aCtx.fillRect(486, 0, 12, 512);

  // Subtle longitudinal tarmac seams
  aCtx.fillStyle = 'rgba(20, 22, 26, 0.25)';
  aCtx.fillRect(170, 0, 2, 512);
  aCtx.fillRect(342, 0, 2, 512);

  // Wet puddle roughness map (dark = mirror wet puddles, mid-gray = damp asphalt)
  const [wCanvas, wCtx] = makeCanvas(256, 256);
  wCtx.fillStyle = '#5a5a5a';
  wCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 38; i++) {
    const px = ((i * 97) % 220) + 18;
    const py = ((i * 151) % 220) + 18;
    const rx = 18 + (i % 5) * 11;
    const ry = 36 + (i % 4) * 16;
    const g = wCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    g.addColorStop(0, 'rgba(18, 18, 18, 0.92)');
    g.addColorStop(0.65, 'rgba(34, 34, 34, 0.55)');
    g.addColorStop(1, 'rgba(90, 90, 90, 0)');
    wCtx.fillStyle = g;
    wCtx.beginPath();
    wCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    wCtx.fill();
  }

  const asphaltMap = configureTex(aCanvas, aniso, true, 1, 1);
  const asphaltBump = configureTex(bCanvas, aniso, false, 1, 1);
  const asphaltWetRoughness = configureTex(wCanvas, aniso, false, 1, 1);

  // 2. Biome Racing Curbs
  const curbMap = buildCurbTexture('#dc2626', '#f4f4f5', aniso);
  const sakuraCurbMap = buildCurbTexture('#e11d48', '#fff1f5', aniso);
  const desertCurbMap = buildCurbTexture('#d97706', '#fef3c7', aniso);
  const alpineCurbMap = buildCurbTexture('#0284c7', '#f8fafc', aniso);

  // 3. Grass & Biome Terrains
  const [gCanvas, gCtx] = makeCanvas(256, 256);
  gCtx.fillStyle = '#3c5a34';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const x = (i * 61) % 256;
    const y = (i * 139) % 256;
    const green = 74 + ((i * 23) % 36);
    gCtx.fillStyle = `rgb(${Math.round(green * 0.62)},${green},${Math.round(green * 0.52)})`;
    gCtx.fillRect(x, y, 3, 2);
  }
  const grassMap = configureTex(gCanvas, aniso, true, 65, 65);

  // 3b. Japanese Spring Sakura Turf (fresh spring green dusted with fallen pink petals!)
  const [sgCanvas, sgCtx] = makeCanvas(256, 256);
  sgCtx.fillStyle = '#47683c';
  sgCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 67) % 256;
    const y = (i * 149) % 256;
    const green = 86 + ((i * 29) % 34);
    sgCtx.fillStyle = `rgb(${Math.round(green * 0.64)},${green},${Math.round(green * 0.56)})`;
    sgCtx.fillRect(x, y, 3, 2);
  }
  // Scattered fallen pink sakura blossom petals on the meadow
  const petalPalette = ['#fbcfe8', '#f9a8d4', '#f472b6', '#fce7f3'];
  for (let i = 0; i < 420; i++) {
    const x = (i * 97 + ((i * 17) % 31)) % 256;
    const y = (i * 193 + ((i * 13) % 29)) % 256;
    sgCtx.fillStyle = petalPalette[i % petalPalette.length];
    sgCtx.fillRect(x, y, 3, 2);
  }
  const sakuraGrassMap = configureTex(sgCanvas, aniso, true, 65, 65);

  // 3c. Red-Rock Desert Sand (warm ochre & terracotta wind ripples)
  const [dsCanvas, dsCtx] = makeCanvas(256, 256);
  dsCtx.fillStyle = '#c8844c';
  dsCtx.fillRect(0, 0, 256, 256);
  // Subtle wind-swept sand dune ripples
  for (let y = 0; y < 256; y += 6) {
    dsCtx.fillStyle = y % 12 === 0 ? 'rgba(155, 76, 36, 0.22)' : 'rgba(242, 186, 128, 0.16)';
    dsCtx.fillRect(0, y, 256, 3);
  }
  for (let i = 0; i < 4800; i++) {
    const x = (i * 59) % 256;
    const y = (i * 163) % 256;
    const r = 176 + ((i * 29) % 44);
    const g = 108 + ((i * 19) % 36);
    const b = 58 + ((i * 13) % 28);
    dsCtx.fillStyle = `rgb(${r},${g},${b})`;
    dsCtx.fillRect(x, y, 3, 2);
  }
  const desertSandMap = configureTex(dsCanvas, aniso, true, 62, 62);

  // 3d. Alpine Glacier Snow (crisp snowpack with cool blue-gray frost & rocky flecks)
  const [asCanvas, asCtx] = makeCanvas(256, 256);
  asCtx.fillStyle = '#dce8f4';
  asCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 71) % 256;
    const y = (i * 157) % 256;
    const v = 205 + ((i * 23) % 46);
    asCtx.fillStyle = `rgb(${v - 8},${v - 2},${Math.min(255, v + 8)})`;
    asCtx.fillRect(x, y, 3, 3);
  }
  // Subtle exposed slate-granite snow ridges
  for (let i = 0; i < 240; i++) {
    const x = (i * 109) % 256;
    const y = (i * 211) % 256;
    asCtx.fillStyle = 'rgba(100, 118, 138, 0.35)';
    asCtx.fillRect(x, y, 4, 2);
  }
  const alpineSnowMap = configureTex(asCanvas, aniso, true, 62, 62);

  // 4. Gravel Trap
  const [grCanvas, grCtx] = makeCanvas(256, 256);
  grCtx.fillStyle = '#a89f91';
  grCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const x = (i * 83) % 256;
    const y = (i * 173) % 256;
    const v = 135 + ((i * 31) % 55);
    grCtx.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
    grCtx.fillRect(x, y, 2, 2);
  }
  const gravelMap = configureTex(grCanvas, aniso, true, 1, 1);

  // 5. Carbon Fiber Weave (cockpit, fenders, winglets)
  const [cbCanvas, cbCtx] = makeCanvas(64, 64);
  cbCtx.fillStyle = '#141518';
  cbCtx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cbCtx.fillStyle = alt ? '#23262c' : '#181a1f';
      cbCtx.fillRect(x, y, 6, 4);
      cbCtx.fillStyle = alt ? '#1a1c21' : '#2a2d35';
      cbCtx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonMap = configureTex(cbCanvas, aniso, true, 6, 6);

  // 6. Soft Radial Contact Shadow Disc
  const [shCanvas, shCtx] = makeCanvas(128, 128);
  const shGrad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  shGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 7. Default Start/Finish Gantry Banner
  const gantryBannerMap = buildGantryBannerTexture('CORSA GP  ·  AUTODROMO', '#dc2626', aniso);

  // 8. Start/Finish Checkered Tarmac Line
  const [sfCanvas, sfCtx] = makeCanvas(256, 64);
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      sfCtx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f4f4f5' : '#18181b';
      sfCtx.fillRect(x, y, sq, sq);
    }
  }
  const startGridMap = new THREE.CanvasTexture(sfCanvas);
  startGridMap.colorSpace = THREE.SRGBColorSpace;
  startGridMap.anisotropy = aniso;

  // 9. Braking Boards 200m / 100m / 50m
  const brakeBoard200 = buildBrakeBoardTexture(200, aniso);
  const brakeBoard100 = buildBrakeBoardTexture(100, aniso);
  const brakeBoard50 = buildBrakeBoardTexture(50, aniso);

  const all = [
    asphaltMap,
    asphaltBump,
    asphaltWetRoughness,
    curbMap,
    sakuraCurbMap,
    desertCurbMap,
    alpineCurbMap,
    grassMap,
    sakuraGrassMap,
    desertSandMap,
    alpineSnowMap,
    gravelMap,
    carbonMap,
    contactShadowMap,
    gantryBannerMap,
    startGridMap,
    brakeBoard200,
    brakeBoard100,
    brakeBoard50,
  ];

  return {
    asphaltMap,
    asphaltBump,
    asphaltWetRoughness,
    curbMap,
    sakuraCurbMap,
    desertCurbMap,
    alpineCurbMap,
    grassMap,
    sakuraGrassMap,
    desertSandMap,
    alpineSnowMap,
    gravelMap,
    carbonMap,
    contactShadowMap,
    gantryBannerMap,
    startGridMap,
    brakeBoard200,
    brakeBoard100,
    brakeBoard50,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
