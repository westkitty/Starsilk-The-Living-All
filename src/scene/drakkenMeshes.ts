import * as THREE from 'three';
import { attachScreenSizeLod, dominantEmissive, optimizeModelForRendering, stripContextNodes } from '../visual/renderBudget';
import type { EmissiveChannel } from '../visual/materialStandard';
import { getDraxisEntry } from '../draxis/draxisRegistry';

/**
 * Shared Light and Matter hook: the owning scene applies the material standard and its
 * light rig to every loaded canon Drakken, returning the functional emissive channels.
 */
let drakkenMaterialHook: ((root: THREE.Object3D, strainId: string) => EmissiveChannel[]) | null = null;
export function setDrakkenMaterialHook(hook: ((root: THREE.Object3D, strainId: string) => EmissiveChannel[]) | null): void {
  drakkenMaterialHook = hook;
}

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DrakkenStrainId, DrakkenUnitState } from '../sim/forceComposition';
import {
  DrakkenAssetEntry,
  DrakkenAttachmentSlot,
  getAssetById,
  getDefaultAssetForStrain,
} from './drakkenRegistry';
import { DrakkenAnimator } from './drakkenAnimator';

const sharedGltfLoader = new GLTFLoader();

export interface DrakkenVisualHandle {
  strainId: DrakkenStrainId;
  activeAssetId: string;
  loadingState: 'loading' | 'ready' | 'fallback';
  group: THREE.Group;
  hitMesh: THREE.Object3D;
  update(unit: DrakkenUnitState, simTime: number, dt: number): void;
  swapAsset(assetId: string): Promise<void>;
  getAttachmentWorldPosition(slot: DrakkenAttachmentSlot, out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

type BaseDrakkenHandle = Omit<
  DrakkenVisualHandle,
  'activeAssetId' | 'loadingState' | 'swapAsset' | 'getAttachmentWorldPosition' | 'dispose'
>;

function makeMat(
  color: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
  roughness = 0.55,
  metalness = 0.25,
  opacity = 1.0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness,
    metalness,
    transparent: opacity < 1.0,
    opacity,
    envMapIntensity: 0.0,
  });
}

function tagHitMesh(obj: THREE.Object3D, strainId: DrakkenStrainId): THREE.Object3D {
  obj.userData = { kind: 'drakken', strainId };
  return obj;
}

function buildTremorhound(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const obsidian = makeMat(0x1b2029, 0x050910, 0.1, 0.72, 0.35);
  const cyanGlow = makeMat(0x28c8ff, 0x18aaff, 1.4, 0.2, 0.1);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 1.9), obsidian);
  group.add(torso);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.95, 5), obsidian);
  head.rotation.x = Math.PI / 2;
  head.position.set(0, 0.12, 1.28);
  group.add(head);

  // Cyan seismic brow glyph
  const glyph = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 20), cyanGlow);
  glyph.position.set(0, 0.32, 1.12);
  glyph.rotation.x = Math.PI * 0.35;
  group.add(glyph);

  // 4 low legs with blue-lit claws
  const legOffsets: [number, number, number][] = [
    [-0.5, -0.45, 0.65],
    [0.5, -0.45, 0.65],
    [-0.5, -0.45, -0.65],
    [0.5, -0.45, -0.65],
  ];
  for (const [lx, ly, lz] of legOffsets) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.72, 6), obsidian);
    leg.position.set(lx, ly, lz);
    group.add(leg);
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 4), cyanGlow);
    claw.rotation.x = Math.PI / 2;
    claw.position.set(lx, ly - 0.35, lz + 0.12);
    group.add(claw);
  }

  // Seismic ground pulse ring
  const pulseRing = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.32, 32),
    new THREE.MeshBasicMaterial({
      color: 0x38c8ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  pulseRing.rotation.x = Math.PI / 2;
  pulseRing.position.y = -0.78;
  group.add(pulseRing);

  const hitMesh = tagHitMesh(torso, '005_tremorhound');
  return {
    strainId: '005_tremorhound',
    group,
    hitMesh,
    update(_unit, simTime) {
      const s = 1 + ((simTime * 1.4) % 1) * 0.9;
      pulseRing.scale.set(s, s, 1);
      (pulseRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.65 * (1 - ((simTime * 1.4) % 1)));
    },
  };
}

function buildQuarrymind(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const stone = makeMat(0x7c756c, 0x181512, 0.08, 0.9, 0.08);
  const droneMat = makeMat(0x9a8fb8, 0x3b3154, 0.45, 0.55, 0.2);

  // Heavy mineralized quadruped + dorsal quarry dome
  const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 1), stone);
  body.scale.set(1.0, 0.85, 1.35);
  group.add(body);

  const quarryDome = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.95, 0.55, 6), stone);
  quarryDome.position.set(0, 0.72, -0.1);
  group.add(quarryDome);

  for (const [lx, lz] of [
    [-0.68, 0.78],
    [0.68, 0.78],
    [-0.68, -0.78],
    [0.68, -0.78],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.0, 6), stone);
    leg.position.set(lx, -0.65, lz);
    group.add(leg);
  }

  // 6 orbiting brainstone drones
  const drones: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), droneMat);
    group.add(d);
    drones.push(d);
  }

  const hitMesh = tagHitMesh(body, '007_quarrymind');
  return {
    strainId: '007_quarrymind',
    group,
    hitMesh,
    update(_unit, simTime) {
      drones.forEach((d, idx) => {
        const a = simTime * 1.3 + (idx / 6) * Math.PI * 2;
        d.position.set(Math.cos(a) * 1.9, 0.9 + Math.sin(simTime * 2 + idx) * 0.35, Math.sin(a) * 1.9);
        d.rotation.y = a;
      });
    },
  };
}

function buildLyriboris(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const silver = makeMat(0x8899c4, 0x222c4a, 0.3, 0.32, 0.75);
  const gold = makeMat(0xffc95c, 0xaa7418, 0.8, 0.3, 0.7);

  const segments: THREE.Mesh[] = [];
  for (let i = 0; i < 12; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.55 - i * 0.025, 0.14, 0.42), silver);
    seg.position.set(0, 0, 1.8 - i * 0.38);
    group.add(seg);
    segments.push(seg);

    if (i % 2 === 0) {
      const antL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.65, 5), gold);
      antL.position.set(-0.35, 0.25, 0);
      antL.rotation.z = 0.7;
      seg.add(antL);
      const antR = antL.clone();
      antR.position.x = 0.35;
      antR.rotation.z = -0.7;
      seg.add(antR);
    }
  }

  const hitMesh = tagHitMesh(segments[0], '032_lyriboris');
  return {
    strainId: '032_lyriboris',
    group,
    hitMesh,
    update(_unit, simTime) {
      segments.forEach((seg, idx) => {
        seg.position.x = Math.sin(simTime * 3.2 - idx * 0.48) * 0.42;
        seg.position.y = Math.cos(simTime * 2.4 - idx * 0.42) * 0.18;
      });
    },
  };
}

function buildHelionth(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const mirror = makeMat(0xdce8f8, 0x3b6699, 0.4, 0.12, 0.92);
  const beam = makeMat(0xa8e0ff, 0x62b8ff, 1.1, 0.15, 0.2, 0.75);

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), mirror);
  core.scale.set(0.75, 0.75, 2.2);
  group.add(core);

  // Dual refractive beam-horns + symmetrical mirrored plates
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 1.8), mirror);
    plate.position.set(side * 1.15, 0, 0);
    plate.rotation.y = side * 0.35;
    group.add(plate);

    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.6, 4), beam);
    horn.rotation.x = Math.PI / 2;
    horn.position.set(side * 0.45, 0.35, 2.1);
    group.add(horn);
  }

  const lattice = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.03, 6, 6), beam);
  group.add(lattice);

  const hitMesh = tagHitMesh(core, '033_helionth');
  return {
    strainId: '033_helionth',
    group,
    hitMesh,
    update(_unit, simTime) {
      lattice.rotation.z = simTime * 0.55;
      lattice.rotation.x = Math.sin(simTime * 0.4) * 0.35;
    },
  };
}

function buildVortenbray(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const storm = makeMat(0x1f2735, 0x0b1628, 0.2, 0.78, 0.18, 0.88);
  const octCore = makeMat(0x46e0ff, 0x18b4ff, 1.6, 0.15, 0.2);

  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const r = 1.4 - i * 0.18;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.22 - i * 0.02, 8, 22), storm);
    ring.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.18 : -0.18);
    ring.position.y = -1.1 + i * 0.48;
    group.add(ring);
    rings.push(ring);
  }

  const cores: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), octCore);
    c.position.set(Math.cos(i * 1.6) * 0.65, -0.6 + i * 0.55, Math.sin(i * 1.6) * 0.65);
    group.add(c);
    cores.push(c);
  }

  const hitMesh = tagHitMesh(rings[2], '012_vortenbray');
  return {
    strainId: '012_vortenbray',
    group,
    hitMesh,
    update(_unit, simTime) {
      rings.forEach((r, idx) => {
        r.rotation.z = simTime * (2.2 + idx * 0.35) * (idx % 2 === 0 ? 1 : -1);
      });
      cores.forEach((c, idx) => {
        c.rotation.y = simTime * 2.5 + idx;
      });
    },
  };
}

function buildFaultTongue(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const steel = makeMat(0x5b6472, 0x101318, 0.1, 0.42, 0.82);
  const barcode = makeMat(0x2ce0ff, 0x12a4d8, 1.2, 0.25, 0.2);

  const segs: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.42 - i * 0.02, 0.46 - i * 0.02, 0.52, 8), steel);
    cyl.rotation.x = Math.PI / 2;
    cyl.position.z = 1.6 - i * 0.48;
    group.add(cyl);
    segs.push(cyl);

    if (i % 2 === 1) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.14), barcode);
      band.position.y = 0.28;
      cyl.add(band);
    }
  }

  // Harmonic mouth plates
  for (const side of [-1, 1]) {
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 0.88), barcode);
    jaw.position.set(side * 0.42, 0, 2.05);
    jaw.rotation.y = side * 0.28;
    group.add(jaw);
  }

  const hitMesh = tagHitMesh(segs[0], '003_fault_tongue');
  return {
    strainId: '003_fault_tongue',
    group,
    hitMesh,
    update(_unit, simTime) {
      segs.forEach((s, idx) => {
        s.position.x = Math.sin(simTime * 2.2 - idx * 0.5) * 0.25;
      });
    },
  };
}

function buildCloudmaw(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const cloud = makeMat(0x9aa4b4, 0x1a202c, 0.08, 0.95, 0.0, 0.86);
  const goldEye = makeMat(0xffc84a, 0xff981a, 1.5, 0.2, 0.1);

  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75 - i * 0.05, 1), cloud);
    p.position.set(0, Math.sin(i * 0.7) * 0.22, 1.5 - i * 0.55);
    group.add(p);
    puffs.push(p);
  }

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), goldEye);
  eyeL.position.set(-0.36, 0.24, 1.85);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.36;
  group.add(eyeL, eyeR);

  const hitMesh = tagHitMesh(puffs[0], '009_cloudmaw');
  return {
    strainId: '009_cloudmaw',
    group,
    hitMesh,
    update(_unit, simTime) {
      puffs.forEach((p, idx) => {
        p.position.x = Math.sin(simTime * 1.9 - idx * 0.55) * 0.38;
        p.rotation.y = simTime * 0.6 + idx;
      });
    },
  };
}

function buildNullthorn(): BaseDrakkenHandle {
  const group = new THREE.Group();
  // Colossal skeletal Titan (~4x medium scale)
  const bone = makeMat(0x28252d, 0x0c0910, 0.12, 0.76, 0.45);
  const singularity = new THREE.MeshBasicMaterial({ color: 0x050208 });
  const accretion = makeMat(0xd64838, 0xb82418, 1.35, 0.3, 0.1);
  const armorMat = makeMat(0x5e6672, 0x161920, 0.1, 0.4, 0.85);

  const spineSegs: THREE.Group[] = [];
  const ribRings: THREE.Mesh[] = [];

  for (let i = 0; i < 8; i++) {
    const segGroup = new THREE.Group();
    segGroup.position.z = 5.5 - i * 1.7;

    const vertebra = new THREE.Mesh(new THREE.OctahedronGeometry(1.15 - i * 0.07, 0), bone);
    vertebra.scale.set(0.95, 0.85, 1.45);
    segGroup.add(vertebra);

    // Organ-like singularities along anterior/mid spine
    if (i === 1 || i === 3 || i === 5) {
      const hole = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 12), singularity);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.07, 8, 24), accretion);
      halo.rotation.x = Math.PI / 2;
      segGroup.add(hole, halo);
    }

    // 5 slowly rotating orbital rib structures
    if (i >= 1 && i <= 5) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(2.35 - i * 0.14, 0.13, 6, 18), bone);
      segGroup.add(rib);
      ribRings.push(rib);
    }

    // Incorporated wreckage armor plates
    if (i % 2 === 0) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 1.1), armorMat);
      plate.position.set(i % 4 === 0 ? 1.15 : -1.15, 0.45, 0);
      plate.rotation.z = i % 4 === 0 ? -0.45 : 0.45;
      segGroup.add(plate);
    }

    group.add(segGroup);
    spineSegs.push(segGroup);
  }

  // Weaponized singularity at the tail
  const tailHole = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 16), singularity);
  tailHole.position.z = -8.2;
  const tailHalo = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.11, 8, 28), accretion);
  tailHalo.position.z = -8.2;
  group.add(tailHole, tailHalo);

  const hitMesh = tagHitMesh(spineSegs[0], '031_nullthorn');
  return {
    strainId: '031_nullthorn',
    group,
    hitMesh,
    update(_unit, simTime) {
      spineSegs.forEach((s, idx) => {
        s.position.x = Math.sin(simTime * 1.1 - idx * 0.45) * 0.55;
        s.position.y = Math.cos(simTime * 0.85 - idx * 0.35) * 0.32;
      });
      ribRings.forEach((r, idx) => {
        r.rotation.z = simTime * (0.45 + idx * 0.08) * (idx % 2 === 0 ? 1 : -1);
      });
      tailHalo.rotation.y = simTime * 1.8;
      tailHalo.rotation.x = simTime * 1.1;
    },
  };
}

function buildAerokarst(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const obsidian = makeMat(0x1b1e26, 0x06070a, 0.1, 0.35, 0.6);
  const gold = makeMat(0xd6a648, 0x6b4810, 0.55, 0.28, 0.85);

  const spheres: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const r = 0.72 - i * 0.13;
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 16), i % 2 === 0 ? obsidian : gold);
    s.position.y = 1.2 - i * 0.85;
    group.add(s);
    spheres.push(s);
  }

  // Detached crescent ribs
  const ribs: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.15 - i * 0.18, 0.065, 6, 18, Math.PI * 1.25), gold);
    rib.position.y = 0.85 - i * 0.75;
    rib.rotation.x = Math.PI / 2;
    group.add(rib);
    ribs.push(rib);
  }

  const needle = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.4, 8), obsidian);
  needle.rotation.x = Math.PI;
  needle.position.y = -2.1;
  group.add(needle);

  const hitMesh = tagHitMesh(spheres[0], '008_aerokarst');
  return {
    strainId: '008_aerokarst',
    group,
    hitMesh,
    update(_unit, simTime) {
      ribs.forEach((r, idx) => {
        r.rotation.z = simTime * (1.2 + idx * 0.3) * (idx % 2 === 0 ? 1 : -1);
      });
    },
  };
}

function buildMagmaPleuron(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const basalt = makeMat(0x241e1d, 0x100805, 0.1, 0.88, 0.15);
  const magma = makeMat(0xff6b24, 0xff4500, 1.6, 0.25, 0.05);
  const azure = makeMat(0x38d8ff, 0x169eff, 1.2, 0.2, 0.2);

  const segs: THREE.Mesh[] = [];
  for (let i = 0; i < 10; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.42), basalt);
    s.position.z = 1.8 - i * 0.46;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.12, 0.16), magma);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.32), azure);
    bar.position.y = 0.24;
    s.add(seam, bar);
    group.add(s);
    segs.push(s);
  }

  const hitMesh = tagHitMesh(segs[0], '001_magma_pleuron');
  return {
    strainId: '001_magma_pleuron',
    group,
    hitMesh,
    update(_unit, simTime) {
      segs.forEach((s, idx) => {
        s.position.x = Math.sin(simTime * 2.1 - idx * 0.5) * 0.22;
      });
    },
  };
}

function buildAtmantid(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const shell = makeMat(0x52889a, 0x164458, 0.45, 0.25, 0.2, 0.72);
  const wingMat = makeMat(0x7be0ff, 0x26b4e8, 0.75, 0.2, 0.1, 0.45);
  const waveMat = makeMat(0x46ff9a, 0x1cd870, 1.2, 0.2, 0.1, 0.65);

  const thorax = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.4, 6, 12), shell);
  thorax.rotation.x = Math.PI / 2;
  group.add(thorax);

  const wings: THREE.Mesh[] = [];
  for (const [wx, wz] of [
    [-0.85, 0.35],
    [0.85, 0.35],
    [-0.75, -0.35],
    [0.75, -0.35],
  ]) {
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.55), wingMat);
    wing.material.side = THREE.DoubleSide;
    wing.position.set(wx, 0.2, wz);
    group.add(wing);
    wings.push(wing);
  }

  const waveRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.035, 6, 24), waveMat);
  waveRing.rotation.x = Math.PI / 2;
  group.add(waveRing);

  const hitMesh = tagHitMesh(thorax, '010_atmantid');
  return {
    strainId: '010_atmantid',
    group,
    hitMesh,
    update(_unit, simTime) {
      wings.forEach((w, idx) => {
        const side = idx % 2 === 0 ? 1 : -1;
        w.rotation.z = side * Math.sin(simTime * 14 + idx) * 0.45;
      });
      const pulse = 1 + ((simTime * 0.9) % 1) * 0.7;
      waveRing.scale.set(pulse, pulse, 1);
    },
  };
}

function buildCurrenthalo(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const hydro = makeMat(0x38a8d8, 0x105882, 0.6, 0.18, 0.15, 0.75);
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75 - i * 0.06, 0.16, 10, 24), hydro);
    ring.position.z = 1.1 - i * 0.55;
    ring.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.45;
    group.add(ring);
    rings.push(ring);
  }

  const hitMesh = tagHitMesh(rings[0], '024_currenthalo');
  return {
    strainId: '024_currenthalo',
    group,
    hitMesh,
    update(_unit, simTime) {
      rings.forEach((r, idx) => {
        r.rotation.z = simTime * (1.4 + idx * 0.2) * (idx % 2 === 0 ? 1 : -1);
      });
    },
  };
}

function buildHarborhex(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const hull = makeMat(0x3c464f, 0x0e1318, 0.15, 0.62, 0.65);
  const port = makeMat(0xf09c38, 0xb85810, 0.9, 0.3, 0.4);

  const mainHull = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.7, 6), hull);
  group.add(mainHull);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.45, 0.95), hull);
    rib.position.set(Math.cos(a) * 1.15, 0.25, Math.sin(a) * 1.15);
    rib.rotation.y = -a;
    group.add(rib);

    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.4, 6), port);
    conduit.position.set(Math.cos(a) * 0.85, 0.42, Math.sin(a) * 0.85);
    group.add(conduit);
  }

  const hitMesh = tagHitMesh(mainHull, '043_harborhex');
  return {
    strainId: '043_harborhex',
    group,
    hitMesh,
    update(_unit, simTime) {
      mainHull.rotation.y = simTime * 0.25;
    },
  };
}

function buildGorevault(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const basalt = makeMat(0x2c2824, 0x0e0a07, 0.12, 0.92, 0.1);
  const furnace = makeMat(0xe85a1c, 0xc22a08, 1.4, 0.3, 0.1);

  // Colossal stepped citadel-backed furnace beast
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.0, 2.8), basalt);
  group.add(base);
  const citadel = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.95, 1.8), basalt);
  citadel.position.set(0, 0.85, -0.2);
  group.add(citadel);
  const furnaceCore = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.35, 2.2), furnace);
  furnaceCore.position.y = 0.22;
  group.add(furnaceCore);

  // Hanging feedstock reservoir sacs
  for (const sx of [-0.65, 0.65]) {
    const sac = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), furnace);
    sac.scale.set(0.9, 1.35, 0.9);
    sac.position.set(sx, -0.65, 0.25);
    group.add(sac);
  }

  const hitMesh = tagHitMesh(base, '044_gorevault');
  return {
    strainId: '044_gorevault',
    group,
    hitMesh,
    update(unit, simTime) {
      furnace.emissiveIntensity =
        unit.activityState === 'transferring' ? 1.35 + Math.sin(simTime * 3.0) * 0.3 : 0.45;
    },
  };
}

function buildRingthroatProxy(): BaseDrakkenHandle {
  const group = new THREE.Group();
  const proxy = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  group.add(proxy);
  const hitMesh = tagHitMesh(proxy, '029_ringthroat');
  return {
    strainId: '029_ringthroat',
    group,
    hitMesh,
    update() {
      // Visualized by ExtrusionSystem on Fallenstar Prime
    },
  };
}

function disposeObjectResources(root: THREE.Object3D): void {
  const geoms = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      geoms.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => mats.add(m));
      } else if (obj.material) {
        mats.add(obj.material);
      }
    }
  });
  geoms.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

function attachRegistryRuntime(
  baseHandle: Omit<DrakkenVisualHandle, 'activeAssetId' | 'loadingState' | 'swapAsset' | 'getAttachmentWorldPosition' | 'dispose'>,
  strainId: DrakkenStrainId,
): DrakkenVisualHandle {
  const defaultEntry = getDefaultAssetForStrain(strainId);
  let activeEntry: DrakkenAssetEntry = defaultEntry;
  let currentGlbWrapper: THREE.Group | null = null;
  let animator = new DrakkenAnimator(defaultEntry.animationProfile);
  let swapToken = 0;

  const placeholderGroup = new THREE.Group();
  while (baseHandle.group.children.length > 0) {
    placeholderGroup.add(baseHandle.group.children[0]);
  }
  baseHandle.group.add(placeholderGroup);

  const handle: DrakkenVisualHandle = {
    strainId,
    activeAssetId: defaultEntry.assetId,
    loadingState: strainId === '029_ringthroat' ? 'ready' : 'loading',
    group: baseHandle.group,
    hitMesh: baseHandle.hitMesh,
    update(unit, simTime, dt) {
      if (placeholderGroup.visible) {
        baseHandle.update(unit, simTime, dt);
      }
      if (currentGlbWrapper) {
        animator.update(unit, simTime, dt);
      }
    },
    getAttachmentWorldPosition(slot, out) {
      const local = activeEntry.attachments[slot];
      if (local) {
        out.set(local.x, local.y, local.z);
      } else {
        out.set(0, 0, 0);
      }
      return handle.group.localToWorld(out);
    },
    async swapAsset(assetId: string) {
      const entry = getAssetById(assetId);
      if (!entry) return;
      const myToken = ++swapToken;
      activeEntry = entry;
      handle.activeAssetId = entry.assetId;
      handle.loadingState = 'loading';

      if (strainId === '029_ringthroat') {
        handle.loadingState = 'ready';
        return;
      }

      try {
        const gltf = await sharedGltfLoader.loadAsync(entry.glbPath);
        if (myToken !== swapToken) {
          disposeObjectResources(gltf.scene);
          return;
        }

        const model = gltf.scene;
        stripContextNodes(model);
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        model.scale.setScalar(entry.targetSize / maxDim);

        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        model.position.sub(center);

        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            // Frame Budget Contract: creatures receive but do not cast shadow-map shadows.
            obj.castShadow = false;
            obj.receiveShadow = true;
            obj.userData = { kind: 'drakken', strainId, assetId: entry.assetId };
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m && 'envMapIntensity' in m) {
                (m as THREE.MeshStandardMaterial).envMapIntensity = 0.08;
              }
            }
          }
        });

        const wrapper = new THREE.Group();
        wrapper.add(model);
        optimizeModelForRendering(wrapper, gltf.animations);
        const emissiveChannels = drakkenMaterialHook ? drakkenMaterialHook(wrapper, strainId) : [];
        attachScreenSizeLod(wrapper, model, { impostorColor: dominantEmissive(model) });

        if (currentGlbWrapper) {
          handle.group.remove(currentGlbWrapper);
          disposeObjectResources(currentGlbWrapper);
        }
        animator.dispose();
        animator = new DrakkenAnimator(entry.animationProfile);
        animator.bindModel(wrapper, gltf.animations);
        animator.setEmissiveChannels(emissiveChannels);
        animator.setCanonicalScale(getDraxisEntry(strainId)?.visualContract?.canonicalScaleMeters);

        currentGlbWrapper = wrapper;
        placeholderGroup.visible = false;
        handle.group.add(wrapper);
        handle.loadingState = 'ready';
      } catch (err) {
        if (myToken !== swapToken) return;
        console.warn(`Fallback to procedural topology for ${entry.assetId}:`, err);
        placeholderGroup.visible = true;
        handle.loadingState = 'fallback';
      }
    },
    dispose() {
      swapToken++;
      animator.dispose();
      if (currentGlbWrapper) {
        handle.group.remove(currentGlbWrapper);
        disposeObjectResources(currentGlbWrapper);
        currentGlbWrapper = null;
      }
      disposeObjectResources(placeholderGroup);
    },
  };

  if (strainId !== '029_ringthroat') {
    void handle.swapAsset(defaultEntry.assetId);
  }
  return handle;
}

export function createDrakkenMesh(strainId: DrakkenStrainId): DrakkenVisualHandle {
  let base: Omit<DrakkenVisualHandle, 'activeAssetId' | 'loadingState' | 'swapAsset' | 'getAttachmentWorldPosition' | 'dispose'>;
  switch (strainId) {
    case '005_tremorhound':
      base = buildTremorhound();
      break;
    case '007_quarrymind':
      base = buildQuarrymind();
      break;
    case '032_lyriboris':
      base = buildLyriboris();
      break;
    case '033_helionth':
      base = buildHelionth();
      break;
    case '012_vortenbray':
      base = buildVortenbray();
      break;
    case '003_fault_tongue':
      base = buildFaultTongue();
      break;
    case '009_cloudmaw':
      base = buildCloudmaw();
      break;
    case '031_nullthorn':
      base = buildNullthorn();
      break;
    case '008_aerokarst':
      base = buildAerokarst();
      break;
    case '001_magma_pleuron':
      base = buildMagmaPleuron();
      break;
    case '010_atmantid':
      base = buildAtmantid();
      break;
    case '024_currenthalo':
      base = buildCurrenthalo();
      break;
    case '043_harborhex':
      base = buildHarborhex();
      break;
    case '044_gorevault':
      base = buildGorevault();
      break;
    case '029_ringthroat':
      base = buildRingthroatProxy();
      break;
  }
  return attachRegistryRuntime(base, strainId);
}
