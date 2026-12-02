import * as THREE from 'three';
import { hash01 } from '../visual/fx';
import type { LandingContact, LandingEvent } from './drakkenLanding';

/**
 * Weight on the ground: a soft contact shadow under every landed Drakken, and a plume of dust
 * (or cloud-deck spray on gas giants) each time one touches down or lifts off.
 */

const PUFFS = 10;
const PER_PUFF = 40;
const PUFF_LIFE = 3.2;
const MAX_SHADOWS = 16;

const SHADOW_VERT = /* glsl */ `
  attribute float aOpacity;
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    vUv = uv;
    vOpacity = aOpacity;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const SHADOW_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    float d = min(1.0, length(vUv - 0.5) * 2.0);
    float a = pow(1.0 - d, 2.2) * vOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }
`;

interface Puff {
  start: number;
  ground: THREE.Vector3;
  normal: THREE.Vector3;
  t1: THREE.Vector3;
  t2: THREE.Vector3;
  size: number;
  liftoff: boolean;
  color: THREE.Color;
}

const DUST_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aSize;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * 320.0 / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const DUST_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = (1.0 - smoothstep(0.0, 0.5, length(c))) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class LandingFx {
  public readonly group = new THREE.Group();
  /** All contact shadows in one instanced draw. */
  private readonly shadows: THREE.InstancedMesh;
  private readonly shadowSlots = new Map<string, number>();
  private readonly shadowOpacity = new Float32Array(MAX_SHADOWS);
  private readonly shadowOpacityAttr: THREE.InstancedBufferAttribute;
  private shadowsDirty = false;
  private readonly dummy = new THREE.Object3D();
  private readonly puffs: (Puff | null)[] = new Array(PUFFS).fill(null);
  private nextPuff = 0;
  private readonly dust: THREE.Points;
  private readonly pos = new Float32Array(PUFFS * PER_PUFF * 3);
  private readonly alpha = new Float32Array(PUFFS * PER_PUFF);
  private readonly color = new Float32Array(PUFFS * PER_PUFF * 3);
  private readonly sizes = new Float32Array(PUFFS * PER_PUFF);
  private readonly z = new THREE.Vector3(0, 0, 1);
  private lastTime = 0;

  constructor() {
    this.group.name = 'LANDING_FX';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.dust = new THREE.Points(
      g,
      new THREE.ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false }),
    );
    this.dust.frustumCulled = false;
    this.dust.visible = false;
    const sg = new THREE.PlaneGeometry(1, 1);
    this.shadowOpacityAttr = new THREE.InstancedBufferAttribute(this.shadowOpacity, 1);
    this.shadowOpacityAttr.setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('aOpacity', this.shadowOpacityAttr);
    this.shadows = new THREE.InstancedMesh(
      sg,
      new THREE.ShaderMaterial({
        vertexShader: SHADOW_VERT,
        fragmentShader: SHADOW_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      MAX_SHADOWS,
    );
    this.shadows.name = 'CONTACT_SHADOWS';
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.group.add(this.dust, this.shadows);
  }

  /** Contact shadow for one creature (call every frame for every landing-capable unit). */
  public updateShadow(id: string, contact: LandingContact | null, visible: boolean): void {
    let slot = this.shadowSlots.get(id);
    if (slot === undefined) {
      if (this.shadowSlots.size >= MAX_SHADOWS) return;
      slot = this.shadowSlots.size;
      this.shadowSlots.set(id, slot);
    }
    const weight = visible && contact ? contact.weight : 0;
    if (weight <= 0.01 || !contact) {
      this.shadowOpacity[slot] = 0;
      this.dummy.scale.setScalar(0);
    } else {
      this.dummy.position.copy(contact.ground).addScaledVector(contact.normal, 0.02);
      this.dummy.quaternion.setFromUnitVectors(this.z, contact.normal);
      this.dummy.scale.setScalar(contact.size * 1.5);
      this.shadowOpacity[slot] = 0.62 * weight;
    }
    this.dummy.updateMatrix();
    this.shadows.setMatrixAt(slot, this.dummy.matrix);
    this.shadows.count = this.shadowSlots.size;
    this.shadowsDirty = true;
  }

  /** Start a dust plume for a touchdown or lift-off. */
  public addEvent(e: LandingEvent, color: THREE.ColorRepresentation): void {
    const n = e.normal.clone().normalize();
    const t1 = new THREE.Vector3(0, 1, 0).cross(n);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
    t1.normalize();
    const t2 = n.clone().cross(t1).normalize();
    this.puffs[this.nextPuff] = {
      start: e.time,
      ground: e.ground.clone(),
      normal: n,
      t1,
      t2,
      size: e.size,
      liftoff: e.kind === 'liftoff',
      color: new THREE.Color(color),
    };
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
  }

  public update(simTime: number): void {
    if (this.shadowsDirty) {
      this.shadows.instanceMatrix.needsUpdate = true;
      this.shadowOpacityAttr.needsUpdate = true;
      this.shadowsDirty = false;
      let anyShadow = false;
      for (let i = 0; i < this.shadows.count; i++) if (this.shadowOpacity[i] > 0) anyShadow = true;
      this.shadows.visible = anyShadow;
    }
    if (simTime < this.lastTime - 0.5) this.puffs.fill(null); // restarted / scrubbed back
    this.lastTime = simTime;
    let any = false;
    const p = new THREE.Vector3();
    for (let k = 0; k < PUFFS; k++) {
      const puff = this.puffs[k];
      const age = puff ? simTime - puff.start : -1;
      for (let i = 0; i < PER_PUFF; i++) {
        const j = k * PER_PUFF + i;
        if (!puff || age < 0 || age > PUFF_LIFE) {
          this.alpha[j] = 0;
          continue;
        }
        any = true;
        const a = hash01(j * 13 + 5) * Math.PI * 2;
        const spd = 0.6 + hash01(j * 7 + 1);
        const travel = (1 - Math.exp(-age * 1.6)) / 1.6;
        const radial = puff.size * (0.35 + travel * spd * (puff.liftoff ? 0.9 : 1.4));
        const rise = puff.size * travel * (puff.liftoff ? 0.9 + hash01(j * 3) : 0.25 + hash01(j * 3) * 0.3);
        p.copy(puff.ground)
          .addScaledVector(puff.t1, Math.cos(a) * radial)
          .addScaledVector(puff.t2, Math.sin(a) * radial)
          .addScaledVector(puff.normal, rise);
        this.pos[j * 3] = p.x;
        this.pos[j * 3 + 1] = p.y;
        this.pos[j * 3 + 2] = p.z;
        this.alpha[j] = Math.min(1, age * 5) * Math.exp(-age * 1.3) * 0.55;
        this.sizes[j] = puff.size * (0.25 + travel * 0.5);
        this.color[j * 3] = puff.color.r;
        this.color[j * 3 + 1] = puff.color.g;
        this.color[j * 3 + 2] = puff.color.b;
      }
    }
    this.dust.visible = any;
    if (any) {
      const g = this.dust.geometry;
      g.getAttribute('position').needsUpdate = true;
      g.getAttribute('aAlpha').needsUpdate = true;
      g.getAttribute('aColor').needsUpdate = true;
      g.getAttribute('aSize').needsUpdate = true;
    }
  }

  public reset(): void {
    this.puffs.fill(null);
    this.shadowOpacity.fill(0);
    this.shadowsDirty = true;
  }

  public dispose(): void {
    this.shadows.geometry.dispose();
    (this.shadows.material as THREE.Material).dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
  }
}
