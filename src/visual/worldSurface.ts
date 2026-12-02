import * as THREE from 'three';
import { STARSILK_LIGHTING_GLSL, type StellarLightRig } from './lightRig';

/**
 * Procedural world surfaces for the canon system's other bodies (gas giants, rocky world,
 * cryo world, the colony moon). Everything is computed per pixel in object space, so the
 * detail holds up from system view down to skimming the surface, and every body is lit by the
 * shared stellar light rig (stars, eclipses, Drakken emitters, event fronts).
 *
 *  gas    : domain-warped zonal bands with latitude shear, band-edge eddies, oval storms,
 *           polar haze; `uDepletion` strips the envelope (darker, torn bands, hot glow).
 *  rocky  : ridged terrain, two scales of rimmed craters with ejecta, dark basins, bump mapping;
 *           `uScar` opens glowing fractures.
 *  ice    : bright crust crossed by double-ridged lineae, chaos terrain, subsurface blue, glints.
 *  colony : cratered grey moon with settlements (`uCity`); `uBurn` spreads a firestorm from
 *           `uBurnDir`, leaving scorched ground and embers.
 */
export type WorldSurfaceKind = 'gas' | 'rocky' | 'ice' | 'colony';

export interface WorldSurfaceOptions {
  kind: WorldSurfaceKind;
  seed: number;
  /** Four palette colours: deep, base, light, accent. */
  palette: [THREE.ColorRepresentation, THREE.ColorRepresentation, THREE.ColorRepresentation, THREE.ColorRepresentation];
  rig: StellarLightRig;
  /** Settlement density 0..1 (rocky / colony). */
  city?: number;
}

const KIND_INDEX: Record<WorldSurfaceKind, number> = { gas: 0, rocky: 1, ice: 2, colony: 3 };

const VERT = /* glsl */ `
  varying vec3 vObj;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vObj = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  ${STARSILK_LIGHTING_GLSL}
  uniform int uKind;
  uniform float uSeed;
  uniform vec3 uC0;
  uniform vec3 uC1;
  uniform vec3 uC2;
  uniform vec3 uC3;
  uniform float uTime;
  uniform float uDepletion;
  uniform float uScar;
  uniform float uCity;
  uniform float uBurn;
  uniform float uEmber;
  uniform float uEvac;
  uniform vec3 uBurnDir;
  varying vec3 vObj;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  const float PI = 3.14159265;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  vec3 hash33(vec3 p) {
    return vec3(hash3(p), hash3(p + 19.19), hash3(p + 47.31));
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
                   mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
                   mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p, int oct) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 7; i++) {
      if (i >= oct) break;
      v += a * vnoise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return v;
  }
  float ridged(vec3 p, int oct) {
    float v = 0.0, a = 0.5, w = 1.0;
    for (int i = 0; i < 6; i++) {
      if (i >= oct) break;
      float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
      n *= n * w;
      w = clamp(n * 2.0, 0.0, 1.0);
      v += a * n;
      p = p * 2.1 + vec3(4.1, 1.3, 7.7);
      a *= 0.5;
    }
    return v;
  }
  vec3 rotY(vec3 p, float a) {
    float c = cos(a), s = sin(a);
    return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  }

  // Rimmed craters from a 3D Voronoi field on the sphere. x = bowl depth, y = rim, z = ejecta.
  vec3 craters(vec3 n, float scale, float seed) {
    vec3 q = n * scale;
    vec3 ip = floor(q);
    vec3 res = vec3(0.0);
    for (int k = 0; k < 27; k++) {
      vec3 o = vec3(float(k / 9) - 1.0, float((k / 3) - (k / 9) * 3) - 1.0, float(k - (k / 3) * 3) - 1.0);
      vec3 cell = ip + o;
      vec3 h = hash33(cell + seed);
      if (h.z > 0.55) continue; // not every cell holds a crater
      vec3 c = cell + h;
      float r = 0.18 + h.x * 0.32;
      float d = length(q - c) / r;
      if (d > 2.6) continue;
      float bowl = 1.0 - smoothstep(0.0, 1.0, d);
      float rim = exp(-pow((d - 1.0) / 0.22, 2.0));
      float ej = (1.0 - smoothstep(1.0, 2.6, d)) * step(0.75, h.y);
      res.x = max(res.x, bowl * (0.6 + h.y * 0.4));
      res.y = max(res.y, rim * (0.6 + h.y * 0.4));
      res.z = max(res.z, ej * (0.5 + 0.5 * vnoise(q * 9.0)));
    }
    return res;
  }

  // Settlement light mask: clusters of fine grid-like lights.
  float settlements(vec3 n, float seed) {
    float cluster = smoothstep(0.58, 0.74, fbm(n * 3.1 + seed, 3));
    vec3 g = floor(n * 140.0);
    float lot = step(0.72, hash3(g + seed)) * 0.8;
    float street = step(0.9, hash3(floor(n * 46.0) + seed * 1.7));
    float core = smoothstep(0.7, 0.86, fbm(n * 7.0 + seed + 3.0, 2));
    return cluster * (lot * 0.7 + street * 0.6 + core * 0.8);
  }

  void main() {
    vec3 n = normalize(vObj);
    vec3 so = vec3(mod(uSeed, 97.0) * 0.37, mod(uSeed, 61.0) * 0.23, mod(uSeed, 41.0) * 0.11);
    vec3 albedo = uC1;
    float height = 0.0;
    float bump = 0.0;
    vec3 emissive = vec3(0.0);
    float glint = 0.0;
    float cityMask = 0.0;

    if (uKind == 0) {
      // ---------------- gas giant ----------------
      float lat = n.y;
      float shear = sin(lat * 9.0 + so.x) * 0.6 + sin(lat * 23.0 + so.y) * 0.25;
      vec3 q = rotY(n, uTime * 0.018 * shear);
      float torn = uDepletion;
      vec3 w = vec3(fbm(q * 2.6 + so, 4), fbm(q * 2.6 + so + 5.2, 4), fbm(q * 2.6 + so + 9.1, 4));
      float y = lat + (w.x - 0.5) * (0.09 + torn * 0.22)
        + (fbm(q * vec3(2.0, 12.0, 2.0) + so + w * 1.5, 5) - 0.5) * 0.06;
      float bands = sin(y * PI * 6.5 + sin(y * 11.0 + so.z) * 1.4) * 0.5 + 0.5;
      float fineBands = sin(y * PI * 27.0 + w.y * 5.0) * 0.5 + 0.5;
      float streak = fbm(vec3(q.x * 9.0, q.y * 46.0, q.z * 9.0) + w * 3.0, 5);
      albedo = mix(uC0, uC1, smoothstep(0.1, 0.55, bands));
      albedo = mix(albedo, uC2, smoothstep(0.55, 0.95, bands) * 0.85);
      albedo *= 0.86 + fineBands * 0.1 + (streak - 0.5) * 0.32;
      // Band-edge eddies: brighter curls where neighbouring zones shear.
      float edge = abs(cos(y * PI * 6.5 + sin(y * 11.0 + so.z) * 1.4));
      float eddy = smoothstep(0.62, 0.92, fbm(q * 10.0 + w * 4.0 + uTime * 0.01, 4)) * (1.0 - edge);
      albedo = mix(albedo, uC2 * 1.08, eddy * 0.45);
      // Oval storms with a spiral core.
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float sLat = (fract(sin(uSeed * 1.3 + fi * 7.1) * 4375.5) - 0.5) * 1.1;
        float sLon = fract(sin(uSeed * 2.1 + fi * 3.7) * 9137.1) * 6.2831;
        vec3 c = vec3(cos(sLat) * cos(sLon), sin(sLat), cos(sLat) * sin(sLon));
        vec3 cq = rotY(c, -uTime * 0.018 * (sin(sLat * 9.0 + so.x) * 0.6));
        float size = 0.09 + 0.07 * fract(sin(fi * 12.9 + uSeed) * 733.3) + (i == 0 ? 0.06 : 0.0);
        vec3 d3 = q - cq;
        vec2 e = vec2(dot(d3, normalize(cross(vec3(0, 1, 0), cq) + 1e-5)), d3.y * 1.9);
        float r = length(e) / size;
        float spiral = sin(atan(e.y, e.x) * 2.0 + r * 7.0 - uTime * 0.35);
        float oval = 1.0 - smoothstep(0.6, 1.05, r);
        vec3 stormCol = i == 0 ? uC3 : mix(uC2, vec3(1.0), 0.35);
        albedo = mix(albedo, stormCol * (0.82 + 0.18 * spiral), oval * 0.85 * (1.0 - torn * 0.6));
        albedo = mix(albedo, uC0, (1.0 - smoothstep(0.95, 1.25, r)) * smoothstep(0.85, 1.0, r) * 0.35);
      }
      // Polar haze.
      albedo = mix(albedo, uC0 * vec3(0.8, 0.9, 1.15), smoothstep(0.72, 0.97, abs(lat)) * 0.6);
      // Envelope being stripped: torn, darker bands and the hot interior showing through.
      if (torn > 0.001) {
        float rip = smoothstep(0.55, 0.8, fbm(q * vec3(4.0, 18.0, 4.0) + w * 3.0 - uTime * 0.05, 4));
        albedo *= 1.0 - torn * (0.38 + 0.25 * rip);
        emissive += vec3(1.0, 0.42, 0.12) * pow(rip, 2.0) * torn * 0.35;
      }
      bump = 0.0;
    } else if (uKind == 1 || uKind == 3) {
      // ---------------- rocky world / colony moon ----------------
      float terrain = ridged(n * 2.4 + so, 6);
      float basins = smoothstep(0.42, 0.62, fbm(n * 1.6 + so + 4.0, 4));
      vec3 cr1 = craters(n, 5.0, so.x);
      vec3 cr2 = craters(n, 15.0, so.y + 31.0);
      // Bump uses only the broad relief: high-frequency terms alias into 2x2 blocks under dFdx.
      height = terrain * 0.5 - cr1.x * 0.55 + cr1.y * 0.35 - basins * 0.15;
      float grain = fbm(n * 38.0 + so, 3);
      albedo = mix(uC0, uC1, smoothstep(0.15, 0.75, terrain));
      albedo = mix(albedo, uC2, smoothstep(0.5, 0.95, terrain) * 0.6 + (cr1.z + cr2.z) * 0.35);
      albedo = mix(albedo, uC0 * 0.7, basins * 0.55);
      albedo *= 0.85 + grain * 0.3;
      albedo *= 1.0 - (cr1.x + cr2.x) * 0.18;
      bump = 1.0;
      // Fractures (Fault Tongue / Nullthorn): thin glowing cracks.
      if (uScar > 0.001) {
        float crack = pow(1.0 - abs(vnoise(n * 9.0 + so + fbm(n * 6.0, 3) * 2.0) * 2.0 - 1.0), 26.0);
        crack += pow(1.0 - abs(vnoise(n * 21.0 + so * 2.0) * 2.0 - 1.0), 40.0) * 0.6;
        crack *= smoothstep(0.0, 0.35, uScar) * smoothstep(0.62, 0.8, fbm(n * 2.0 + so + 9.0, 3) + uScar * 0.18);
        albedo = mix(albedo, vec3(0.08, 0.05, 0.04), clamp(crack * 1.4, 0.0, 1.0));
        emissive += uC3 * crack * (0.9 + 0.4 * sin(uTime * 1.7 + n.x * 20.0)) * uScar;
      }
      if (uCity > 0.001 || uBurn > 0.001) {
        cityMask = settlements(n, so.z + 5.0);
        // Built-up ground reads grey/ochre on the day side.
        float built = smoothstep(0.58, 0.74, fbm(n * 3.1 + so.z + 5.0, 3)) * smoothstep(0.7, 0.86, fbm(n * 7.0 + so.z + 8.0, 2));
        albedo = mix(albedo, vec3(0.5, 0.49, 0.47), built * 0.3);
      }
    } else {
      // ---------------- ice world ----------------
      vec3 q = n * 2.2 + so;
      float tint = fbm(q * 1.3, 4);
      float chaos = smoothstep(0.62, 0.78, fbm(q * 2.7 + 7.0, 5));
      albedo = mix(uC2, uC1, smoothstep(0.3, 0.75, tint));
      albedo = mix(albedo, uC0, chaos * 0.6);
      float lineae = 0.0;
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        vec3 wq = n * (3.0 + fi * 2.6) + so * (1.0 + fi) + fbm(n * 2.0 + fi, 3) * 1.3;
        float l = 1.0 - abs(vnoise(wq) * 2.0 - 1.0);
        float ridge = pow(l, 30.0 + fi * 10.0);
        float dbl = pow(l, 90.0);
        lineae = max(lineae, (ridge - dbl * 0.7) * (1.0 - fi * 0.2));
      }
      albedo = mix(albedo, uC3, clamp(lineae * 1.2, 0.0, 1.0));
      // Subsurface blue where the crust is thin.
      albedo += vec3(0.05, 0.16, 0.3) * chaos * 0.35;
      height = -chaos * 0.3 + fbm(n * 6.0 + so, 3) * 0.25;
      albedo *= 0.92 + fbm(n * 44.0, 2) * 0.12;
      bump = 0.35;
      glint = 1.0 - chaos * 0.7;
    }

    // Bump mapping from the procedural height (screen-space derivatives).
    vec3 N = normalize(vWorldNormal);
    if (bump > 0.0) {
      vec3 dpdx = dFdx(vWorldPos);
      vec3 dpdy = dFdy(vWorldPos);
      float dhx = dFdx(height);
      float dhy = dFdy(height);
      vec3 r1 = cross(dpdy, N);
      vec3 r2 = cross(N, dpdx);
      float det = dot(dpdx, r1);
      vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
      float strength = bump * 0.14;
      N = normalize(abs(det) * N - grad * strength);
    }

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = ssPrimaryStarDir(vWorldPos);
    float ndl = dot(normalize(vWorldNormal), L);
    float sunVis = uSsStarCount > 0 ? ssOcclusion(vWorldPos, uSsStarPos[0], uSsStarRadius[0]) : 1.0;
    vec3 light = ssStarDiffuse(vWorldPos, N) + uSsAmbient * 1.6 + uSsFlash
      + ssEmitterDiffuse(vWorldPos, N) + ssWaveLight(vWorldPos);
    vec3 col = albedo * light;
    if (glint > 0.0 && ndl > 0.0) {
      vec3 H = normalize(L + V);
      col += (uSsStarCount > 0 ? uSsStarColor[0] : vec3(1.0)) * pow(max(0.0, dot(N, H)), 60.0) * 0.35 * glint * sunVis;
    }
    // Warm terminator.
    float term = (1.0 - smoothstep(-0.02, 0.22, ndl)) * smoothstep(-0.22, 0.02, ndl);
    col += albedo * vec3(0.9, 0.5, 0.3) * term * 0.1 * sunVis;

    // Settlements: night lights, and the firestorm that takes them.
    if (cityMask > 0.0) {
      float darkness = max(1.0 - smoothstep(-0.2, 0.1, ndl), 1.0 - sunVis);
      float burnedLight = 1.0;
      if (uBurn > 0.001) {
        float dist = acos(clamp(dot(n, normalize(uBurnDir)), -1.0, 1.0));
        float front = uBurn * PI * 1.05;
        float wobble = (fbm(n * 8.0 + uTime * 0.6, 3) - 0.5) * 0.25;
        float burned = 1.0 - smoothstep(front - 0.05, front + 0.05, dist + wobble);
        float ring = exp(-pow((dist + wobble - front) / 0.08, 2.0)) * step(0.001, uBurn) * step(uBurn, 0.999);
        float flick = 0.7 + 0.3 * sin(uTime * 13.0 + hash3(floor(n * 90.0)) * 30.0);
        emissive += vec3(1.0, 0.45, 0.1) * ring * (0.6 + cityMask) * flick * 1.4;
        col = mix(col, col * vec3(0.18, 0.14, 0.12), burned * 0.85);
        float ember = burned * uEmber * smoothstep(0.3, 0.9, cityMask) * (0.5 + 0.5 * flick);
        emissive += vec3(1.0, 0.3, 0.06) * ember * 0.7;
        burnedLight = 1.0 - burned;
      }
      // Evacuation alarm: lights pulse in bands sweeping across the settlements, day and night.
      float band = step(0.5, fract(n.y * 3.0 + n.x * 1.5 - uTime * 1.4));
      float alarm = mix(1.0, 0.3 + 0.9 * band, uEvac);
      float vis = mix(darkness, max(darkness, 0.55), uEvac);
      emissive += mix(vec3(1.0, 0.78, 0.42), vec3(1.0, 0.45, 0.3), uEvac * band) * cityMask * vis * uCity * burnedLight * 0.9 * alarm;
    }

    gl_FragColor = vec4(col + emissive, 1.0);
  }
`;

export function createWorldSurfaceMaterial(opts: WorldSurfaceOptions): THREE.ShaderMaterial {
  const [c0, c1, c2, c3] = opts.palette.map((c) => new THREE.Color(c));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...opts.rig.uniforms,
      uKind: { value: KIND_INDEX[opts.kind] },
      uSeed: { value: opts.seed },
      uC0: { value: c0 },
      uC1: { value: c1 },
      uC2: { value: c2 },
      uC3: { value: c3 },
      uTime: { value: 0 },
      uDepletion: { value: 0 },
      uScar: { value: 0 },
      uCity: { value: opts.city ?? 0 },
      uBurn: { value: 0 },
      uEmber: { value: 0 },
      uEvac: { value: 0 },
      uBurnDir: { value: new THREE.Vector3(1, 0, 0) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
  material.name = `WORLD_SURFACE_${opts.kind.toUpperCase()}`;
  return material;
}
