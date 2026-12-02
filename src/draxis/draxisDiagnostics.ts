import * as THREE from 'three';
import type { DraxisModelEntry } from './draxisRegistry';

export type DraxisDiagnosticMode =
  | 'textured'
  | 'clay'
  | 'silhouette'
  | 'wireframe'
  | 'normals'
  | 'bbox'
  | 'sockets'
  | 'skeleton';

export type DraxisIsolationMode =
  | 'full'
  | 'creature_and_effects'
  | 'creature_only'
  | 'effects_only'
  | 'environment_only';

export type DraxisCameraPreset =
  | 'three_quarter'
  | 'front'
  | 'rear'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'reset';

export type DraxisLightingPreset = 'in_situ' | 'studio' | 'unfallen_star' | 'eclipse_crimson' | 'neutral_flat';

/**
 * Non-destructive diagnostic overlays, material inspection overrides,
 * camera presets, and lighting configurations for DRAXIS.
 */
export class DraxisDiagnosticsController {
  private originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private clayMat = new THREE.MeshStandardMaterial({ color: 0xb8b2a8, roughness: 0.72, metalness: 0.05 });
  private silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x05070b });
  private wireframeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
  private normalsMat = new THREE.MeshNormalMaterial();

  public readonly overlayGroup = new THREE.Group();
  private boxHelper: THREE.Box3Helper | null = null;
  private socketGroup = new THREE.Group();
  private skeletonHelper: THREE.SkeletonHelper | null = null;

  constructor() {
    this.overlayGroup.name = 'DRAXIS_DIAGNOSTIC_OVERLAYS';
    this.overlayGroup.add(this.socketGroup);
  }

  public captureOriginals(root: THREE.Object3D): void {
    this.originalMaterials.clear();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        this.originalMaterials.set(m, m.material);
      }
    });
  }

  public applyMode(mode: DraxisDiagnosticMode, root: THREE.Object3D | null, entry?: DraxisModelEntry): void {
    this.clearOverlays();
    if (!root) return;

    // Restore original materials before applying new override
    for (const [mesh, mat] of this.originalMaterials.entries()) {
      mesh.material = mat;
    }

    if (mode === 'clay') {
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.clayMat;
      });
    } else if (mode === 'silhouette') {
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.silhouetteMat;
      });
    } else if (mode === 'wireframe') {
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.wireframeMat;
      });
    } else if (mode === 'normals') {
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.normalsMat;
      });
    } else if (mode === 'bbox') {
      const box = new THREE.Box3().setFromObject(root);
      this.boxHelper = new THREE.Box3Helper(box, 0x38bdf8);
      this.overlayGroup.add(this.boxHelper);
    } else if (mode === 'sockets' && entry) {
      root.updateMatrixWorld(true);
      for (const [slot, def] of Object.entries(entry.sockets)) {
        const node = root.getObjectByName(`SOCKET_${slot}`);
        const pos = new THREE.Vector3();
        if (node) {
          node.getWorldPosition(pos);
        } else {
          pos.set(...def.position).applyMatrix4(root.matrixWorld);
        }
        const marker = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.22, 0),
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true }),
        );
        marker.position.copy(pos);
        this.socketGroup.add(marker);

        const dir = new THREE.Vector3(...def.direction).normalize();
        const arrow = new THREE.ArrowHelper(dir, pos, 0.9, 0xf43f5e, 0.25, 0.15);
        this.socketGroup.add(arrow);
      }
    } else if (mode === 'skeleton') {
      this.skeletonHelper = new THREE.SkeletonHelper(root);
      this.overlayGroup.add(this.skeletonHelper);
    }
  }

  public clearOverlays(): void {
    if (this.boxHelper) {
      this.overlayGroup.remove(this.boxHelper);
      this.boxHelper.dispose();
      this.boxHelper = null;
    }
    if (this.skeletonHelper) {
      this.overlayGroup.remove(this.skeletonHelper);
      this.skeletonHelper.dispose();
      this.skeletonHelper = null;
    }
    while (this.socketGroup.children.length > 0) {
      const obj = this.socketGroup.children[0];
      this.socketGroup.remove(obj);
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          (c as THREE.Mesh).geometry?.dispose();
          const mat = (c as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        }
      });
    }
  }

  public dispose(): void {
    this.clearOverlays();
    this.originalMaterials.clear();
    this.clayMat.dispose();
    this.silhouetteMat.dispose();
    this.wireframeMat.dispose();
    this.normalsMat.dispose();
  }
}

export function getCameraOffsetForPreset(preset: DraxisCameraPreset, radius: number): THREE.Vector3 {
  const d = Math.max(3.5, radius * 2.5);
  switch (preset) {
    case 'front':
      return new THREE.Vector3(0, d * 0.12, d);
    case 'rear':
      return new THREE.Vector3(0, d * 0.12, -d);
    case 'left':
      return new THREE.Vector3(-d, d * 0.12, 0);
    case 'right':
      return new THREE.Vector3(d, d * 0.12, 0);
    case 'top':
      return new THREE.Vector3(0, d * 1.15, 0.01);
    case 'bottom':
      return new THREE.Vector3(0, -d * 1.15, 0.01);
    case 'three_quarter':
    case 'reset':
    default:
      return new THREE.Vector3(d * 0.75, d * 0.48, d * 0.85);
  }
}
