import * as THREE from 'three';
import { StarsilkFx, type FxKind } from '../visual/fx';
import type { EnvironmentField } from '../visual/environmentField';

/**
 * Multi-space causal VFX controller for Worldbuilder entities, now built on the shared
 * particle language (Visual Proposal #5): deterministic GPU particles with the entity's
 * registry effect grammar, carried by the scene's Flux Field. The creature-local halo ring
 * stays attached to the entity; world-space particles evolve without double-scaling.
 */
export class WorldbuilderCausalEffect {
  public readonly worldGroup = new THREE.Group();
  private fx: StarsilkFx;
  private ringMesh: THREE.Mesh;
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(colorHex = '#38bdf8', count = 96, kind: FxKind | string = 'genesis_pulse', field: EnvironmentField | null = null, seed = 1) {
    const primary = new THREE.Color(colorHex);
    const secondary = primary.clone().lerp(new THREE.Color(0xffffff), 0.45);
    this.fx = new StarsilkFx({ kind, count, primary, secondary, field, seed });

    this.ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.45, 32),
      new THREE.MeshBasicMaterial({
        color: primary,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.worldGroup.add(this.fx.object, this.ringMesh);
  }

  public update(
    _dt: number,
    time: number,
    originWorld: THREE.Vector3,
    enabled: boolean,
    intensity: number,
    reach: number,
    colorHex?: string,
  ): void {
    this.worldGroup.visible = enabled;
    if (!enabled) return;
    if (colorHex) {
      const c = new THREE.Color(colorHex);
      this.fx.setColors(c, c.clone().lerp(new THREE.Color(0xffffff), 0.45));
      (this.ringMesh.material as THREE.MeshBasicMaterial).color.copy(c);
    }
    this.ringMesh.position.copy(originWorld);
    this.ringMesh.scale.setScalar((1 + Math.sin(time * 3.0) * 0.18) * reach);
    (this.ringMesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.55, 0.2 * intensity);
    this.fx.update({
      time,
      origin: originWorld,
      direction: this.up,
      activity: Math.min(1, 0.35 + 0.65 * intensity),
      intensity: Math.min(2, 0.6 + intensity * 0.6),
      reach: 2.2 * reach,
      size: 0.16,
    });
  }

  public dispose(): void {
    this.fx.dispose();
    this.ringMesh.geometry.dispose();
    (this.ringMesh.material as THREE.Material).dispose();
  }
}
