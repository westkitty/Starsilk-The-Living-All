import * as THREE from 'three';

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

// Persistent Black Hole gravitational lensing & dark photon ring shader (NOT a supernova)
const BH_FRAG = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vNormal), viewDir));
    float photonRing = pow(max(0.0, 1.0 - ndv), 5.0);
    float shimmer = 0.8 + 0.2 * sin(uTime * 3.0 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
    vec3 col = mix(vec3(0.0, 0.0, 0.0), vec3(0.38, 0.72, 1.0) * shimmer, photonRing);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface BlackHoleRig {
  group: THREE.Group;
  update(time: number): void;
  dispose(): void;
}

export function createBlackHoleRig(radius: number, position: [number, number, number]): BlackHoleRig {
  const group = new THREE.Group();
  group.name = 'COLLAPSED_BLACK_HOLE';
  group.position.set(...position);

  const horizonMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: BH_VERT,
    fragmentShader: BH_FRAG,
  });
  const horizon = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.82, 48, 32), horizonMat);

  const lensingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lensingRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.45, radius * 0.09, 10, 64), lensingMat);
  lensingRing.rotation.x = Math.PI / 2 - 0.15;

  group.add(horizon, lensingRing);

  return {
    group,
    update(time: number) {
      horizonMat.uniforms.uTime.value = time;
      lensingRing.rotation.z = time * 0.6;
    },
    dispose() {
      horizon.geometry.dispose();
      lensingRing.geometry.dispose();
      horizonMat.dispose();
      lensingMat.dispose();
    },
  };
}
