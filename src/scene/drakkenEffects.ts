import * as THREE from 'three';
import { EnergyBeam } from '../visual/fx';
import {
  DrakkenCampaignState,
  DrakkenStrainId,
  SystemBodyId,
} from '../sim/forceComposition';
import { DrakkenVisualHandle } from './drakkenMeshes';

interface BeamPair {
  beam: EnergyBeam;
  color: THREE.Color;
  active: boolean;
  target: THREE.Vector3;
}

/**
 * Simulation-driven, strain-specific planetary interaction effects.
 * Uses bounded, reusable GPU objects tied to DrakkenVisualHandle attachment slots
 * and actual campaign state (zero duplicate effects on model swaps).
 */
export class DrakkenEffectSystem {
  public readonly group = new THREE.Group();

  private readonly beams = new Map<DrakkenStrainId, BeamPair>();
  private readonly tremorRing: THREE.Mesh;
  private readonly atmantidRing: THREE.Mesh;
  private readonly currentHaloRing: THREE.Mesh;
  private readonly aerokarstCone: THREE.Mesh;
  private readonly nullthornHalo: THREE.Mesh;

  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();

  constructor() {
    const beamDefs: [DrakkenStrainId, number][] = [
      ['007_quarrymind', 0x38e8ff],
      ['032_lyriboris', 0xffc857],
      ['033_helionth', 0x9ed8ff],
      ['012_vortenbray', 0x46e0ff],
      ['031_nullthorn', 0xb452ff],
      ['008_aerokarst', 0x64c8f0],
      ['043_harborhex', 0xffa642],
      ['044_gorevault', 0xff5a28],
    ];

    for (const [id, color] of beamDefs) {
      // One Particle Language: world-width beams carrying packets, lighting their target.
      const beam = new EnergyBeam(color, 0.16);
      beam.mesh.visible = false;
      this.group.add(beam.mesh);
      this.beams.set(id, { beam, color: new THREE.Color(color), active: false, target: new THREE.Vector3() });
    }

    this.tremorRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 1.75, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38d8ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.tremorRing.visible = false;
    this.group.add(this.tremorRing);

    this.atmantidRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.8, 0.08, 6, 36),
      new THREE.MeshBasicMaterial({
        color: 0x46ff9a,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.atmantidRing.rotation.x = Math.PI / 2;
    this.atmantidRing.visible = false;
    this.group.add(this.atmantidRing);

    this.currentHaloRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.1, 6, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38b6ff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.currentHaloRing.visible = false;
    this.group.add(this.currentHaloRing);

    this.aerokarstCone = new THREE.Mesh(
      new THREE.ConeGeometry(4.2, 16.0, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x62b4d8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.aerokarstCone.visible = false;
    this.group.add(this.aerokarstCone);

    this.nullthornHalo = new THREE.Mesh(
      new THREE.TorusGeometry(9.5, 0.18, 6, 42),
      new THREE.MeshBasicMaterial({
        color: 0xa84aff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.nullthornHalo.visible = false;
    this.group.add(this.nullthornHalo);
  }

  /** Active beam impact points (light emitters for the shared rig). */
  public forEachActiveBeam(cb: (target: THREE.Vector3, color: THREE.Color) => void): void {
    this.beams.forEach((b) => {
      if (b.active) cb(b.target, b.color);
    });
  }

  public update(
    campaign: DrakkenCampaignState,
    handles: Map<DrakkenStrainId, DrakkenVisualHandle>,
    simTime: number,
  ): void {
    const unitMap = new Map(campaign.units.map((u) => [u.id, u]));

    const updateBeam = (
      id: DrakkenStrainId,
      slot: 'intake' | 'extrusion' | 'discharge' | 'harmonic' | 'contact' | 'droneBay',
      targetBodyId: SystemBodyId,
      active: boolean,
      opacity = 0.72,
    ) => {
      const pair = this.beams.get(id);
      const handle = handles.get(id);
      if (!pair || !handle || !active) {
        if (pair) {
          pair.beam.mesh.visible = false;
          pair.active = false;
        }
        return;
      }
      const body = campaign.bodies[targetBodyId];
      handle.getAttachmentWorldPosition(slot, this.tmpA);
      this.tmpB.set(body.position.x, body.position.y, body.position.z);
      // Point to planetary surface along unit->body vector
      const dir = this.tmpB.clone().sub(this.tmpA);
      const dist = dir.length();
      if (dist > body.radius) {
        dir.normalize().multiplyScalar(dist - body.radius * 0.96);
        this.tmpB.copy(this.tmpA).add(dir);
      }

      pair.beam.update(this.tmpA, this.tmpB, simTime, opacity * 1.3);
      pair.active = true;
      pair.target.copy(this.tmpB);
    };

    const u007 = unitMap.get('007_quarrymind');
    updateBeam('007_quarrymind', 'droneBay', u007?.targetBodyId ?? 'fallenstar_prime', u007?.activityState === 'active', 0.65);

    const u032 = unitMap.get('032_lyriboris');
    updateBeam('032_lyriboris', 'harmonic', 'fallenstar_prime', u032?.activityState === 'active', 0.55 + Math.sin(simTime * 6) * 0.2);

    const u033 = unitMap.get('033_helionth');
    updateBeam('033_helionth', 'harmonic', 'fallenstar_prime', u033?.activityState === 'active', 0.6);

    const u012 = unitMap.get('012_vortenbray');
    updateBeam('012_vortenbray', 'discharge', 'fallenstar_prime', u012?.activityState === 'active', 0.72);

    const u031 = unitMap.get('031_nullthorn');
    const ntActive =
      u031 !== undefined &&
      (u031.activityState === 'active' || u031.activityState === 'transiting') &&
      campaign.bodies[u031.targetBodyId].orbitalDefenseIntegrity > 0.02;
    updateBeam('031_nullthorn', 'discharge', u031?.targetBodyId ?? 'fallenstar_prime', ntActive && Math.sin(simTime * 3.1) > 0.1, 0.85);

    if (u031 && u031.approachProgress >= 1) {
      this.nullthornHalo.position.set(u031.position.x, u031.position.y, u031.position.z);
      this.nullthornHalo.rotation.x = simTime * 0.7;
      this.nullthornHalo.rotation.y = simTime * 0.5;
      (this.nullthornHalo.material as THREE.MeshBasicMaterial).opacity = 0.28 + Math.sin(simTime * 2.2) * 0.1;
      this.nullthornHalo.visible = true;
    } else {
      this.nullthornHalo.visible = false;
    }

    const u008 = unitMap.get('008_aerokarst');
    const aeroActive = u008?.activityState === 'transferring';
    updateBeam('008_aerokarst', 'intake', 'donor_gas_giant', aeroActive, 0.78);
    if (aeroActive && u008) {
      const donor = campaign.bodies.donor_gas_giant.position;
      this.aerokarstCone.position.set(u008.position.x, u008.position.y, u008.position.z);
      this.aerokarstCone.lookAt(donor.x, donor.y, donor.z);
      this.aerokarstCone.rotateX(Math.PI / 2);
      (this.aerokarstCone.material as THREE.MeshBasicMaterial).opacity = 0.18 + Math.sin(simTime * 3.0) * 0.06;
      this.aerokarstCone.visible = true;
    } else {
      this.aerokarstCone.visible = false;
    }

    const u043 = unitMap.get('043_harborhex');
    updateBeam('043_harborhex', 'intake', 'fallenstar_prime', u043?.activityState === 'transferring', 0.68);

    const u044 = unitMap.get('044_gorevault');
    updateBeam('044_gorevault', 'intake', 'fallenstar_prime', u044?.activityState === 'transferring', 0.72);

    // Seismic ground pulse around 005 TREMORHOUND
    const u005 = unitMap.get('005_tremorhound');
    if (u005 && u005.activityState === 'active') {
      const phase = (simTime * 1.1) % 1;
      const scale = 1.0 + phase * 2.6;
      this.tremorRing.position.set(u005.position.x, u005.position.y, u005.position.z);
      const tb = campaign.bodies[u005.targetBodyId].position;
      this.tremorRing.lookAt(tb.x, tb.y, tb.z);
      this.tremorRing.scale.set(scale, scale, 1);
      (this.tremorRing.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.6;
      this.tremorRing.visible = true;
    } else {
      this.tremorRing.visible = false;
    }

    // Stratospheric waveform pulse around 010 ATMANTID
    const u010 = unitMap.get('010_atmantid');
    if (u010 && u010.activityState === 'active') {
      const phase = (simTime * 0.85) % 1;
      const scale = 1.0 + phase * 1.8;
      this.atmantidRing.position.set(u010.position.x, u010.position.y, u010.position.z);
      this.atmantidRing.scale.set(scale, scale, 1);
      (this.atmantidRing.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.55;
      this.atmantidRing.visible = true;
    } else {
      this.atmantidRing.visible = false;
    }

    // Hydrological gyre pulse around 024 CURRENTHALO
    const u024 = unitMap.get('024_currenthalo');
    if (u024 && u024.activityState === 'active') {
      this.currentHaloRing.position.set(u024.position.x, u024.position.y, u024.position.z);
      this.currentHaloRing.rotation.y = simTime * 1.6;
      this.currentHaloRing.rotation.x = Math.sin(simTime) * 0.6;
      (this.currentHaloRing.material as THREE.MeshBasicMaterial).opacity = 0.45;
      this.currentHaloRing.visible = true;
    } else {
      this.currentHaloRing.visible = false;
    }
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
