import * as THREE from 'three';

/**
 * Starsilk — the azure barcode ribbon (canon visual contract, reference video 2026-04-10).
 *
 * Look: a long, narrow, flat ribbon that twists along its length, covered in a dense,
 * irregular barcode of transverse stripes (bright azure-cyan, mid azure, deep cobalt)
 * with faint longitudinal threads and slightly brighter edges. Crisp, lightly translucent,
 * no heavy glow. The barcode belongs to the ribbon's material, so it travels with it.
 * Strands often travel as braids of 2–3 ribbons winding slowly around each other, and
 * range from soft low-contrast bands to crisp bright bars with near-transparent gaps.
 *
 * Motion law: every strand always drifts toward the centre of the NEAREST star — lazily
 * (≈ STARSILK_DRIFT.crossingSeconds from its spawn shell to the photosphere). Far out it
 * winds in big S-curves; nearing the star it straightens and slides into the photosphere,
 * where it is consumed. A new strand materialises at the outer shell, so the flow never
 * stops. Strands spawn inside their star's own region (< 45 % of the distance to any other
 * star) and move strictly radially inward, so the nearest star can never change.
 *
 * Everything is a pure function of (time, seed): deterministic, scrubbable, replayable.
 */

export const STARSILK_DRIFT = {
  /** Seconds for a strand's head to travel from its spawn shell to the photosphere. */
  crossingSeconds: 38,
  strandsPerStar: 3,
  segments: 168,
  /** Fraction of the distance to the nearest neighbouring star that a spawn shell may reach. */
  neighborFraction: 0.45,
};

export const STARSILK_COLORS = {
  brightCyan: new THREE.Color('#7bf4ff'),
  azure: new THREE.Color('#00a8ff'),
  deepCobalt: new THREE.Color('#063b7a'),
};

export interface StrandSpec {
  seed: number;
  spawnRadius: number;
  innerRadius: number;
  length: number;
  width: number;
  speed: number;
  period: number;
  phaseOffset: number;
  dir: THREE.Vector3;
  e1: THREE.Vector3;
  e2: THREE.Vector3;
  spiral: number;
  meanderAmp: number;
  meanderWaves: number;
  writhe: number;
  twistTurns: number;
  /** Number of ribbons braided together in this strand (1–3). */
  bundle: number;
  braidRadius: number;
  braidTurns: number;
  /** 0 = soft, low-contrast barcode … 1 = crisp high-contrast bars with clear gaps. */
  contrast: number;
}

function rand(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Spawn-shell radius: generous around lone stars, kept inside the star's own region otherwise. */
export function starsilkSpawnRadius(starRadius: number, nearestNeighborDistance = Infinity): number {
  const preferred = Math.max(starRadius * 4.2, starRadius + 24);
  const limit = nearestNeighborDistance * STARSILK_DRIFT.neighborFraction;
  return Math.max(starRadius * 1.6, Math.min(preferred, limit));
}

export function createStrandSpecs(starRadius: number, seed: number, nearestNeighborDistance = Infinity): StrandSpec[] {
  const R0 = starsilkSpawnRadius(starRadius, nearestNeighborDistance);
  const inner = starRadius * 0.94;
  const n = STARSILK_DRIFT.strandsPerStar;
  const specs: StrandSpec[] = [];
  for (let i = 0; i < n; i++) {
    const r = rand(seed * 977 + i * 131 + 7);
    // Spawn directions spread around the star, biased toward the ecliptic.
    const az = ((i + r() * 0.6) / n) * Math.PI * 2 + seed * 0.37;
    const el = (r() - 0.5) * 0.9;
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    const helper = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const e1 = new THREE.Vector3().crossVectors(dir, helper).normalize();
    const e2 = new THREE.Vector3().crossVectors(dir, e1).normalize();
    const length = R0 * (1.05 + r() * 0.35);
    const speed = (R0 - inner) / (STARSILK_DRIFT.crossingSeconds * (0.9 + r() * 0.25));
    const period = (R0 - inner + length) / speed;
    specs.push({
      seed: seed * 31 + i,
      spawnRadius: R0,
      innerRadius: inner,
      length,
      width: Math.max(0.35, R0 * 0.026),
      speed,
      period,
      phaseOffset: (i / n) * period + r() * period * 0.15,
      dir,
      e1,
      e2,
      spiral: (r() - 0.5) * 1.6,
      meanderAmp: 0.1 + r() * 0.06,
      meanderWaves: 1.4 + r() * 0.9,
      writhe: 0.18 + r() * 0.12,
      twistTurns: 0.6 + r() * 0.9,
      bundle: i === 0 ? 3 : i === 1 ? 2 : 1 + Math.floor(r() * 2.99),
      braidRadius: Math.max(0.35, R0 * 0.026) * (1.1 + r() * 0.5),
      braidTurns: 1.2 + r() * 1.4,
      contrast: r(),
    });
  }
  return specs;
}

/** Head distance from the star centre at `time` (decreases monotonically within a cycle). */
export function strandHeadRadius(spec: StrandSpec, time: number): number {
  const age = (((time + spec.phaseOffset) % spec.period) + spec.period) % spec.period;
  return spec.spawnRadius - spec.speed * age;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/**
 * Centre-line point of a strand at material arc-length `s` (0 = head … length = tail),
 * in star-local coordinates. Also returns the radial distance and visibility weight.
 */
export function strandPoint(spec: StrandSpec, s: number, time: number, out: THREE.Vector3): { r: number; vis: number } {
  const head = strandHeadRadius(spec, time);
  const r = head + s;
  const R0 = spec.spawnRadius;
  const k = Math.min(1, Math.max(0, r / R0));
  // Lazy spiral as it falls: azimuth turns more the deeper it goes.
  const spiralAngle = spec.spiral * (1 - k);
  tmpA.copy(spec.dir).applyAxisAngle(spec.e2, spiralAngle * 0.35).applyAxisAngle(new THREE.Vector3(0, 1, 0), spiralAngle);
  // Big S-curves far out, straightening near the star.
  const amp = R0 * spec.meanderAmp * Math.pow(k, 1.25);
  const kw = (Math.PI * 2 * spec.meanderWaves) / spec.length;
  const o1 = Math.sin(kw * s - time * spec.writhe + spec.seed) * amp;
  const o2 = Math.sin(kw * 0.63 * s + time * spec.writhe * 0.7 + spec.seed * 1.7) * amp * 0.55;
  out.copy(tmpA).multiplyScalar(Math.max(r, 0)).addScaledVector(spec.e1, o1).addScaledVector(spec.e2, o2);
  // Visible between the photosphere (consumed) and the spawn shell (materialising).
  const absorb = THREE.MathUtils.smoothstep(r, spec.innerRadius, spec.innerRadius + spec.width * 6);
  const emerge = 1 - THREE.MathUtils.smoothstep(r, R0 * 0.82, R0);
  return { r, vis: absorb * emerge };
}

const STARSILK_VERT = /* glsl */ `
  attribute float aVis;
  attribute float aStyle;
  varying vec2 vUv;
  varying float vVis;
  varying float vStyle;
  void main() {
    vUv = uv;
    vVis = aVis;
    vStyle = aStyle;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STARSILK_FRAG = /* glsl */ `
  uniform float uWithdraw;
  uniform vec3 uBright;
  uniform vec3 uAzure;
  uniform vec3 uCobalt;
  uniform float uSeed;
  varying vec2 vUv;
  varying float vVis;
  varying float vStyle;

  float h1(float n) { return fract(sin(mod(n, 1024.0) * 12.9898 + uSeed * 78.233) * 43758.5453); }

  // A barcode lane: cells of varying width, each a bar of random thickness.
  float bars(float x, float scale, float fill, float salt) {
    float c = floor(x * scale);
    float f = fract(x * scale);
    float w = mix(0.12, 0.85, h1(c + salt));
    float on = step(1.0 - fill, h1(c * 1.37 + salt * 3.1));
    return on * step(f, w);
  }

  void main() {
    if (!(vVis >= 0.01)) discard;
    float x = vUv.x;
    // Layered irregular transverse stripes (material-fixed: they travel with the ribbon).
    float coarse = bars(x, 0.55, 0.55, 1.0);
    float mid = bars(x, 1.6, 0.5, 11.0);
    float fine = bars(x, 4.3, 0.45, 23.0);
    float hair = bars(x, 11.0, 0.35, 37.0);

    float bar = clamp(max(max(coarse, mid * 0.9), max(fine, hair * 0.8)), 0.0, 1.0);
    vec3 col = uCobalt;
    col = mix(col, uAzure, clamp(coarse * 0.75 + mid * 0.55, 0.0, 1.0));
    col = mix(col, uBright, clamp(fine * 0.7 + hair * 0.45, 0.0, 1.0) * (0.55 + 0.45 * coarse));

    // Faint longitudinal threads and slightly brighter edges.
    float y = vUv.y;
    float threads = (1.0 - smoothstep(0.0, 0.035, abs(y - 0.33))) + (1.0 - smoothstep(0.0, 0.035, abs(y - 0.67)));
    float edge = smoothstep(0.38, 0.5, abs(y - 0.5));
    col += uBright * (threads * 0.18 + edge * 0.22);

    // Contrast style: soft bands keep a cobalt body; crisp ribbons open clear gaps between bars.
    float gapAlpha = mix(0.62, 0.1, vStyle);
    float density = mix(gapAlpha, 1.0, bar);
    col = mix(col, mix(col, uBright, 0.35), vStyle * bar * 0.6);
    float alpha = vVis * density * (0.94 - 0.12 * (1.0 - edge)) * (1.0 - uWithdraw);
    // Guard against any non-finite intermediate (bloom would smear it into blocks).
    if (!(alpha >= 0.02)) discard;
    gl_FragColor = vec4(clamp(col * 1.18, 0.0, 4.0), clamp(alpha, 0.0, 1.0));
  }
`;

export interface StarsilkRibbonRig {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  setWithdrawn(withdraw01: number): void;
  /** Distance to the nearest other star (keeps strands inside this star's region). */
  setNearestNeighborDistance(distance: number): void;
  update(time: number, starCenter: THREE.Vector3): void;
  /** Head radius of each strand (for tests/telemetry). */
  getHeadRadii(time: number): number[];
  dispose(): void;
}

export function createStarsilkRibbon(starRadius: number, seed = 1, nearestNeighborDistance = Infinity): StarsilkRibbonRig {
  const group = new THREE.Group();
  group.name = 'STARSILK_AZURE_RIBBON';
  let specs = createStrandSpecs(starRadius, seed, nearestNeighborDistance);

  const segs = STARSILK_DRIFT.segments;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uWithdraw: { value: 0 },
      uBright: { value: STARSILK_COLORS.brightCyan.clone() },
      uAzure: { value: STARSILK_COLORS.azure.clone() },
      uCobalt: { value: STARSILK_COLORS.deepCobalt.clone() },
      uSeed: { value: (seed % 97) * 0.173 },
    },
    vertexShader: STARSILK_VERT,
    fragmentShader: STARSILK_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  interface StrandMesh {
    mesh: THREE.Mesh;
    pos: Float32Array;
    vis: Float32Array;
  }
  const strands: StrandMesh[] = [];
  const verts = (segs + 1) * 2;
  const buildMeshes = () => {
    strands.forEach((st) => {
      group.remove(st.mesh);
      st.mesh.geometry.dispose();
    });
    strands.length = 0;
    for (const spec of specs) {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(verts * 3 * spec.bundle);
      const vis = new Float32Array(verts * spec.bundle);
      const uv = new Float32Array(verts * 2 * spec.bundle);
      const style = new Float32Array(verts * spec.bundle);
      const idx: number[] = [];
      const stripeUnit = spec.width * 0.9;
      for (let b = 0; b < spec.bundle; b++) {
        const base = b * verts;
        // Each braided ribbon gets its own barcode offset and a related contrast style.
        const uOff = b * 37.3;
        const sty = Math.min(1, Math.max(0, spec.contrast + (b - 1) * 0.28));
        for (let i = 0; i <= segs; i++) {
          const sArc = (i / segs) * spec.length;
          const v = base + i * 2;
          uv[v * 2] = sArc / stripeUnit + uOff;
          uv[v * 2 + 1] = 0;
          uv[v * 2 + 2] = sArc / stripeUnit + uOff;
          uv[v * 2 + 3] = 1;
          style[v] = sty;
          style[v + 1] = sty;
          if (i < segs) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aVis', new THREE.BufferAttribute(vis, 1));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('aStyle', new THREE.BufferAttribute(style, 1));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      group.add(mesh);
      strands.push({ mesh, pos, vis });
    }
  };
  buildMeshes();

  const p = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const side = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const centre = new THREE.Vector3();

  const updateStrands = (time: number) => {
    specs.forEach((spec, si) => {
      const st = strands[si];
      const ds = spec.length / segs;
      for (let i = 0; i <= segs; i++) {
        const sArc = i * ds;
        const { vis } = strandPoint(spec, sArc, time, centre);
        if (i < segs) {
          strandPoint(spec, sArc + ds * 0.5, time, pNext);
          tangent.subVectors(pNext, centre);
        } else {
          strandPoint(spec, sArc - ds * 0.5, time, pNext);
          tangent.subVectors(centre, pNext);
        }
        tangent.normalize();
        radial.copy(centre).normalize();
        side.crossVectors(tangent, radial);
        if (side.lengthSq() < 1e-8) side.copy(spec.e1);
        side.normalize();
        binormal.crossVectors(tangent, side).normalize();
        const taper = Math.min(1, (sArc / spec.length) * 14, ((spec.length - sArc) / spec.length) * 10);
        const half = spec.width * 0.5 * (0.35 + 0.65 * taper);
        for (let b = 0; b < spec.bundle; b++) {
          // Braid: ribbons wind slowly around the strand's centre line.
          p.copy(centre);
          if (spec.bundle > 1) {
            const ang = (b / spec.bundle) * Math.PI * 2 + (sArc / spec.length) * Math.PI * 2 * spec.braidTurns + time * 0.12;
            const rr = spec.braidRadius * (0.55 + 0.45 * taper);
            offset.copy(side).multiplyScalar(Math.cos(ang) * rr).addScaledVector(binormal, Math.sin(ang) * rr);
            p.add(offset);
          }
          // Smooth twist along the length that slowly rolls over time (edge-on moments included).
          const twist =
            (sArc / spec.length) * Math.PI * 2 * spec.twistTurns + Math.sin(time * 0.31 + spec.seed + b * 1.3) * 0.6 + b * 0.9;
          tmpB.copy(side).multiplyScalar(Math.cos(twist)).addScaledVector(binormal, Math.sin(twist));
          const v = b * verts + i * 2;
          st.pos[v * 3] = p.x + tmpB.x * half;
          st.pos[v * 3 + 1] = p.y + tmpB.y * half;
          st.pos[v * 3 + 2] = p.z + tmpB.z * half;
          st.pos[v * 3 + 3] = p.x - tmpB.x * half;
          st.pos[v * 3 + 4] = p.y - tmpB.y * half;
          st.pos[v * 3 + 5] = p.z - tmpB.z * half;
          st.vis[v] = vis;
          st.vis[v + 1] = vis;
        }
      }
      st.mesh.geometry.getAttribute('position').needsUpdate = true;
      st.mesh.geometry.getAttribute('aVis').needsUpdate = true;
    });
  };
  updateStrands(0);

  return {
    group,
    material,
    setWithdrawn(w: number) {
      material.uniforms.uWithdraw.value = Math.max(0, Math.min(1, w));
      group.visible = w < 0.99;
    },
    setNearestNeighborDistance(distance: number) {
      const next = createStrandSpecs(starRadius, seed, distance);
      if (Math.abs(next[0].spawnRadius - specs[0].spawnRadius) > 1e-3) {
        specs = next;
        buildMeshes();
      }
    },
    update(time: number, starCenter: THREE.Vector3) {
      group.position.copy(starCenter);
      if (group.visible) updateStrands(time);
    },
    getHeadRadii(time: number) {
      return specs.map((s) => strandHeadRadius(s, time));
    },
    dispose() {
      strands.forEach((s) => s.mesh.geometry.dispose());
      material.dispose();
    },
  };
}
