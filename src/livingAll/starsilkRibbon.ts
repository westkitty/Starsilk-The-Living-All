import * as THREE from 'three';

const STARSILK_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// BrandKit-grounded Azure Barcode Ribbon shader:
// uv.x = 0 (outer space) -> 1 (host star center).
// Shifting uTime positively moves barcode bands strictly INWARD (uv.x -> 1).
const STARSILK_FRAG = `
  uniform float uTime;
  uniform float uWithdraw;
  varying vec2 vUv;

  float hash1(float n) {
    return fract(sin(n) * 43758.5453123);
  }

  void main() {
    // Advance barcode coordinates inward toward stellar center
    float coord = vUv.x * 85.0 - uTime * 3.8;
    float cell = floor(coord);
    float barA = step(0.32, hash1(cell));
    float barB = step(0.65, hash1(cell * 1.73 + 7.1));
    float fine = step(0.45, fract(coord * 2.0));

    vec3 deepCobalt = vec3(0.024, 0.23, 0.48);
    vec3 azureMid   = vec3(0.0, 0.66, 1.0);
    vec3 brightCyan = vec3(0.48, 0.96, 1.0);

    vec3 col = mix(deepCobalt, azureMid, barA);
    col = mix(col, brightCyan, barB * (0.65 + 0.35 * fine));

    // Soft ribbon edge fade + inward core brightening
    float edgeFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    float tailFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x) * 0.2);
    float alpha = edgeFade * tailFade * (0.45 + 0.55 * barA) * (1.0 - uWithdraw);

    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col * (1.2 + barB * 0.5), alpha);
  }
`;

export interface StarsilkRibbonRig {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  setWithdrawn(withdraw01: number): void;
  update(time: number, starCenter: THREE.Vector3): void;
  dispose(): void;
}

/**
 * Creates an undulating 3D azure barcode Starsilk ribbon spiraling inward
 * toward the host star's center.
 */
export function createStarsilkRibbon(starRadius: number, seed = 1): StarsilkRibbonRig {
  const group = new THREE.Group();
  group.name = 'STARSILK_AZURE_RIBBON';

  const points: THREE.Vector3[] = [];
  const segs = 120;
  const outerR = Math.max(starRadius * 3.6, 36);
  const innerR = Math.max(0.5, starRadius * 0.15);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = outer -> 1 = stellar center
    const r = THREE.MathUtils.lerp(outerR, innerR, t);
    const angle = t * Math.PI * 3.5 + seed * 1.3;
    const y = Math.sin(t * Math.PI * 5.0 + seed) * (1 - t) * 4.5;
    points.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }

  const curve = new THREE.CatmullRomCurve3(points);
  const ribbonGeo = new THREE.BufferGeometry();
  const width = 1.35;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    const twist = t * Math.PI * 2.5;
    const up = new THREE.Vector3(Math.sin(twist) * 0.35, Math.cos(twist), 0.2).normalize();
    const side = new THREE.Vector3().crossVectors(tangent, up).normalize().multiplyScalar(width * 0.5 * (1 - t * 0.45));

    const a = p.clone().add(side);
    const b = p.clone().sub(side);
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    uvs.push(t, 0, t, 1);

    if (i < segs) {
      const idx = i * 2;
      indices.push(idx, idx + 1, idx + 2, idx + 1, idx + 3, idx + 2);
    }
  }

  ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  ribbonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  ribbonGeo.setIndex(indices);
  ribbonGeo.computeVertexNormals();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWithdraw: { value: 0 },
    },
    vertexShader: STARSILK_VERT,
    fragmentShader: STARSILK_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(ribbonGeo, material);
  group.add(mesh);

  return {
    group,
    material,
    setWithdrawn(w: number) {
      material.uniforms.uWithdraw.value = Math.max(0, Math.min(1, w));
      group.visible = w < 0.99;
    },
    update(time: number, starCenter: THREE.Vector3) {
      group.position.copy(starCenter);
      material.uniforms.uTime.value = time;
    },
    dispose() {
      ribbonGeo.dispose();
      material.dispose();
    },
  };
}
