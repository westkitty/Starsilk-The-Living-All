import * as THREE from 'three';
import { hash2D, valueNoise2D } from '../sim/prng';

export interface RingTextureSet {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  sectionMap: THREE.CanvasTexture;
}

export interface PlanetTextureSet {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  stormMap: THREE.CanvasTexture;
  cloudNormalMap: THREE.CanvasTexture;
  cirrusMap: THREE.CanvasTexture;
  cityLightsMap: THREE.CanvasTexture;
  /** City hub sites (canvas pixel coordinates), one per occupied bin: for per-city rendering. */
  citySites: CitySite[];
}

export interface MoonTextureSet {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

function fbm2D(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 131);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

function fbm3DApprox(nx: number, ny: number, nz: number, octaves: number, seed: number): number {
  // Triplanar-style blend so spherical maps have zero seam at u = 0 / 1
  const a = fbm2D(nx * 2.1 + nz * 1.3 + 5, ny * 2.1 + 5, octaves, seed);
  const b = fbm2D(nz * 2.1 - nx * 1.3 + 11, ny * 2.1 + 11, octaves, seed + 53);
  return (a + b) * 0.5;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function heightToNormalTexture(
  heightImg: ImageData,
  w: number,
  h: number,
  strength: number,
  wrapY: boolean,
): THREE.CanvasTexture {
  const [nrmC, nrmCtx] = makeCanvas(w, h);
  const nrmImg = nrmCtx.createImageData(w, h);
  const data = heightImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = wrapY ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return data[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 3x3 Sobel operator
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      nrmImg.data[idx] = Math.floor((nx * 0.5 + 0.5) * 255);
      nrmImg.data[idx + 1] = Math.floor((ny * 0.5 + 0.5) * 255);
      nrmImg.data[idx + 2] = Math.floor((nz * 0.5 + 0.5) * 255);
      nrmImg.data[idx + 3] = 255;
    }
  }

  nrmCtx.putImageData(nrmImg, 0, 0);
  const tex = new THREE.CanvasTexture(nrmC);
  tex.wrapS = THREE.RepeatWrapping;
  if (wrapY) tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function mixNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function createRingTextures(): RingTextureSet {
  const w = 1024;
  const h = 512;

  const [albC, albCtx] = makeCanvas(w, h);
  const [rghC, rghCtx] = makeCanvas(w, h);
  const [bmpC, bmpCtx] = makeCanvas(w, h);

  const albImg = albCtx.createImageData(w, h);
  const rghImg = rghCtx.createImageData(w, h);
  const bmpImg = bmpCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;

      // Fine anisotropic spin-striations + crystalline ice facets
      const striation = fbm2D(u * 3.5, v * 48.0, 4, 411);
      const crystalFacet = fbm2D(u * 20.0 + v * 6.0, v * 16.0 - u * 4.0, 3, 619);
      const verticalRib = Math.abs(Math.sin(u * Math.PI * 18.0 + striation * 1.1));
      const facetHighlight = crystalFacet > 0.58 ? (crystalFacet - 0.58) / 0.42 : 0;

      // Coagulated oxblood internal veins & razor-thin crystalline ice-fracture hairline cracks
      const veinNoise = Math.abs(fbm2D(u * 10.0, v * 12.0, 4, 907) - 0.5) * 2.0;
      const veinMask = veinNoise < 0.11 ? 1 - veinNoise / 0.11 : 0;
      const crackNoise = Math.abs(fbm2D(u * 18.0 + v * 5.0, v * 18.0 - u * 5.0, 4, 1307) - 0.5) * 2.0;
      const hairlineCrack = crackNoise < 0.038 ? 1 - crackNoise / 0.038 : 0;

      // Deep wine-crimson blood-ice (#4a050b .. #8a0c18) with zero white polka dots
      let r = 74 + striation * 68 + facetHighlight * 34;
      let g = 5 + striation * 8 + facetHighlight * 16;
      let b = 11 + striation * 12 + facetHighlight * 22;

      r *= 0.88 + verticalRib * 0.18;
      g *= 0.86 + verticalRib * 0.2;
      b *= 0.86 + verticalRib * 0.2;

      // Dark oxblood internal veins (#160205)
      r = r * (1 - veinMask * 0.72) + 22 * veinMask * 0.72;
      g = g * (1 - veinMask * 0.72) + 2 * veinMask * 0.72;
      b = b * (1 - veinMask * 0.72) + 5 * veinMask * 0.72;

      // Subtle translucent frost-red hairline ice cracks (#d82d3c)
      r = r * (1 - hairlineCrack * 0.75) + 216 * hairlineCrack * 0.75;
      g = g * (1 - hairlineCrack * 0.75) + 45 * hairlineCrack * 0.75;
      b = b * (1 - hairlineCrack * 0.75) + 60 * hairlineCrack * 0.75;

      const idx = (y * w + x) * 4;
      albImg.data[idx] = Math.max(0, Math.min(255, r));
      albImg.data[idx + 1] = Math.max(0, Math.min(255, g));
      albImg.data[idx + 2] = Math.max(0, Math.min(255, b));
      albImg.data[idx + 3] = 255;

      // Ultra-glossy ice (0.04..0.16) with frosted fracture lines (0.38..0.48)
      const roughVal = Math.floor(
        Math.min(1, 0.04 + striation * 0.12 + veinMask * 0.22 + hairlineCrack * 0.34) * 255,
      );
      rghImg.data[idx] = roughVal;
      rghImg.data[idx + 1] = roughVal;
      rghImg.data[idx + 2] = roughVal;
      rghImg.data[idx + 3] = 255;

      const bumpVal = Math.floor(
        Math.max(
          0,
          Math.min(
            1,
            0.5 + (crystalFacet - 0.5) * 0.45 + (striation - 0.5) * 0.35 - veinMask * 0.32 - hairlineCrack * 0.35,
          ),
        ) * 255,
      );
      bmpImg.data[idx] = bumpVal;
      bmpImg.data[idx + 1] = bumpVal;
      bmpImg.data[idx + 2] = bumpVal;
      bmpImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);

  // Sectional cutaway cap texture: frozen ruby outer glaze -> arterial ice-fracture mid-layer -> dark oxblood core
  const sSize = 256;
  const [secC, secCtx] = makeCanvas(sSize, sSize);
  const secImg = secCtx.createImageData(sSize, sSize);

  for (let y = 0; y < sSize; y++) {
    for (let x = 0; x < sSize; x++) {
      const dx = (x / sSize - 0.5) * 2;
      const dy = (y / sSize - 0.5) * 2;
      const rad = Math.hypot(dx, dy);
      const n = fbm2D((dx + 1) * 4.5, (dy + 1) * 4.5, 4, 3301);
      const turb = rad + (n - 0.5) * 0.2;

      let r = 52;
      let g = 8;
      let b = 12;

      if (turb < 0.36) {
        // Dense coagulated oxblood inner core
        r = 54 + n * 28;
        g = 7 + n * 8;
        b = 11 + n * 10;
      } else if (turb < 0.66) {
        // Arterial crystalline ice-fracture mid-layer with suspended ash
        const ash = n > 0.58 ? 1 : 0;
        r = ash ? 196 : 148 + n * 42;
        g = ash ? 176 : 20 + n * 16;
        b = ash ? 168 : 28 + n * 18;
      } else {
        // Glossy frozen ruby-crimson outer glaze
        r = 192 + n * 44;
        g = 24 + n * 24;
        b = 34 + n * 26;
      }

      const bubble = fbm2D((dx + 2) * 14, (dy + 2) * 14, 2, 5103);
      if (bubble > 0.78) {
        r *= 0.4;
        g *= 0.4;
        b *= 0.4;
      }

      const idx = (y * sSize + x) * 4;
      secImg.data[idx] = Math.min(255, r);
      secImg.data[idx + 1] = Math.min(255, g);
      secImg.data[idx + 2] = Math.min(255, b);
      secImg.data[idx + 3] = 255;
    }
  }
  secCtx.putImageData(secImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albC);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bmpC);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(bmpImg, w, h, 3.0, true);

  const sectionMap = new THREE.CanvasTexture(secC);
  sectionMap.colorSpace = THREE.SRGBColorSpace;

  return { albedoMap, roughnessMap, bumpMap, normalMap, sectionMap };
}

export interface CitySite {
  x: number;
  y: number;
  density: number;
  coastal: boolean;
}

const CITY_BIN = 18;

export function createPlanetTextures(): PlanetTextureSet {
  const w = 2048;
  const h = 1024;

  const [albC, albCtx] = makeCanvas(w, h);
  const [rghC, rghCtx] = makeCanvas(w, h);
  const [bmpC, bmpCtx] = makeCanvas(w, h);
  const [stmC, stmCtx] = makeCanvas(w, h);
  const [, cldHCtx] = makeCanvas(w, h);
  const [cirC, cirCtx] = makeCanvas(w, h);
  const [ctyC, ctyCtx] = makeCanvas(w, h);

  const albImg = albCtx.createImageData(w, h);
  const rghImg = rghCtx.createImageData(w, h);
  const bmpImg = bmpCtx.createImageData(w, h);
  const stmImg = stmCtx.createImageData(w, h);
  const cldHImg = cldHCtx.createImageData(w, h);
  const cirImg = cirCtx.createImageData(w, h);
  const ctyImg = ctyCtx.createImageData(w, h);

  const cityBins = new Map<number, CitySite>();
  // 4 explicit spiraling cyclonic hurricanes/typhoons
  const cyclones = [
    { u: 0.18, v: 0.36, r: 0.085, spin: 1 },
    { u: 0.44, v: 0.64, r: 0.095, spin: -1 },
    { u: 0.72, v: 0.32, r: 0.08, spin: 1 },
    { u: 0.88, v: 0.61, r: 0.075, spin: -1 },
  ];

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = (v - 0.5) * Math.PI; // -pi/2 .. pi/2
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const lon = u * Math.PI * 2;
      const nx = Math.cos(lon) * cosLat;
      const ny = sinLat;
      const nz = Math.sin(lon) * cosLat;

      // Continental elevation + fine ridge detail
      const baseCont = fbm3DApprox(nx, ny, nz, 5, 701);
      const detail = fbm3DApprox(nx * 3.1, ny * 3.1, nz * 3.1, 3, 1201);
      const elev = baseCont * 0.82 + detail * 0.18;

      // Polar ice cap boundary with noisy coastline
      const iceBoundary = 1.15 + (detail - 0.5) * 0.22;
      const isPolarIce = Math.abs(lat) > iceBoundary;

      // Gorevault extraction caldera scar near equator beneath Ringthroat (u = 0.5, v = 0.5)
      const du = Math.min(Math.abs(u - 0.5), 1 - Math.abs(u - 0.5));
      const dv = Math.abs(v - 0.5);
      const calderaDist = Math.hypot(du * 2.0, dv * 1.4);
      const calderaMask = calderaDist < 0.068 ? 1 - calderaDist / 0.068 : 0;

      // Smooth NASA-grade ocean -> coast -> forest/arid -> granite -> snow -> polar sea-ice transitions
      const depthT = Math.max(0, Math.min(1, elev / 0.48));
      const shelf = Math.pow(depthT, 2.5);
      const oceanR = 4 + shelf * 16;
      const oceanG = 16 + shelf * 56;
      const oceanB = 36 + shelf * 71;
      const oceanRough = 0.13;
      const oceanBump = 0.4;

      const landT = Math.max(0, Math.min(1, (elev - 0.47) / 0.53));
      const moisture = fbm3DApprox(nx * 1.6 + 2.5, ny * 1.6, nz * 1.6, 3, 2111);
      const vegT = smoothstep01(0.36, 0.58, moisture);

      // Arid earth/umber (#5e4d36) <-> dark terrestrial forest (#16331e .. #244726)
      const aridR = 94 + detail * 22;
      const aridG = 77 + detail * 18;
      const aridB = 54 + detail * 14;
      const forestR = 22 + detail * 16;
      const forestG = 51 + detail * 24 + moisture * 10;
      const forestB = 30 + detail * 14;

      let landR = mixNum(aridR, forestR, vegT);
      let landG = mixNum(aridG, forestG, vegT);
      let landB = mixNum(aridB, forestB, vegT);

      // Smoothly blend into dark granite mountains (#484644) and snow-dusted peaks (#ccd4dc)
      const mtnT = smoothstep01(0.38, 0.58, landT);
      landR = mixNum(landR, 72 + detail * 24, mtnT);
      landG = mixNum(landG, 70 + detail * 22, mtnT);
      landB = mixNum(landB, 68 + detail * 20, mtnT);

      const snowT = smoothstep01(0.62, 0.78, landT);
      landR = mixNum(landR, 204 + detail * 26, snowT);
      landG = mixNum(landG, 212 + detail * 24, snowT);
      landB = mixNum(landB, 220 + detail * 22, snowT);

      const landRough = mixNum(0.88, 0.68, snowT);
      const coastT = smoothstep01(0.47, 0.495, elev);

      let r = mixNum(oceanR, landR, coastT);
      let g = mixNum(oceanG, landG, coastT);
      let b = mixNum(oceanB, landB, coastT);
      let rough = mixNum(oceanRough, landRough, coastT);
      let bump = mixNum(oceanBump, elev, coastT);

      // Smoothly blended polar sea-ice (zero harsh black outline)
      const iceT = smoothstep01(1.1, 1.24, Math.abs(lat) + (detail - 0.5) * 0.22);
      r = mixNum(r, 210 + detail * 26, iceT);
      g = mixNum(g, 220 + detail * 22, iceT);
      b = mixNum(b, 232 + detail * 18, iceT);
      rough = mixNum(rough, 0.54, iceT);
      bump = mixNum(bump, 0.6 + detail * 0.16, iceT);

      // Gorevault industrial extraction scar
      if (calderaMask > 0) {
        r = r * (1 - calderaMask) + 128 * calderaMask;
        g = g * (1 - calderaMask) + 26 * calderaMask;
        b = b * (1 - calderaMask) + 22 * calderaMask;
        rough = rough * (1 - calderaMask) + 0.58 * calderaMask;
        bump = Math.max(0, bump - calderaMask * 0.35);
      }

      const idx = (y * w + x) * 4;
      albImg.data[idx] = Math.min(255, r);
      albImg.data[idx + 1] = Math.min(255, g);
      albImg.data[idx + 2] = Math.min(255, b);
      albImg.data[idx + 3] = 255;

      const roughByte = Math.floor(Math.max(0, Math.min(1, rough)) * 255);
      rghImg.data[idx] = roughByte;
      rghImg.data[idx + 1] = roughByte;
      rghImg.data[idx + 2] = roughByte;
      rghImg.data[idx + 3] = 255;

      const bumpByte = Math.floor(Math.max(0, Math.min(1, bump)) * 255);
      bmpImg.data[idx] = bumpByte;
      bmpImg.data[idx + 1] = bumpByte;
      bmpImg.data[idx + 2] = bumpByte;
      bmpImg.data[idx + 3] = 255;

      // Domain-warped planetary weather: ITCZ storm band, mid-latitude fronts, & 4 spiraling cyclones
      const warpX = fbm3DApprox(nx * 2.4, ny * 2.4, nz * 2.4, 3, 1409) - 0.5;
      const warpZ = fbm3DApprox(nx * 2.4 + 4.1, ny * 2.4, nz * 2.4, 3, 1609) - 0.5;
      const baseCloud = fbm3DApprox(
        nx * 2.6 + warpX * 1.1 + Math.sin(lat * 4.5) * 0.42,
        ny * 3.8,
        nz * 2.6 + warpZ * 1.1 + Math.cos(lat * 4.5) * 0.42,
        5,
        1909,
      );
      const itczBoost = Math.exp(-lat * lat * 12.0) * 0.12;
      const midLatBoost = Math.exp(-Math.pow((Math.abs(lat) - 0.68) * 3.5, 2.0)) * 0.08;
      let stormDensity = baseCloud + itczBoost + midLatBoost;

      for (const cyc of cyclones) {
        let du = u - cyc.u;
        if (du > 0.5) du -= 1;
        if (du < -0.5) du += 1;
        const dv = (v - cyc.v) * 0.65;
        const dist = Math.hypot(du, dv);
        if (dist < cyc.r) {
          const normD = dist / cyc.r;
          const angle = Math.atan2(dv, du) + cyc.spin * (1.0 - normD) * 7.5;
          const spiral = 0.5 + 0.5 * Math.sin(angle * 3.0 + warpX * 2.5);
          const eye = normD < 0.14 ? (0.14 - normD) / 0.14 : 0;
          const envelope = (1 - normD) * (1 - normD * 0.4);
          stormDensity = Math.max(stormDensity, 0.52 + envelope * (0.28 + spiral * 0.22) - eye * 0.45);
        }
      }

      const cloudVal = Math.max(0, Math.min(1, (stormDensity - 0.48) / 0.44));
      const cloudAlpha = Math.floor(Math.pow(cloudVal, 1.15) * 245);
      stmImg.data[idx] = 242;
      stmImg.data[idx + 1] = 246;
      stmImg.data[idx + 2] = 254;
      stmImg.data[idx + 3] = cloudAlpha;

      const cldHByte = Math.floor(cloudVal * 255);
      cldHImg.data[idx] = cldHByte;
      cldHImg.data[idx + 1] = cldHByte;
      cldHImg.data[idx + 2] = cldHByte;
      cldHImg.data[idx + 3] = 255;

      // High-altitude wispy cirrus anvil streaks
      const cirrusNoise = fbm3DApprox(
        nx * 4.2 + warpX * 1.8,
        ny * 6.5,
        nz * 4.2 + warpZ * 1.8,
        4,
        3109,
      );
      const cirrusAlpha = cirrusNoise > 0.56 ? Math.floor(((cirrusNoise - 0.56) / 0.34) * 145) : 0;
      cirImg.data[idx] = 236;
      cirImg.data[idx + 1] = 242;
      cirImg.data[idx + 2] = 255;
      cirImg.data[idx + 3] = Math.min(165, cirrusAlpha);

      // Night-side city lights (strictly on non-polar land & coastlines, outside caldera)
      let cityR = 0;
      let cityG = 0;
      let cityB = 0;
      let cityTier = 0;

      if (!isPolarIce && elev >= 0.478 && elev < 0.72 && Math.abs(lat) < 1.05 && calderaMask < 0.2) {
        const cluster = fbm3DApprox(nx * 7.5, ny * 7.5, nz * 7.5, 3, 4409);
        const fineNode = hash2D(x, y, 8821);
        const coastalBonus = elev < 0.53 ? 0.08 : 0.0;
        const density = cluster + coastalBonus;

        if (density > 0.62) {
          const key = Math.floor(y / CITY_BIN) * 1000 + Math.floor(x / CITY_BIN);
          const prev = cityBins.get(key);
          if (!prev || density > prev.density) cityBins.set(key, { x, y, density, coastal: elev < 0.53 });
        }
        if (density > 0.62 && fineNode > 0.52) {
          // Bright amber/gold city hub
          const intensity = Math.min(1, (density - 0.62) * 3.4 + 0.35);
          cityR = Math.floor(255 * intensity);
          cityG = Math.floor((185 + fineNode * 45) * intensity);
          cityB = Math.floor((95 + fineNode * 35) * intensity);
          // Regional survival threshold encoded in alpha (0.04..0.98)
          const regionTier = fbm3DApprox(nx * 1.4 + 9, ny * 1.4, nz * 1.4, 2, 7717);
          cityTier = Math.floor((0.04 + regionTier * 0.94) * 255);
        } else if (density > 0.56 && fineNode > 0.76) {
          // Faint suburban / transit filament
          cityR = 195;
          cityG = 135;
          cityB = 65;
          const regionTier = fbm3DApprox(nx * 1.4 + 9, ny * 1.4, nz * 1.4, 2, 7717);
          cityTier = Math.floor((0.04 + regionTier * 0.94) * 255);
        }
      }

      ctyImg.data[idx] = cityR;
      ctyImg.data[idx + 1] = cityG;
      ctyImg.data[idx + 2] = cityB;
      ctyImg.data[idx + 3] = cityTier;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);
  stmCtx.putImageData(stmImg, 0, 0);
  cldHCtx.putImageData(cldHImg, 0, 0);
  cirCtx.putImageData(cirImg, 0, 0);
  ctyCtx.putImageData(ctyImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albC);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bmpC);
  bumpMap.wrapS = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(bmpImg, w, h, 2.2, false);

  const stormMap = new THREE.CanvasTexture(stmC);
  stormMap.wrapS = THREE.RepeatWrapping;

  const cloudNormalMap = heightToNormalTexture(cldHImg, w, h, 3.0, false);

  const cirrusMap = new THREE.CanvasTexture(cirC);
  cirrusMap.wrapS = THREE.RepeatWrapping;

  const cityLightsMap = new THREE.CanvasTexture(ctyC);
  cityLightsMap.wrapS = THREE.RepeatWrapping;

  return {
    albedoMap,
    roughnessMap,
    bumpMap,
    normalMap,
    stormMap,
    cloudNormalMap,
    cirrusMap,
    cityLightsMap,
    citySites: [...cityBins.values()].sort((a, b) => a.y * w + a.x - (b.y * w + b.x)),
  };
}

export function createMoonTextures(): MoonTextureSet {
  const w = 512;
  const h = 256;
  const [albC, albCtx] = makeCanvas(w, h);
  const [bmpC, bmpCtx] = makeCanvas(w, h);

  const albImg = albCtx.createImageData(w, h);
  const bmpImg = bmpCtx.createImageData(w, h);

  // Deterministic crater centers
  const craters: { u: number; v: number; r: number }[] = [];
  for (let i = 0; i < 42; i++) {
    craters.push({
      u: hash2D(i, 1, 919),
      v: 0.12 + hash2D(i, 2, 919) * 0.76,
      r: 0.015 + hash2D(i, 3, 919) * 0.045,
    });
  }

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = (v - 0.5) * Math.PI;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const lon = u * Math.PI * 2;
      const nx = Math.cos(lon) * Math.cos(lat);
      const ny = Math.sin(lat);
      const nz = Math.sin(lon) * Math.cos(lat);

      const maria = fbm3DApprox(nx * 1.5, ny * 1.5, nz * 1.5, 4, 613);
      let shade = 128 + maria * 72;
      let bump = 0.5 + (maria - 0.5) * 0.3;

      for (const c of craters) {
        const du = Math.min(Math.abs(u - c.u), 1 - Math.abs(u - c.u));
        const dv = v - c.v;
        const d = Math.hypot(du, dv) / c.r;
        if (d < 1.2) {
          if (d < 0.85) {
            shade -= (1 - d / 0.85) * 28;
            bump -= (1 - d / 0.85) * 0.35;
          } else {
            shade += 22;
            bump += 0.22;
          }
        }
      }

      const idx = (y * w + x) * 4;
      const val = Math.max(40, Math.min(235, shade));
      albImg.data[idx] = val;
      albImg.data[idx + 1] = val * 0.99;
      albImg.data[idx + 2] = val * 0.96;
      albImg.data[idx + 3] = 255;

      const bByte = Math.floor(Math.max(0, Math.min(1, bump)) * 255);
      bmpImg.data[idx] = bByte;
      bmpImg.data[idx + 1] = bByte;
      bmpImg.data[idx + 2] = bByte;
      bmpImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albC);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bmpC);
  bumpMap.wrapS = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(bmpImg, w, h, 2.8, false);

  return { albedoMap, bumpMap, normalMap };
}

export function createStarGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
  grad.addColorStop(0, 'rgba(255, 252, 240, 1)');
  grad.addColorStop(0.18, 'rgba(255, 232, 185, 0.85)');
  grad.addColorStop(0.45, 'rgba(255, 195, 120, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 220, 210, 0.65)');
  grad.addColorStop(0.7, 'rgba(180, 70, 75, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNebulaBackdropTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [canvas, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = (v - 0.5) * Math.PI;
    // Tilted galactic plane
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const lon = u * Math.PI * 2;
      const nx = Math.cos(lon) * Math.cos(lat);
      const ny = Math.sin(lat);
      const nz = Math.sin(lon) * Math.cos(lat);

      const planeDist = Math.abs(ny * 0.85 + nx * 0.35 - nz * 0.25);
      const band = Math.exp(-planeDist * planeDist * 14.0);
      const dust = fbm3DApprox(nx * 2.4, ny * 2.4, nz * 2.4, 4, 9103);
      const rift = fbm3DApprox(nx * 5.2 + 3, ny * 5.2, nz * 5.2, 3, 4519);

      const glow = band * Math.max(0, dust - 0.35) * (1.0 - Math.max(0, rift - 0.52) * 1.4);
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.min(255, 3 + glow * 34);
      img.data[idx + 1] = Math.min(255, 5 + glow * 44);
      img.data[idx + 2] = Math.min(255, 11 + glow * 68);
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
