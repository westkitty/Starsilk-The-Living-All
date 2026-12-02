import * as THREE from 'three';
import { createMulberry32 } from '../sim/prng';
import { getSoftGlowTexture } from '../visual/renderBudget';

const BH_VERT = `
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Pitch-black Event Horizon with razor-bright relativistic photon ring
const BH_FRAG = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vNormal), viewDir));
    float photonRing = pow(max(0.0, 1.0 - ndv), 6.5);
    float innerEdge = (1.0 - smoothstep(0.0, 0.28, ndv));
    float shimmer = 0.85 + 0.15 * sin(uTime * 6.0 + vWorldPos.x * 0.7 - vWorldPos.z * 0.7);
    vec3 ringCol = mix(vec3(0.18, 0.72, 1.0), vec3(1.0, 0.42, 0.25), innerEdge) * shimmer * 2.2;
    vec3 col = mix(vec3(0.0, 0.0, 0.0), ringCol, photonRing);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const DISK_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Relativistic swirling accretion & destruction maelstrom shader
const DISK_FRAG = `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec2 c = (vUv - 0.5) * 2.0;
    float r = length(c);
    if (r < 0.22 || r > 1.0) discard;

    float ang = atan(c.y, c.x);
    float spiral = ang + 14.0 / (r + 0.18) - uTime * 3.8;
    float n1 = noise(vec2(r * 10.0 - uTime * 1.4, spiral * 1.5));
    float n2 = noise(vec2(r * 22.0 - uTime * 2.2, spiral * 3.0));
    float streak = sin(spiral * 3.0 + n1 * 4.0) * 0.5 + 0.5;

    float innerHot = (1.0 - smoothstep(0.22, 0.45, r));
    float outerFade = (1.0 - smoothstep(0.42, 1.0, r)) * smoothstep(0.22, 0.26, r);

    vec3 coreWhite = vec3(0.85, 0.96, 1.0);
    vec3 azureShear = vec3(0.12, 0.68, 1.0);
    vec3 crimsonAsh = vec3(0.92, 0.18, 0.10);

    vec3 col = mix(crimsonAsh, azureShear, n1 * 0.7 + streak * 0.3);
    col = mix(col, coreWhite, innerHot * 0.9);
    float alpha = outerFade * (0.35 + 0.65 * (streak * 0.6 + n2 * 0.4));
    if (alpha < 0.02) discard;

    gl_FragColor = vec4(col * (1.1 + innerHot * 1.1), alpha);
  }
`;

interface DebrisSlot {
  r: number;
  angle: number;
  y: number;
  speed: number;
  infall: number;
  color: THREE.Color;
}

export interface BlackHoleRig {
  group: THREE.Group;
  absorbDebrisBurst(worldPos: THREE.Vector3, colorHex?: number): void;
  update(time: number, dt?: number): void;
  dispose(): void;
}

/**
 * Extreme Black Hole singularity with relativistic photon ring, turbulent
 * accretion disk, implosion shockwave, and 1,400 swirling destruction shards.
 */
export function createBlackHoleRig(radius: number, position: [number, number, number]): BlackHoleRig {
  // Deterministic debris (same collapse replays identically).
  const rng = createMulberry32(Math.round(radius * 1000 + position[0] * 31 + position[2] * 17) >>> 0 || 1);
  const group = new THREE.Group();
  group.name = 'COLLAPSED_BLACK_HOLE';
  group.position.set(...position);

  const horizonMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: BH_VERT,
    fragmentShader: BH_FRAG,
  });
  const horizon = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.85, 48, 32), horizonMat);

  const diskMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: DISK_VERT,
    fragmentShader: DISK_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(radius * 8.5, radius * 8.5), diskMat);
  disk.rotation.x = -Math.PI / 2 + 0.14;

  const lensingHaloMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  // Double-bent gravitational lensing halo (Interstellar-style vertical photon arc)
  const lensingHalo = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.35, radius * 0.08, 12, 64), lensingHaloMat);

  // Polar jet: soft view-dependent rim that fades near the hole (seen end-on it used to
  // become a filled blue disc covering the black horizon).
  const jetMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.55 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vW; varying float vH;
      void main() {
        vH = uv.y;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform float uTime; uniform float uOpacity;
      varying vec3 vN; varying vec3 vW; varying float vH;
      void main() {
        vec3 v = normalize(cameraPosition - vW);
        float rim = pow(1.0 - abs(dot(normalize(vN), v)), 2.2);
        float along = smoothstep(0.0, 0.25, vH) * (1.0 - smoothstep(0.55, 1.0, vH));
        float knots = 0.75 + 0.25 * sin(vH * 40.0 - uTime * 6.0);
        gl_FragColor = vec4(vec3(0.35, 0.75, 1.0) * rim * along * knots * uOpacity, 1.0);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const polarJet = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.14, radius * 1.4, radius * 9.5, 16, 1, true), jetMat);

  // Shock front: soft gradient band (not a flat opaque annulus).
  const shockMat = new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 0.9 }, uInner: { value: radius * 0.9 }, uOuter: { value: radius * 1.4 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform float opacity; uniform float uInner; uniform float uOuter; varying vec3 vP;
      void main() {
        float r = length(vP.xy);
        float mid = (uInner + uOuter) * 0.5;
        float w = (uOuter - uInner) * 0.5;
        float band = exp(-pow((r - mid) / (w * 0.55), 2.0));
        float leading = smoothstep(mid - w, mid + w * 0.6, r);
        gl_FragColor = vec4(vec3(0.6, 0.85, 1.0) * band * (0.4 + 0.6 * leading) * opacity, 1.0);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockRing = new THREE.Mesh(new THREE.RingGeometry(radius * 0.9, radius * 1.4, 64), shockMat);
  shockRing.rotation.x = Math.PI / 2;

  // 1,400 swirling destruction debris particles
  const count = 1400;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const slots: DebrisSlot[] = [];

  for (let i = 0; i < count; i++) {
    const r = radius * (1.2 + rng() * 6.5);
    const angle = rng() * Math.PI * 2;
    const y = (rng() - 0.5) * radius * 1.8 * (r / (radius * 6));
    const col = new THREE.Color().setHSL(rng() < 0.55 ? 0.55 : 0.03, 0.85, 0.55 + rng() * 0.3);
    slots.push({
      r,
      angle,
      y,
      speed: 1.6 + rng() * 2.2,
      infall: 1.4 + rng() * 2.8,
      color: col,
    });
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  const debrisGeo = new THREE.BufferGeometry();
  debrisGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  debrisGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const debrisMat = new THREE.PointsMaterial({
    map: getSoftGlowTexture(),
    size: Math.max(0.45, radius * 0.08),
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const debrisPoints = new THREE.Points(debrisGeo, debrisMat);
  debrisPoints.frustumCulled = false;

  // The torus 'lensing halo' is retired: real screen-space lensing bends the background.
  lensingHalo.visible = false;
  group.add(horizon, disk, polarJet, shockRing, debrisPoints);

  let shockAge = 0;
  let burstCursor = 0;

  return {
    group,
    absorbDebrisBurst(worldPos: THREE.Vector3, colorHex = 0xff5a36) {
      const local = worldPos.clone().sub(group.position);
      const r = Math.max(radius * 1.4, Math.hypot(local.x, local.z));
      const baseAngle = Math.atan2(local.z, local.x);
      const c = new THREE.Color(colorHex);
      for (let k = 0; k < 90; k++) {
        const idx = (burstCursor + k) % count;
        const s = slots[idx];
        s.r = r * (0.85 + rng() * 0.35);
        s.angle = baseAngle + (rng() - 0.5) * 0.45;
        s.y = local.y + (rng() - 0.5) * 2.5;
        s.speed = 2.6 + rng() * 2.5;
        s.infall = 2.5 + rng() * 3.5;
        colors[idx * 3] = c.r;
        colors[idx * 3 + 1] = c.g;
        colors[idx * 3 + 2] = c.b;
      }
      burstCursor = (burstCursor + 90) % count;
      (debrisGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    },
    update(time: number, dt = 0.016) {
      horizonMat.uniforms.uTime.value = time;
      diskMat.uniforms.uTime.value = time;
      lensingHalo.rotation.y = time * 0.35;
      polarJet.rotation.y = -time * 0.8;
      jetMat.uniforms.uTime.value = time;

      shockAge += dt;
      if (shockAge < 2.2) {
        shockRing.visible = true;
        shockRing.scale.setScalar(1 + shockAge * 9.5);
        shockMat.uniforms.opacity.value = Math.max(0, 0.95 * (1 - shockAge / 2.2));
      } else {
        shockRing.visible = false;
      }

      const step = Math.min(0.05, Math.max(0.001, dt));
      for (let i = 0; i < count; i++) {
        const s = slots[i];
        const kepler = s.speed * (radius * 2.4) / Math.max(radius * 0.9, s.r);
        s.angle += kepler * step;
        s.r -= s.infall * step * (1 + (radius * 2.5) / Math.max(1, s.r));
        s.y *= 1 - 0.85 * step;

        if (s.r <= radius * 0.88) {
          s.r = radius * (3.8 + rng() * 4.5);
          s.y = (rng() - 0.5) * radius * 1.4;
        }
        positions[i * 3] = Math.cos(s.angle) * s.r;
        positions[i * 3 + 1] = s.y;
        positions[i * 3 + 2] = Math.sin(s.angle) * s.r;
      }
      (debrisGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    },
    dispose() {
      horizon.geometry.dispose();
      disk.geometry.dispose();
      lensingHalo.geometry.dispose();
      polarJet.geometry.dispose();
      shockRing.geometry.dispose();
      debrisGeo.dispose();
      horizonMat.dispose();
      diskMat.dispose();
      lensingHaloMat.dispose();
      jetMat.dispose();
      shockMat.dispose();
      debrisMat.dispose();
    },
  };
}
