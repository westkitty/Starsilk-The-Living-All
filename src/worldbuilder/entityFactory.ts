import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { attachScreenSizeLod, dominantEmissive, optimizeModelForRendering, stripContextNodes } from '../visual/renderBudget';
import { applyMaterialStandard, materialFamilyFor, type EmissiveChannel } from '../visual/materialStandard';
import { getDraxisEntry, type DraxisSemanticAnimation } from '../draxis/draxisRegistry';
import { DraxisAnimator } from '../draxis/draxisAnimator';
import {
  ShardlingAnimator,
  SpacecraftMechanicalAnimator,
  type EntityAnimatorHandle,
} from '../cartographer/entityArticulation';
import type { SceneEntityConfig } from './types';

export interface LoadedEntityVisual {
  group: THREE.Group;
  animator: EntityAnimatorHandle | null;
  /** Functional emitters (material standard) whose glow follows activity. */
  emissiveChannels: EmissiveChannel[];
  dispose(): void;
}

const gltfLoader = new GLTFLoader();

function buildShardlingRig(assetId: string): THREE.Group {
  const g = new THREE.Group();
  const isArchivist = assetId === 'char_shardling_archivist';
  const bodyMat = new THREE.MeshStandardMaterial({
    color: isArchivist ? 0x1e293b : 0x0f172a,
    roughness: 0.35,
    metalness: 0.45,
  });
  const maskMat = new THREE.MeshStandardMaterial({
    color: isArchivist ? 0x7dd3fc : 0xfbbf24,
    emissive: isArchivist ? 0x0284c7 : 0xd97706,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const cloakMat = new THREE.MeshStandardMaterial({
    color: isArchivist ? 0x0c4a6e : 0x334155,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  const pelvisPivot = new THREE.Group();
  pelvisPivot.name = 'pelvisPivot';

  const torsoPivot = new THREE.Group();
  torsoPivot.name = 'torsoPivot';
  const torso = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), bodyMat);
  torso.scale.set(0.85, 1.45, 0.7);
  torsoPivot.add(torso);

  const cloakPivot = new THREE.Group();
  cloakPivot.name = 'cloakPivot';
  cloakPivot.position.y = -0.35;
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 6, 1, true), cloakMat);
  cloakPivot.add(cloak);

  const headPivot = new THREE.Group();
  headPivot.name = 'headPivot';
  headPivot.position.y = 0.85;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), maskMat);
  headPivot.add(head);

  const haloPivot = new THREE.Group();
  haloPivot.name = 'haloPivot';
  haloPivot.position.y = 0.9;
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 6, 20), maskMat);
  halo.rotation.x = Math.PI / 3;
  haloPivot.add(halo);

  torsoPivot.add(cloakPivot, headPivot, haloPivot);
  pelvisPivot.add(torsoPivot);
  g.add(pelvisPivot);
  return g;
}

function buildModularCraft(assetId: string): {
  group: THREE.Group;
  isShardling: boolean;
} {
  if (assetId.startsWith('char_shardling')) {
    return { group: buildShardlingRig(assetId), isShardling: true };
  }
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: assetId.startsWith('adm_') ? 0x1e293b : assetId.startsWith('orb_') ? 0x334155 : 0x475569,
    metalness: 0.65,
    roughness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: assetId.startsWith('adm_') ? 0x991b1b : 0x94a3b8,
    metalness: 0.5,
    roughness: 0.4,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: assetId.startsWith('adm_') ? 0xf43f5e : 0x38bdf8,
    emissive: assetId.startsWith('adm_') ? 0xf43f5e : 0x38bdf8,
    emissiveIntensity: 2.0,
  });

  if (assetId.startsWith('orb_')) {
    // Orbital Defense Bastion / Transit Relay with docking ring + spine + beacons
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.16, 8, 28), hullMat);
    ring.name = 'dockRing';
    ring.rotation.x = Math.PI / 2;
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 3.0, 8), trimMat);
    spine.name = 'spine';
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glowMat);
    beacon.name = 'beacon';
    beacon.position.y = 1.65;
    g.add(ring, spine, beacon);
  } else if (assetId.startsWith('adm_')) {
    // Administration Military Frigate / Bastion Cruiser
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 3.2), hullMat);
    hull.name = 'hull';
    const prow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.2, 4), trimMat);
    prow.name = 'prow';
    prow.rotation.x = Math.PI / 2;
    prow.position.z = 2.1;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.9), trimMat);
    wings.name = 'wings';
    wings.position.z = -0.3;
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.32, 0.5, 8), glowMat);
    engine.name = 'engine';
    engine.rotation.x = Math.PI / 2;
    engine.position.z = -1.75;
    g.add(hull, prow, wings, engine);
  } else {
    // Civilian Evac Liner / Bulk Freighter
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 2.8, 10), hullMat);
    hull.name = 'hull';
    hull.rotation.x = Math.PI / 2;
    const pods = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 1.3), trimMat);
    pods.name = 'cargoPods';
    const drive = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), glowMat);
    drive.name = 'driveThruster';
    drive.position.z = -1.55;
    g.add(hull, pods, drive);
  }
  return { group: g, isShardling: false };
}

export async function loadWorldbuilderEntity(
  cfg: SceneEntityConfig,
  externalGlbUrl?: string,
): Promise<LoadedEntityVisual> {
  const group = new THREE.Group();
  group.name = `ENTITY_${cfg.id}`;

  let animator: EntityAnimatorHandle | null = null;
  let emissiveChannels: EmissiveChannel[] = [];

  if (cfg.kind === 'drakken' || externalGlbUrl) {
    const entry = getDraxisEntry(cfg.assetId);
    const url = externalGlbUrl || entry?.glbPath;
    if (url) {
      try {
        const gltf: GLTF = await gltfLoader.loadAsync(url);
        stripContextNodes(gltf.scene);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(0.1, size.x, size.y, size.z);
        const norm = 3.2 / maxDim;
        gltf.scene.scale.setScalar(norm);
        group.add(gltf.scene);
        optimizeModelForRendering(gltf.scene, gltf.animations);
        emissiveChannels = applyMaterialStandard(
          gltf.scene,
          cfg.kind === 'drakken' ? materialFamilyFor(entry?.family, entry?.visualContract?.materials) : 'machine',
        );

        // External non-Drakken GLBs receive neutral_external so they only play embedded clips
        const profile =
          cfg.kind === 'drakken'
            ? entry?.animationProfile || 'orbital_titan'
            : 'neutral_external';
        const drxAnimator = new DraxisAnimator(profile);
        drxAnimator.setCanonicalScale(cfg.kind === 'drakken' ? entry?.visualContract?.canonicalScaleMeters : undefined);
        drxAnimator.bind(gltf.scene, gltf.animations);
        attachScreenSizeLod(group, gltf.scene, { impostorColor: dominantEmissive(gltf.scene) });
        if (cfg.animationState) {
          drxAnimator.selectSemantic(cfg.animationState as DraxisSemanticAnimation);
        }
        animator = drxAnimator;
      } catch {
        const fallback = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.2, 1),
          new THREE.MeshStandardMaterial({ color: 0xe11d48, wireframe: true }),
        );
        group.add(fallback);
      }
    }
  } else {
    const { group: craft, isShardling } = buildModularCraft(cfg.assetId);
    group.add(craft);
    emissiveChannels = applyMaterialStandard(craft, isShardling ? 'crystal' : 'machine');
    animator = isShardling
      ? new ShardlingAnimator(craft)
      : new SpacecraftMechanicalAnimator(craft);
    if (cfg.animationState) {
      animator.selectSemantic(cfg.animationState as DraxisSemanticAnimation);
    }
  }

  return {
    group,
    animator,
    emissiveChannels,
    dispose() {
      animator?.dispose();
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry?.dispose();
          const m = (obj as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
          else m?.dispose();
        }
      });
    },
  };
}
