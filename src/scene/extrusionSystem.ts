import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MaterialPacket, PLANET_RADIUS, RINGTHROAT_PLANET_ANGLE, RING_RADIUS } from '../sim/types';
import { computePacketWorldPosition } from './cameraState';
import { createSoftParticleTexture } from './textures';

const MAX_PACKETS = 64;
const MIST_PARTICLES = 180;

export class ExtrusionSystem {
  public readonly planetAnchorGroup = new THREE.Group();
  public readonly worldGroup = new THREE.Group();

  private readonly neckPivotGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly throatCoreMat: THREE.MeshStandardMaterial;
  private readonly neckCoreMesh: THREE.Mesh;
  private readonly conduitMat: THREE.MeshStandardMaterial;
  private readonly vomitMat: THREE.MeshStandardMaterial;
  private readonly vomitGroup = new THREE.Group();

  private readonly mistPoints: THREE.Points;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistPositions: Float32Array;
  private readonly mistMeta: { baseKind: 'intake' | 'maw'; phase: number; speed: number; radialSpread: number }[] = [];
  private readonly headPt: THREE.Vector3;

  private readonly packetPool: {
    group: THREE.Group;
    bolus: THREE.Mesh;
    hitSphere: THREE.Mesh;
    packetId: number | null;
  }[] = [];

  private readonly packetMatHot: THREE.MeshStandardMaterial;
  private readonly packetMatSelected: THREE.MeshStandardMaterial;
  private readonly hitMat: THREE.MeshBasicMaterial;

  constructor() {
    const bodyRoot = new THREE.Group();
    bodyRoot.rotation.y = RINGTHROAT_PLANET_ANGLE;

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x141013,
      roughness: 0.54,
      metalness: 0.65,
    });

    const boneRibMat = new THREE.MeshStandardMaterial({
      color: 0x221a1e,
      roughness: 0.48,
      metalness: 0.52,
    });

    this.throatCoreMat = new THREE.MeshStandardMaterial({
      color: 0x3b080c,
      roughness: 0.42,
      metalness: 0.16,
      emissive: new THREE.Color(0x6e0e12),
      emissiveIntensity: 0.32,
    });

    this.conduitMat = new THREE.MeshStandardMaterial({
      color: 0x2d070a,
      roughness: 0.48,
      metalness: 0.14,
      emissive: new THREE.Color(0x5a0d0a),
      emissiveIntensity: 0.3,
    });

    // 1. Dark atmospheric extraction plume & grounded tapered root carapace on Gorevault caldera
    const plumeMat = new THREE.MeshStandardMaterial({
      color: 0x1a0b0e,
      roughness: 0.92,
      metalness: 0.05,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const plumeGeo = new THREE.CylinderGeometry(0.32, 1.38, 1.55, 18, 1, true);
    plumeGeo.rotateZ(-Math.PI / 2);
    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(PLANET_RADIUS + 0.45, 0, 0);
    bodyRoot.add(plume);

    const rootGeo = new THREE.ConeGeometry(0.68, 1.25, 12);
    rootGeo.rotateZ(-Math.PI / 2);
    const rootCarapace = new THREE.Mesh(rootGeo, armorMat);
    rootCarapace.position.set(PLANET_RADIUS + 0.35, 0, 0);
    bodyRoot.add(rootCarapace);

    // Mount authored 029_ringthroat.glb anchor engine at Prime's surface caldera
    const rtLoader = new GLTFLoader();
    rtLoader.load(
      './models/drakken/029_ringthroat.glb',
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        model.scale.setScalar(4.6 / maxDim);
        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        model.position.sub(center);
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m && 'envMapIntensity' in m) {
                (m as THREE.MeshStandardMaterial).envMapIntensity = 0.08;
              }
            }
          }
        });
        const anchorWrap = new THREE.Group();
        anchorWrap.add(model);
        anchorWrap.rotation.z = -Math.PI / 2;
        anchorWrap.position.set(PLANET_RADIUS + 1.15, 0, 0);
        bodyRoot.add(anchorWrap);
      },
      undefined,
      (err) => {
        console.warn('029_ringthroat.glb unavailable; retaining procedural anchor:', err);
      },
    );

    // Fine Gorevault surface feeder conduits emerging from the caldera
    for (let c = 0; c < 3; c++) {
      const offsetZ = (c - 1) * 0.28;
      const cCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(PLANET_RADIUS - 0.15, (c - 1) * 0.16, offsetZ * 1.4),
        new THREE.Vector3(PLANET_RADIUS + 0.28, (c - 1) * 0.1, offsetZ * 0.75),
        new THREE.Vector3(PLANET_RADIUS + 0.65, 0, offsetZ * 0.25),
      ]);
      const conduitGeo = new THREE.TubeGeometry(cCurve, 12, 0.065, 8, false);
      bodyRoot.add(new THREE.Mesh(conduitGeo, this.conduitMat));
    }

    // 2. Thin, sinuous S-curved giraffe neck pivoted at torso base for organic living flex
    const neckBaseX = PLANET_RADIUS + 0.72;
    this.neckPivotGroup.position.set(neckBaseX, 0, 0);

    const neckPts: THREE.Vector3[] = [];
    const neckSteps = 26;
    const neckReach = RING_RADIUS - 0.55 - neckBaseX;
    for (let i = 0; i <= neckSteps; i++) {
      const u = i / neckSteps;
      const dx = u * neckReach;
      const archZ = Math.sin(u * Math.PI) * 0.85 + Math.pow(u, 2.2) * 0.62;
      const swayY = Math.sin(u * Math.PI * 1.8) * 0.18;
      neckPts.push(new THREE.Vector3(dx, swayY, archZ));
    }
    const neckCurve = new THREE.CatmullRomCurve3(neckPts);

    const neckCoreGeo = new THREE.TubeGeometry(neckCurve, 38, 0.16, 14, false);
    this.neckCoreMesh = new THREE.Mesh(neckCoreGeo, this.throatCoreMat);
    this.neckPivotGroup.add(this.neckCoreMesh);

    // Delicate slim collars & small tapered dorsal ridges along the thin neck
    const collarGeo = new THREE.TorusGeometry(0.24, 0.035, 10, 22);
    const spineFinGeo = new THREE.ConeGeometry(0.08, 0.32, 6);
    const upVec = new THREE.Vector3(0, 0, 1);

    for (let k = 0; k < 7; k++) {
      const u = 0.08 + (k / 6) * 0.84;
      const pt = neckCurve.getPointAt(u);
      const tangent = neckCurve.getTangentAt(u).normalize();

      const collar = new THREE.Mesh(collarGeo, armorMat);
      collar.position.copy(pt);
      collar.quaternion.setFromUnitVectors(upVec, tangent);
      const taper = 1.12 - u * 0.32;
      collar.scale.set(taper, taper, 1);
      this.neckPivotGroup.add(collar);

      const fin = new THREE.Mesh(spineFinGeo, boneRibMat);
      fin.position.copy(pt).add(new THREE.Vector3(0.2 * taper, 0, -0.18 * taper));
      fin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.65, 0, -0.75).normalize());
      this.neckPivotGroup.add(fin);
    }

    // 3. Sleek sculpted cranium & curved mandibles
    const localHeadPt = neckCurve.getPointAt(1.0);
    this.headPt = localHeadPt.clone().add(new THREE.Vector3(neckBaseX, 0, 0));

    this.headGroup.position.copy(localHeadPt);
    this.headGroup.rotation.y = -Math.PI * 0.38;

    const craniumGeo = new THREE.SphereGeometry(0.34, 18, 14);
    const cranium = new THREE.Mesh(craniumGeo, armorMat);
    cranium.position.set(0, 0.08, 0.08);
    cranium.scale.set(0.84, 0.64, 1.42);
    this.headGroup.add(cranium);

    const upperMandibleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, 0.02, 0.1),
      new THREE.Vector3(-0.14, 0.08, 0.45),
      new THREE.Vector3(0, 0.04, 0.62),
      new THREE.Vector3(0.14, 0.08, 0.45),
      new THREE.Vector3(0.2, 0.02, 0.1),
    ]);
    this.headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(upperMandibleCurve, 16, 0.055, 8, false), boneRibMat));

    const lowerMandibleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.18, -0.09, 0.06),
      new THREE.Vector3(-0.13, -0.22, 0.4),
      new THREE.Vector3(0, -0.26, 0.56),
      new THREE.Vector3(0.13, -0.22, 0.4),
      new THREE.Vector3(0.18, -0.09, 0.06),
    ]);
    this.headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(lowerMandibleCurve, 16, 0.05, 8, false), boneRibMat));

    const gulletGeo = new THREE.SphereGeometry(0.2, 12, 12);
    const gullet = new THREE.Mesh(gulletGeo, this.throatCoreMat);
    gullet.position.set(0, -0.04, 0.28);
    this.headGroup.add(gullet);

    this.neckPivotGroup.add(this.headGroup);

    // 4. Finer braided orbital slurry vomit streams
    this.vomitMat = new THREE.MeshStandardMaterial({
      color: 0x45090e,
      roughness: 0.38,
      metalness: 0.14,
      emissive: new THREE.Color(0x7a120e),
      emissiveIntensity: 0.42,
      transparent: true,
      opacity: 0.85,
    });

    for (let lane = 0; lane < 3; lane++) {
      const pts: THREE.Vector3[] = [];
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const dx = localHeadPt.x + u * (RING_RADIUS - this.headPt.x);
        const phase = u * Math.PI * 2.5 + lane * ((Math.PI * 2) / 3);
        const amp = (1 - u * 0.4) * 0.18;
        const z = localHeadPt.z + 0.24 + u * 2.2 + Math.cos(phase) * amp * 0.35;
        pts.push(new THREE.Vector3(dx, Math.sin(phase) * amp, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.06, 8, false);
      this.vomitGroup.add(new THREE.Mesh(tubeGeo, this.vomitMat));
    }
    this.neckPivotGroup.add(this.vomitGroup);

    bodyRoot.add(this.neckPivotGroup);

    // 5. Billowing crimson-ash slurry mist around Gorevault intake & orbital maw
    this.mistPositions = new Float32Array(MIST_PARTICLES * 3);
    for (let i = 0; i < MIST_PARTICLES; i++) {
      const baseKind = i < 70 ? 'intake' : 'maw';
      this.mistMeta.push({
        baseKind,
        phase: (i * 0.6180339887) % 1,
        speed: 0.35 + ((i * 17) % 10) * 0.04,
        radialSpread: (((i * 31) % 100) / 100 - 0.5) * 1.2,
      });
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(this.mistPositions, 3));
    this.mistMat = new THREE.PointsMaterial({
      map: createSoftParticleTexture(),
      color: 0xd94842,
      size: 0.82,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.mistPoints = new THREE.Points(mistGeo, this.mistMat);
    bodyRoot.add(this.mistPoints);

    this.planetAnchorGroup.add(bodyRoot);
    this.planetAnchorGroup.visible = false;

    // 6. Selectable Material Packet pool (world-space)
    const bolusGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const hitGeo = new THREE.SphereGeometry(0.68, 8, 8);

    this.packetMatHot = new THREE.MeshStandardMaterial({
      color: 0x8a1820,
      roughness: 0.32,
      metalness: 0.14,
      emissive: new THREE.Color(0xa62116),
      emissiveIntensity: 0.62,
    });

    this.packetMatSelected = new THREE.MeshStandardMaterial({
      color: 0xd96b52,
      roughness: 0.28,
      metalness: 0.18,
      emissive: new THREE.Color(0xff5a36),
      emissiveIntensity: 0.95,
    });

    this.hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < MAX_PACKETS; i++) {
      const group = new THREE.Group();
      const bolus = new THREE.Mesh(bolusGeo, this.packetMatHot);
      const hitSphere = new THREE.Mesh(hitGeo, this.hitMat);
      hitSphere.userData = { packetPoolIndex: i };
      group.add(bolus);
      group.add(hitSphere);
      group.visible = false;
      this.worldGroup.add(group);
      this.packetPool.push({ group, bolus, hitSphere, packetId: null });
    }
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return this.packetPool.filter((p) => p.group.visible).map((p) => p.hitSphere);
  }

  public getPacketIdFromHit(obj: THREE.Object3D): number | null {
    const idx = obj.userData?.packetPoolIndex;
    if (typeof idx === 'number' && this.packetPool[idx]) {
      return this.packetPool[idx].packetId;
    }
    return null;
  }

  public update(
    packets: MaterialPacket[],
    planetRotationAngle: number,
    ringRotationAngle: number,
    timeElapsed: number,
    isActivelyFeeding: boolean,
    selectedPacketId: number | null,
    ringthroatAnchored = true,
  ): void {
    this.planetAnchorGroup.visible = ringthroatAnchored;
    this.planetAnchorGroup.rotation.y = planetRotationAngle;

    // Organic living neck & head flex/undulation so Ringthroat feels fluid rather than rigid
    const swayAmt = isActivelyFeeding ? 0.036 : 0.015;
    this.neckPivotGroup.rotation.y = Math.sin(timeElapsed * 1.15) * swayAmt;
    this.neckPivotGroup.rotation.z = Math.cos(timeElapsed * 0.85) * swayAmt * 0.7;
    this.headGroup.rotation.x = Math.sin(timeElapsed * 1.9 + 0.7) * swayAmt * 1.6;
    this.headGroup.rotation.y = -Math.PI * 0.38 + Math.cos(timeElapsed * 1.4) * swayAmt * 1.2;

    const hasTransit = packets.length > 0 || isActivelyFeeding;
    const pulse = isActivelyFeeding ? 0.08 * Math.sin(timeElapsed * 5.2) : 0;

    this.throatCoreMat.emissiveIntensity = isActivelyFeeding ? 0.36 + pulse * 0.5 : hasTransit ? 0.18 : 0.02;
    this.neckCoreMesh.scale.set(1, 1 + pulse * 0.5, 1 + pulse * 0.5);
    this.conduitMat.emissiveIntensity = isActivelyFeeding ? 0.32 + pulse * 0.5 : 0.04;

    this.vomitGroup.visible = isActivelyFeeding || packets.length > 0;
    this.vomitMat.opacity = isActivelyFeeding ? 0.85 : 0.3;
    this.vomitMat.emissiveIntensity = isActivelyFeeding ? 0.42 + pulse * 0.5 : 0.14;

    this.mistPoints.visible = hasTransit;
    this.mistMat.opacity = isActivelyFeeding ? 0.52 : 0.2;
    if (hasTransit) {
      for (let i = 0; i < MIST_PARTICLES; i++) {
        const meta = this.mistMeta[i];
        const t = (meta.phase + timeElapsed * meta.speed) % 1;
        if (meta.baseKind === 'intake') {
          const ang = meta.phase * Math.PI * 2 + timeElapsed * 0.8;
          const rad = 1.0 * (1 - t * 0.6);
          this.mistPositions[i * 3] = PLANET_RADIUS + 0.1 + t * 0.9;
          this.mistPositions[i * 3 + 1] = Math.sin(ang) * rad;
          this.mistPositions[i * 3 + 2] = Math.cos(ang) * rad;
        } else {
          this.mistPositions[i * 3] = this.headPt.x + t * (RING_RADIUS - this.headPt.x) + meta.radialSpread * 0.22 * t;
          this.mistPositions[i * 3 + 1] = Math.sin(t * Math.PI * 3 + meta.phase * 6) * 0.38 * t;
          this.mistPositions[i * 3 + 2] = this.headPt.z + 0.25 + t * 2.5 + meta.radialSpread * 0.32;
        }
      }
      (this.mistPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    for (let i = 0; i < MAX_PACKETS; i++) {
      const slot = this.packetPool[i];
      if (i < packets.length) {
        const pkt = packets[i];
        const pos = computePacketWorldPosition(pkt, planetRotationAngle, ringRotationAngle);
        slot.group.position.set(pos.x, pos.y, pos.z);
        const s = 0.72 + (pkt.mass / 22) * 0.5;
        slot.bolus.scale.set(s * 1.25, s * 0.85, s);
        slot.bolus.rotation.set(pkt.id * 0.7, pkt.progress * 4.0, pkt.lane);
        slot.bolus.material = pkt.id === selectedPacketId ? this.packetMatSelected : this.packetMatHot;
        slot.packetId = pkt.id;
        slot.group.visible = true;
      } else {
        slot.group.visible = false;
        slot.packetId = null;
      }
    }
  }

  public dispose(): void {
    this.throatCoreMat.dispose();
    this.conduitMat.dispose();
    this.vomitMat.dispose();
    this.mistMat.dispose();
    this.mistPoints.geometry.dispose();
    this.packetMatHot.dispose();
    this.packetMatSelected.dispose();
    this.hitMat.dispose();
  }
}
