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
  /** Fraction of the spawn radius where the strand begins to fade in (death-born strands
   * emerge right at their planet: ~0.97). */
  emerge?: number;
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
  const emerge = 1 - THREE.MathUtils.smoothstep(r, R0 * (spec.emerge ?? 0.82), R0);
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


interface StrandMesh {
  mesh: THREE.Mesh;
  pos: Float32Array;
  vis: Float32Array;
}

const SEGS = STARSILK_DRIFT.segments;
const VERTS = (SEGS + 1) * 2;

/** Builds the braided ribbon geometry for one strand (barcode UVs fixed to the material). */
function buildStrandMesh(spec: StrandSpec, material: THREE.Material): StrandMesh {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(VERTS * 3 * spec.bundle);
  const vis = new Float32Array(VERTS * spec.bundle);
  const uv = new Float32Array(VERTS * 2 * spec.bundle);
  const style = new Float32Array(VERTS * spec.bundle);
  const idx: number[] = [];
  const stripeUnit = spec.width * 0.9;
  for (let b = 0; b < spec.bundle; b++) {
    const base = b * VERTS;
    // Each braided ribbon gets its own barcode offset and a related contrast style.
    const uOff = b * 37.3;
    const sty = Math.min(1, Math.max(0, spec.contrast + (b - 1) * 0.28));
    for (let i = 0; i <= SEGS; i++) {
      const sArc = (i / SEGS) * spec.length;
      const v = base + i * 2;
      uv[v * 2] = sArc / stripeUnit + uOff;
      uv[v * 2 + 1] = 0;
      uv[v * 2 + 2] = sArc / stripeUnit + uOff;
      uv[v * 2 + 3] = 1;
      style[v] = sty;
      style[v + 1] = sty;
      if (i < SEGS) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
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
  return { mesh, pos, vis };
}

const hp = new THREE.Vector3();
const hpNext = new THREE.Vector3();
const hTangent = new THREE.Vector3();
const hRadial = new THREE.Vector3();
const hSide = new THREE.Vector3();
const hBinormal = new THREE.Vector3();
const hOffset = new THREE.Vector3();
const hCentre = new THREE.Vector3();

/** Re-poses one strand at `time` (closed form: deterministic and scrubbable). */
function updateStrandMesh(spec: StrandSpec, st: StrandMesh, time: number): void {
  const ds = spec.length / SEGS;
  for (let i = 0; i <= SEGS; i++) {
    const sArc = i * ds;
    const { vis } = strandPoint(spec, sArc, time, hCentre);
    if (i < SEGS) {
      strandPoint(spec, sArc + ds * 0.5, time, hpNext);
      hTangent.subVectors(hpNext, hCentre);
    } else {
      strandPoint(spec, sArc - ds * 0.5, time, hpNext);
      hTangent.subVectors(hCentre, hpNext);
    }
    hTangent.normalize();
    hRadial.copy(hCentre).normalize();
    hSide.crossVectors(hTangent, hRadial);
    if (hSide.lengthSq() < 1e-8) hSide.copy(spec.e1);
    hSide.normalize();
    hBinormal.crossVectors(hTangent, hSide).normalize();
    const taper = Math.min(1, (sArc / spec.length) * 14, ((spec.length - sArc) / spec.length) * 10);
    const half = spec.width * 0.5 * (0.35 + 0.65 * taper);
    for (let b = 0; b < spec.bundle; b++) {
      // Braid: ribbons wind slowly around the strand's centre line.
      hp.copy(hCentre);
      if (spec.bundle > 1) {
        const ang = (b / spec.bundle) * Math.PI * 2 + (sArc / spec.length) * Math.PI * 2 * spec.braidTurns + time * 0.12;
        const rr = spec.braidRadius * (0.55 + 0.45 * taper);
        hOffset.copy(hSide).multiplyScalar(Math.cos(ang) * rr).addScaledVector(hBinormal, Math.sin(ang) * rr);
        hp.add(hOffset);
      }
      // Smooth twist along the length that slowly rolls over time (edge-on moments included).
      const twist = (sArc / spec.length) * Math.PI * 2 * spec.twistTurns + Math.sin(time * 0.31 + spec.seed + b * 1.3) * 0.6 + b * 0.9;
      tmpB.copy(hSide).multiplyScalar(Math.cos(twist)).addScaledVector(hBinormal, Math.sin(twist));
      const v = b * VERTS + i * 2;
      st.pos[v * 3] = hp.x + tmpB.x * half;
      st.pos[v * 3 + 1] = hp.y + tmpB.y * half;
      st.pos[v * 3 + 2] = hp.z + tmpB.z * half;
      st.pos[v * 3 + 3] = hp.x - tmpB.x * half;
      st.pos[v * 3 + 4] = hp.y - tmpB.y * half;
      st.pos[v * 3 + 5] = hp.z - tmpB.z * half;
      st.vis[v] = vis;
      st.vis[v + 1] = vis;
    }
  }
  st.mesh.geometry.getAttribute('position').needsUpdate = true;
  st.mesh.geometry.getAttribute('aVis').needsUpdate = true;
}

function createStarsilkMaterial(seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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
}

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

  const material = createStarsilkMaterial(seed);

  const strands: StrandMesh[] = [];
  const buildMeshes = () => {
    strands.forEach((st) => {
      group.remove(st.mesh);
      st.mesh.geometry.dispose();
    });
    strands.length = 0;
    for (const spec of specs) {
      const st = buildStrandMesh(spec, material);
      group.add(st.mesh);
      strands.push(st);
    }
  };
  buildMeshes();
  const updateStrands = (time: number) => specs.forEach((spec, si) => updateStrandMesh(spec, strands[si], time));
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

/**
 * Starsilk is the lived experience of something that has died. It does not exist on its own:
 * every strand is born at a world where death happened and drifts lazily into the centre of
 * the nearest star, where it is consumed. `StarsilkFlow` turns deaths into strands:
 *   - a faint natural trickle while a population lives,
 *   - a surge while it is harvested or killed,
 *   - bursts when a settlement is destroyed outright,
 *   - nothing once no one is left.
 * Strands leave from the world's position at the moment of death and then travel on their
 * own (the world keeps orbiting), always toward the nearest star.
 */
export interface DeathSource {
  id: string;
  /** World position of the dying world (read when a strand is emitted). */
  position: THREE.Vector3;
  radius: number;
}

interface LiveStrand {
  spec: StrandSpec;
  mesh: StrandMesh;
  emitTime: number;
  lifetime: number;
  /** Sim time at which the strand's head reaches the photosphere. */
  ingressTime: number;
  ingressed: boolean;
}

/** A strand's head entering its star: unit direction from the star centre, and when. */
export interface StarsilkIngress {
  dir: THREE.Vector3;
  time: number;
}

export const STARSILK_FLOW = {
  /** Strands emitted per unit of population fraction lost (whole population → ~30 strands). */
  strandsPerPopulation: 30,
  /** Natural mortality trickle at full population (strands / second). */
  naturalRatePerSecond: 1 / 22,
  /** Below this population fraction there is no one left: no more Starsilk. */
  extinctBelow: 0.006,
  maxLive: 28,
  /** Extra headroom reserved for sudden mass deaths (settlements taken out). */
  burstHeadroom: 14,
};

/** Spec for a single death-born strand leaving `originRel` (relative to the star centre). */
export function createEmittedSpec(starRadius: number, originRel: THREE.Vector3, seed: number, emitTime: number): StrandSpec {
  const r = rand(seed * 7919 + 101);
  const R0 = Math.max(starRadius * 1.3, originRel.length());
  const inner = starRadius * 0.94;
  const dir = originRel.clone().normalize();
  const helper = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const e1 = new THREE.Vector3().crossVectors(dir, helper).normalize();
  const e2 = new THREE.Vector3().crossVectors(dir, e1).normalize();
  const width = Math.max(0.3, Math.min(1.4, R0 * 0.02));
  const length = Math.min(R0 * 0.85, Math.max(width * 40, R0 * (0.45 + r() * 0.25)));
  const speed = (R0 - inner) / (STARSILK_DRIFT.crossingSeconds * (0.9 + r() * 0.25));
  const bundle = 1 + Math.floor(r() * 2.99);
  return {
    seed: seed * 31 + 7,
    spawnRadius: R0,
    innerRadius: inner,
    length,
    width,
    speed,
    period: 1e9,
    phaseOffset: -emitTime,
    dir,
    e1,
    e2,
    spiral: (r() - 0.5) * 0.9,
    meanderAmp: 0.05 + r() * 0.05,
    meanderWaves: 1.2 + r() * 0.8,
    writhe: 0.18 + r() * 0.12,
    twistTurns: 0.6 + r() * 0.9,
    bundle,
    braidRadius: width * (1.1 + r() * 0.5),
    braidTurns: 1.2 + r() * 1.4,
    contrast: r(),
    emerge: 0.97,
  };
}

/** Seconds until a strand is fully consumed by its star. */
export function strandLifetime(spec: StrandSpec): number {
  return (spec.spawnRadius - spec.innerRadius + spec.length) / spec.speed;
}

export class StarsilkFlow {
  public readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private live: LiveStrand[] = [];
  private accumulators = new Map<string, number>();
  private lastPopulation = new Map<string, number>();
  private emitted = 0;
  private readonly ingresses: StarsilkIngress[] = [];

  constructor(private readonly starRadius: number, private readonly seed = 1) {
    this.group.name = 'STARSILK_DEATH_FLOW';
    this.material = createStarsilkMaterial(seed);
  }

  public get liveCount(): number {
    return this.live.length;
  }

  public get totalEmitted(): number {
    return this.emitted;
  }

  /**
   * Feed the population fraction (0..1) of a world each frame. Population lost becomes
   * strands; a living population also contributes a faint natural trickle.
   */
  public recordPopulation(source: DeathSource, population: number, dt: number, time: number, starCenter: THREE.Vector3): void {
    const prev = this.lastPopulation.get(source.id) ?? population;
    this.lastPopulation.set(source.id, population);
    let acc = this.accumulators.get(source.id) ?? 0;
    const lost = Math.max(0, prev - population);
    acc += lost * STARSILK_FLOW.strandsPerPopulation;
    if (population > STARSILK_FLOW.extinctBelow) acc += population * STARSILK_FLOW.naturalRatePerSecond * Math.max(0, dt);
    while (acc >= 1) {
      acc -= 1;
      this.emit(source, time, starCenter);
    }
    this.accumulators.set(source.id, acc);
  }

  /** A sudden mass death (e.g. a settlement destroyed outright). */
  public burst(source: DeathSource, count: number, time: number, starCenter: THREE.Vector3): void {
    for (let i = 0; i < count; i++) this.emit(source, time + i * 0.35, starCenter, STARSILK_FLOW.burstHeadroom);
  }

  private emit(source: DeathSource, time: number, starCenter: THREE.Vector3, headroom = 0): void {
    if (this.live.length >= STARSILK_FLOW.maxLive + headroom) return;
    const n = this.emitted++;
    // Leave from a point on the dying world's surface (deterministic per strand).
    const u = rand(this.seed * 977 + n * 131);
    const a = u() * Math.PI * 2;
    const z = u() * 2 - 1;
    const surf = new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(a), z, Math.sqrt(1 - z * z) * Math.sin(a));
    // Bias toward the star-facing hemisphere so strands visibly leave toward it.
    const toStar = starCenter.clone().sub(source.position).normalize();
    surf.lerp(toStar, 0.55).normalize();
    const origin = source.position.clone().addScaledVector(surf, source.radius * 1.02).sub(starCenter);
    this.spawn(origin, n, time);
  }

  /**
   * A death at an exact place: the strand rises from `worldPoint` (e.g. the city that just went
   * dark) and drifts into the star. Returns false if the flow is saturated.
   */
  public emitAt(worldPoint: THREE.Vector3, time: number, starCenter: THREE.Vector3, headroom = 0): boolean {
    if (this.live.length >= STARSILK_FLOW.maxLive + headroom) return false;
    const n = this.emitted++;
    this.spawn(worldPoint.clone().sub(starCenter), n, time);
    return true;
  }

  private spawn(originRel: THREE.Vector3, n: number, time: number): void {
    const spec = createEmittedSpec(this.starRadius, originRel, this.seed * 13 + n, time);
    const mesh = buildStrandMesh(spec, this.material);
    this.group.add(mesh.mesh);
    const ingressTime = time + (spec.spawnRadius - spec.innerRadius) / spec.speed;
    this.live.push({ spec, mesh, emitTime: time, lifetime: strandLifetime(spec), ingressTime, ingressed: false });
  }

  /** Strand heads that entered the star since the last call (the star answers each one). */
  public consumeIngresses(): StarsilkIngress[] {
    return this.ingresses.splice(0, this.ingresses.length);
  }

  public update(time: number, starCenter: THREE.Vector3): void {
    this.group.position.copy(starCenter);
    const keep: LiveStrand[] = [];
    for (const s of this.live) {
      if (time - s.emitTime > s.lifetime || time < s.emitTime - 1) {
        this.group.remove(s.mesh.mesh);
        s.mesh.mesh.geometry.dispose();
        continue;
      }
      if (!s.ingressed && time >= s.ingressTime) {
        s.ingressed = true;
        const p = new THREE.Vector3();
        strandPoint(s.spec, 0, s.ingressTime, p);
        if (p.lengthSq() > 1e-8 && time - s.ingressTime < 10) {
          this.ingresses.push({ dir: p.normalize(), time: s.ingressTime });
          if (this.ingresses.length > 32) this.ingresses.shift(); // nobody listening: keep it bounded
        }
      }
      updateStrandMesh(s.spec, s.mesh, time);
      keep.push(s);
    }
    this.live = keep;
  }

  public setWithdrawn(w: number): void {
    this.material.uniforms.uWithdraw.value = Math.max(0, Math.min(1, w));
    this.group.visible = w < 0.99;
  }

  public reset(): void {
    this.live.forEach((s) => {
      this.group.remove(s.mesh.mesh);
      s.mesh.mesh.geometry.dispose();
    });
    this.live = [];
    this.ingresses.length = 0;
    this.accumulators.clear();
    this.lastPopulation.clear();
    this.emitted = 0;
  }

  public dispose(): void {
    this.reset();
    this.material.dispose();
  }
}
