import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLUX_FIELD_GLSL, type EnvironmentField } from './environmentField';
import { STARSILK_LIGHTING_GLSL, type StellarLightRig } from './lightRig';
import { getSoftGlowTexture } from './renderBudget';
import { hash01 } from './fx';

/**
 * Real Distance (Visual Proposal #9): scale witnesses and depth layering.
 *  - Liner silhouettes of known size (400 m) give titans and worlds a readable scale.
 *  - Inhabited worlds carry lazy orbital traffic with blinking nav lights (distant activity).
 *  - A faint zodiacal dust band marks the ecliptic and catches forward-scattered starlight.
 */

export const LINER_LENGTH_METERS = 400;

/** A civilian liner silhouette, 1 unit long along +Z (scale to taste). */
export function createLinerGeometry(): THREE.BufferGeometry {
  const hull = new THREE.CapsuleGeometry(0.07, 0.75, 4, 8).rotateX(Math.PI / 2);
  const ring = new THREE.TorusGeometry(0.12, 0.022, 6, 16).translate(0, 0, -0.12);
  const fin = new THREE.BoxGeometry(0.02, 0.16, 0.22).translate(0, 0.1, -0.32);
  const drive = new THREE.CylinderGeometry(0.05, 0.08, 0.12, 8).rotateX(Math.PI / 2).translate(0, 0, -0.47);
  const parts = [hull, ring, fin, drive].map((g) => (g.index ? g.toNonIndexed() : g));
  parts.forEach((g) => {
    g.deleteAttribute('uv');
  });
  const merged = mergeGeometries(parts, false)!;
  merged.computeVertexNormals();
  return merged;
}

export interface TrafficLane {
  center: THREE.Vector3;
  radius: number;
  tilt: number;
  phase: number;
  speed: number;
}

/** Instanced orbital traffic (one draw for hulls, one for nav lights). */
export class OrbitalTraffic {
  public readonly group = new THREE.Group();
  private readonly hulls: THREE.InstancedMesh;
  private readonly lights: THREE.Points;
  private readonly lightPos: Float32Array;
  private lanes: TrafficLane[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(private readonly capacity = 24, private readonly shipLength = 0.22) {
    const geo = createLinerGeometry();
    this.hulls = new THREE.InstancedMesh(
      geo,
      new THREE.MeshStandardMaterial({ color: 0xc9d4e2, roughness: 0.45, metalness: 0.6, emissive: 0x1a2a40, emissiveIntensity: 0.4 }),
      capacity,
    );
    this.hulls.count = 0;
    this.hulls.frustumCulled = false;
    this.hulls.name = 'SCALE_WITNESS_TRAFFIC';
    this.lightPos = new Float32Array(capacity * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.lightPos, 3));
    this.lights = new THREE.Points(
      lg,
      new THREE.PointsMaterial({
        map: getSoftGlowTexture(),
        color: 0x9fe8ff,
        size: shipLength * 1.6,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.lights.frustumCulled = false;
    this.group.add(this.hulls, this.lights);
  }

  public setLanes(lanes: TrafficLane[]): void {
    this.lanes = lanes.slice(0, this.capacity);
    this.hulls.count = this.lanes.length;
    this.lights.geometry.setDrawRange(0, this.lanes.length);
  }

  public update(time: number): void {
    const p = new THREE.Vector3();
    const ahead = new THREE.Vector3();
    this.lanes.forEach((lane, i) => {
      const at = (t: number, out: THREE.Vector3) => {
        const a = lane.phase + t * lane.speed;
        out.set(Math.cos(a) * lane.radius, 0, Math.sin(a) * lane.radius);
        out.applyAxisAngle(new THREE.Vector3(1, 0, 0), lane.tilt).add(lane.center);
        return out;
      };
      at(time, p);
      at(time + 0.05, ahead);
      this.dummy.position.copy(p);
      this.dummy.lookAt(ahead);
      this.dummy.scale.setScalar(this.shipLength);
      this.dummy.updateMatrix();
      this.hulls.setMatrixAt(i, this.dummy.matrix);
      // Nav light blinks on its own deterministic rhythm.
      const blink = Math.sin(time * 3.1 + i * 1.7) > 0.6 ? 1 : 0;
      this.lightPos[i * 3] = blink ? p.x : 1e9;
      this.lightPos[i * 3 + 1] = p.y;
      this.lightPos[i * 3 + 2] = p.z;
    });
    this.hulls.instanceMatrix.needsUpdate = true;
    this.lights.geometry.getAttribute('position').needsUpdate = true;
  }

  public dispose(): void {
    this.hulls.geometry.dispose();
    (this.hulls.material as THREE.Material).dispose();
    this.lights.geometry.dispose();
    (this.lights.material as THREE.Material).dispose();
  }
}

/** Deterministic lanes around a body (count, radius multiple of body radius). */
export function lanesForBody(center: THREE.Vector3, bodyRadius: number, seed: number, count = 3): TrafficLane[] {
  return Array.from({ length: count }, (_, i) => ({
    center,
    radius: bodyRadius * (1.45 + hash01(seed + i * 13) * 0.9),
    tilt: (hash01(seed + i * 29) - 0.5) * 1.1,
    phase: hash01(seed + i * 7) * Math.PI * 2,
    speed: (0.12 + hash01(seed + i * 3) * 0.12) * (hash01(seed + i * 5) > 0.5 ? 1 : -1),
  }));
}

/** Faint zodiacal dust band in the ecliptic plane, lit by forward scattering from the stars. */
export function createZodiacalBand(radius: number, rig: StellarLightRig, field: EnvironmentField | null): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...rig.uniforms,
      ...(field ? field.uniforms : {}),
      uRadius: { value: radius },
      uHasField: { value: field ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${STARSILK_LIGHTING_GLSL}
      ${field ? FLUX_FIELD_GLSL : ''}
      uniform float uRadius;
      uniform int uHasField;
      varying vec3 vW;
      void main() {
        if (uSsStarCount <= 0) discard;
        vec3 star = uSsStarPos[0];
        float r = length(vW.xz - star.xz) / uRadius;
        // Inner clearing near the star, exponential fall-off outward.
        float density = smoothstep(0.04, 0.16, r) * exp(-r * 3.2);
        ${field ? 'density *= 0.75 + 0.25 * sin(length(ffTurbulence(vW * 0.15)) * 6.0);' : ''}
        vec3 v = normalize(vW - cameraPosition);
        vec3 toStar = normalize(star - vW);
        float mu = dot(v, toStar);
        float g = 0.62;
        float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.08 + 0.02;
        // Fade when viewed exactly edge-on so the plane never shows as a hard line.
        float facing = smoothstep(0.02, 0.18, abs(normalize(cameraPosition - vW).y));
        vec3 col = uSsStarColor[0] * density * phase * facing * 0.35;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 96).rotateX(-Math.PI / 2), material);
  mesh.name = 'ZODIACAL_BAND';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}
