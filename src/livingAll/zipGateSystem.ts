import * as THREE from 'three';
import type { ZipGateConfig, ZipGateState } from './locationTypes';

const PORTAL_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Volumetric swirling Hookshot portal shader (not a static flat disk)
const PORTAL_FRAG = `
  uniform float uTime;
  uniform float uActive;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c) * 2.0;
    if (r > 1.0) discard;

    float ang = atan(c.y, c.x);
    float swirl = sin(ang * 5.0 - uTime * 3.5 + r * 12.0) * 0.5 + 0.5;
    float depthRing = sin(r * 18.0 - uTime * 4.5) * 0.5 + 0.5;
    float core = (1.0 - smoothstep(0.0, 0.45, r));
    float rim = smoothstep(0.7, 0.98, r);

    vec3 col = mix(uColor * 0.35, vec3(0.65, 0.96, 1.0), swirl * 0.55 + depthRing * 0.35 + core * 0.5);
    float alpha = (0.35 + swirl * 0.35 + rim * 0.45) * uActive * (1.0 - smoothstep(0.92, 1.0, r));
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export interface ZipGateRig {
  cfg: ZipGateConfig;
  group: THREE.Group;
  portalMat: THREE.ShaderMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  update(time: number): void;
  setState(state: ZipGateState): void;
  dispose(): void;
}

export function createZipGateRig(cfg: ZipGateConfig): ZipGateRig {
  const group = new THREE.Group();
  group.name = `ZIP_GATE_${cfg.id}`;
  group.position.set(...cfg.position);
  group.rotation.set(
    THREE.MathUtils.degToRad(cfg.rotationDeg[0]),
    THREE.MathUtils.degToRad(cfg.rotationDeg[1]),
    THREE.MathUtils.degToRad(cfg.rotationDeg[2]),
  );
  group.scale.setScalar(cfg.scale);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.28 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.24, 10, 36), frameMat);
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.12, 8, 36), frameMat);
  group.add(ring, outerRing);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.8,
  });

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.1, 0.55), frameMat);
    pylon.position.set(Math.cos(a) * 2.9, Math.sin(a) * 2.9, 0);
    pylon.rotation.z = a + Math.PI / 2;
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), beaconMat);
    beacon.position.set(Math.cos(a) * 3.45, Math.sin(a) * 3.45, 0);
    group.add(pylon, beacon);
  }

  const portalMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uActive: { value: cfg.state === 'active' || cfg.state === 'traversal' ? 1 : cfg.state === 'preparing' || cfg.state === 'activating' ? 0.5 : 0 },
      uColor: { value: new THREE.Color(cfg.state === 'unavailable' ? 0xef4444 : 0x00b4ff) },
    },
    vertexShader: PORTAL_VERT,
    fragmentShader: PORTAL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 5.0), portalMat);
  group.add(portal);

  const setState = (state: ZipGateState) => {
    cfg.state = state;
    const activeVal =
      state === 'traversal' ? 1.35 : state === 'active' ? 1.0 : state === 'activating' || state === 'preparing' ? 0.45 : 0.0;
    portalMat.uniforms.uActive.value = activeVal;
    const col = state === 'unavailable' ? 0xef4444 : state === 'traversal' ? 0xa5f3fc : 0x00b4ff;
    portalMat.uniforms.uColor.value.setHex(col);
    beaconMat.color.setHex(col);
    beaconMat.emissive.setHex(col);
    beaconMat.emissiveIntensity = state === 'inactive' ? 0.2 : 1.8;
  };

  setState(cfg.state);

  return {
    cfg,
    group,
    portalMat,
    beaconMat,
    setState,
    update(time: number) {
      portalMat.uniforms.uTime.value = time;
      outerRing.rotation.z = time * (cfg.state === 'traversal' ? 0.9 : 0.2);
    },
    dispose() {
      ring.geometry.dispose();
      outerRing.geometry.dispose();
      portal.geometry.dispose();
      frameMat.dispose();
      beaconMat.dispose();
      portalMat.dispose();
    },
  };
}

/**
 * Validates Hookshot network links and performs state-preserving traversal
 * of an entity from a source Zip Gate to its linked destination gate.
 */
export function validateHookshotNetwork(gates: ZipGateConfig[]): { valid: boolean; errors: string[] } {
  const ids = new Set(gates.map((g) => g.id));
  const errors: string[] = [];
  for (const g of gates) {
    if (g.linkedGateId && !ids.has(g.linkedGateId)) {
      errors.push(`Gate ${g.id} links to missing gate ${g.linkedGateId}`);
    }
    if (g.linkedGateId === g.id) {
      errors.push(`Gate ${g.id} cannot link to itself`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function traverseHookshotGate(
  sourceGate: ZipGateConfig,
  allGates: ZipGateConfig[],
): { ok: boolean; destinationGate?: ZipGateConfig; reason?: string } {
  if (sourceGate.state === 'unavailable' || sourceGate.state === 'inactive') {
    return { ok: false, reason: `Gate ${sourceGate.name} is ${sourceGate.state}.` };
  }
  if (!sourceGate.linkedGateId) {
    return { ok: false, reason: `Gate ${sourceGate.name} has no linked destination.` };
  }
  const dest = allGates.find((g) => g.id === sourceGate.linkedGateId);
  if (!dest || dest.state === 'unavailable' || dest.state === 'inactive') {
    return { ok: false, reason: 'Destination gate is unavailable.' };
  }
  return { ok: true, destinationGate: dest };
}
