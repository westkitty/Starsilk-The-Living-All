import * as THREE from 'three';
import {
  CROSS_SECTION_POINTS,
  PLANET_RADIUS,
  RING_RADIUS,
  SEGMENT_COUNT,
  SegmentState,
} from '../sim/types';
import { hash1D } from '../sim/prng';
import { RingTextureSet } from './textures';

const RINGS_PER_SEGMENT = 5;
const BASE_RADIAL_HALF = 0.72;
const BASE_VERTICAL_HALF = 0.88;
const INNER_CORE_SCALE = 0.56;
const MAX_SHARDS_PER_SEG = 10;

interface SegmentRenderSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  innerMesh: THREE.Mesh;
  lastKey: string;
}

export class BloodRingBuilder {
  public readonly group = new THREE.Group();
  private readonly slots: SegmentRenderSlot[] = [];
  private readonly innerCoreMat: THREE.MeshStandardMaterial;
  private readonly shardInstanced: THREE.InstancedMesh;
  private readonly sectionCapMesh: THREE.Mesh;
  private readonly sectionCapMat: THREE.MeshPhysicalMaterial;
  private readonly highlightMesh: THREE.Mesh;

  private readonly textures: RingTextureSet;
  private readonly sunDirUniform = { value: new THREE.Vector3(1, 0, 0) };
  private readonly primePosUniform = { value: new THREE.Vector3(0, 0, 0) };

  public setSunAndPrime(sunDir: THREE.Vector3, primePos: THREE.Vector3): void {
    this.sunDirUniform.value.copy(sunDir).normalize();
    this.primePosUniform.value.copy(primePos);
  }

  constructor(textures: RingTextureSet, sunDir: THREE.Vector3) {
    this.textures = textures;
    this.sunDirUniform.value.copy(sunDir).normalize();
    const sharedSunUniform = this.sunDirUniform;
    const sharedPrimePosUniform = this.primePosUniform;

    // Shared opaque dense oxblood-obsidian core material suspended inside the clearish red ice
    this.innerCoreMat = new THREE.MeshStandardMaterial({
      color: 0x240206,
      roughness: 0.55,
      metalness: 0.1,
      envMapIntensity: 0.15,
    });

    // 72 independent coaxial dual-layer procedural segment meshes
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xb80e1e),
        map: textures.albedoMap,
        roughnessMap: textures.roughnessMap,
        bumpMap: textures.bumpMap,
        bumpScale: 0.1,
        normalMap: textures.normalMap,
        normalScale: new THREE.Vector2(1.3, 1.3),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
        roughness: 0.05,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.56,
        reflectivity: 1.0,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffffff),
        sheen: 0.65,
        sheenColor: new THREE.Color(0xe6293a),
        sheenRoughness: 0.3,
        envMapIntensity: 2.6,
        emissive: new THREE.Color(0x7a0b12),
        emissiveIntensity: 0,
      });

      mat.customProgramCacheKey = () => 'blood-ring-ice-v5';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSunDir = sharedSunUniform;
        shader.uniforms.uPrimePos = sharedPrimePosUniform;
        shader.uniforms.uPlanetRadius = { value: PLANET_RADIUS };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vRingWorldPos;`,
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
             vRingWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform vec3 uSunDir;
             uniform vec3 uPrimePos;
             uniform float uPlanetRadius;
             varying vec3 vRingWorldPos;`,
          )
          .replace(
            '#include <opaque_fragment>',
            `#include <opaque_fragment>
             vec3 brSunD = normalize(uSunDir);
             vec3 brRelPos = vRingWorldPos - uPrimePos;
             float brProj = dot(brRelPos, brSunD);
             vec3 brPerp = brRelPos - brSunD * brProj;
             float brUmbra = (brProj < 0.0) ? smoothstep(uPlanetRadius * 0.93, uPlanetRadius * 1.05, length(brPerp)) : 1.0;
             vec3 brViewD = normalize(cameraPosition - vRingWorldPos);
             float brNdotV = abs(dot(normalize(vNormal), brViewD));
             float brGrazing = 1.0 - brNdotV;
             float brForwardScatter = pow(max(0.0, dot(-brViewD, brSunD)), 5.0);
             float brRimRefract = pow(brGrazing, 3.2) * max(0.0, dot(normalize(vNormal), brSunD) * 0.5 + 0.5);
             gl_FragColor.a = mix(0.28, 0.82, pow(brGrazing, 2.0));
             vec3 brBeer = mix(vec3(1.0), vec3(0.45, 0.02, 0.05), pow(brGrazing, 1.5) * 0.8);
             vec3 brTransmitted = vec3(0.98, 0.09, 0.15) * (1.2 * brForwardScatter + 0.36 * brRimRefract) * brUmbra;
             gl_FragColor.rgb = gl_FragColor.rgb * brBeer * (0.06 + 0.94 * brUmbra) + brTransmitted;`,
          );
      };

      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.userData = { segmentIndex: i };

      const innerMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.innerCoreMat);
      innerMesh.castShadow = false;
      innerMesh.receiveShadow = false;
      innerMesh.renderOrder = 1;
      innerMesh.visible = false;

      this.group.add(innerMesh);
      this.group.add(mesh);
      this.slots.push({ mesh, material: mat, innerMesh, lastKey: '' });
    }

    // Loose orbital material shards (clearish ruby ice clots before spin-shaping)
    const shardGeo = new THREE.DodecahedronGeometry(0.15, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xd91c2e,
      transparent: true,
      opacity: 0.72,
      roughness: 0.14,
      metalness: 0.08,
      emissive: new THREE.Color(0x6e0d14),
      emissiveIntensity: 0.3,
    });
    this.shardInstanced = new THREE.InstancedMesh(
      shardGeo,
      shardMat,
      SEGMENT_COUNT * MAX_SHARDS_PER_SEG,
    );
    this.shardInstanced.count = 0;
    this.group.add(this.shardInstanced);

    // Sectional cutaway cap mesh (semi-translucent thick cut red glass)
    this.sectionCapMat = new THREE.MeshPhysicalMaterial({
      map: textures.sectionMap,
      transparent: true,
      opacity: 0.78,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.8,
      emissive: new THREE.Color(0x7a0b12),
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
    });
    this.sectionCapMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.sectionCapMat);
    this.sectionCapMesh.visible = false;
    this.group.add(this.sectionCapMesh);

    // Subtle selection indicator floating above the Blood Ring
    const hlGeo = new THREE.RingGeometry(
      RING_RADIUS - 0.95,
      RING_RADIUS + 0.95,
      8,
      1,
      0,
      (Math.PI * 2) / SEGMENT_COUNT,
    );
    hlGeo.rotateX(-Math.PI / 2);
    // Selection marker: a faint additive glow lying on the ring plane (it previously floated
    // 1.15 units above the ring as an opaque pink sector that read as a stray polygon).
    const hlMat = new THREE.MeshBasicMaterial({
      color: 0xff6e78,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.highlightMesh = new THREE.Mesh(hlGeo, hlMat);
    this.highlightMesh.position.y = 0.02;
    this.highlightMesh.visible = false;
    this.group.add(this.highlightMesh);
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return this.slots.filter((s) => s.mesh.visible).map((s) => s.mesh);
  }

  public update(
    segments: SegmentState[],
    ringRotationAngle: number,
    selectedSegmentIndex: number,
    sectionalMode: boolean,
    highlightEnabled: boolean,
  ): void {
    this.group.rotation.y = ringRotationAngle;

    const dummy = new THREE.Object3D();
    let shardCount = 0;

    this.sectionCapMesh.visible = false;

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const seg = segments[i];
      const slot = this.slots[i];

      const solidMass = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      const isSectionalTarget = sectionalMode && i === selectedSegmentIndex && solidMass > 0.5;

      // Thermal glow drops to 0 once cooled/stabilized
      const heatFactor = Math.max(0, 1 - seg.coolingState / 0.85);
      slot.material.emissiveIntensity = solidMass > 0.5 ? heatFactor * 0.42 : 0;

      const leftSeg = segments[(i - 1 + SEGMENT_COUNT) % SEGMENT_COUNT];
      const rightSeg = segments[(i + 1) % SEGMENT_COUNT];
      const leftSolid = leftSeg.shapedMass + leftSeg.connectedMass + leftSeg.stabilizedMass;
      const rightSolid = rightSeg.shapedMass + rightSeg.connectedMass + rightSeg.stabilizedMass;

      const qMass = Math.round((solidMass / seg.targetMass) * 40);
      const qLeft = Math.round((leftSolid / leftSeg.targetMass) * 20);
      const qRight = Math.round((rightSolid / rightSeg.targetMass) * 20);
      const qCov = Math.round(seg.coverage * 40);
      const qInt = Math.round(seg.integrity * 20);
      const key = `${qMass}_${qLeft}_${qRight}_${qCov}_${qInt}_${seg.seamLeftClosed ? 1 : 0}_${seg.seamRightClosed ? 1 : 0}_${isSectionalTarget ? 1 : 0}`;

      if (solidMass < 0.4 || seg.coverage < 0.02) {
        slot.mesh.visible = false;
        slot.innerMesh.visible = false;
        slot.lastKey = 'empty';
      } else {
        slot.mesh.visible = true;
        const showInner = solidMass >= seg.targetMass * 0.25 && !isSectionalTarget;
        slot.innerMesh.visible = showInner;

        if (slot.lastKey !== key) {
          slot.lastKey = key;
          const nextOuter = this.buildSegmentGeometry(seg, leftSeg, rightSeg, isSectionalTarget, 1.0);
          slot.mesh.geometry.dispose();
          slot.mesh.geometry = nextOuter;

          if (showInner) {
            const nextInner = this.buildSegmentGeometry(seg, leftSeg, rightSeg, false, INNER_CORE_SCALE);
            slot.innerMesh.geometry.dispose();
            slot.innerMesh.geometry = nextInner;
          }
        }
      }

      if (isSectionalTarget) {
        const cutGeo = this.buildSectionCapGeometry(seg);
        this.sectionCapMesh.geometry.dispose();
        this.sectionCapMesh.geometry = cutGeo;
        this.sectionCapMesh.visible = true;
        const coreHeat = Math.max(0, 1 - seg.coreCooling / 0.9);
        this.sectionCapMat.emissiveIntensity = coreHeat * 0.65;
      }

      // Loose orbital shards proportional to seg.looseMass
      if (seg.looseMass > 0.25) {
        const ratio = Math.min(1.2, seg.looseMass / (seg.targetMass * 0.45));
        const numShards = Math.max(
          1,
          Math.min(MAX_SHARDS_PER_SEG, Math.round(ratio * MAX_SHARDS_PER_SEG)),
        );
        for (let k = 0; k < numShards; k++) {
          const h1 = hash1D(i * 101 + k, 881);
          const h2 = hash1D(i * 101 + k, 991);
          const h3 = hash1D(i * 101 + k, 443);

          const ang = seg.angleStart + (seg.angleEnd - seg.angleStart) * h1;
          const r = RING_RADIUS + (h2 - 0.5) * 1.8;
          const y = (h3 - 0.5) * 1.6;
          const s = 0.55 + h1 * 0.95;

          dummy.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
          dummy.rotation.set(h1 * Math.PI, h2 * Math.PI, h3 * Math.PI);
          dummy.scale.set(s, s * 0.85, s * 1.25);
          dummy.updateMatrix();
          this.shardInstanced.setMatrixAt(shardCount++, dummy.matrix);
        }
      }
    }

    this.shardInstanced.count = shardCount;
    this.shardInstanced.instanceMatrix.needsUpdate = true;

    if (highlightEnabled && selectedSegmentIndex >= 0 && selectedSegmentIndex < SEGMENT_COUNT) {
      const selSeg = segments[selectedSegmentIndex];
      this.highlightMesh.visible = true;
      this.highlightMesh.rotation.y = -selSeg.angleStart;
    } else {
      this.highlightMesh.visible = false;
    }
  }

  private computeCrossSectionPoint(
    seg: SegmentState,
    k: number,
    scaleR: number,
    scaleY: number,
    jaggedFactor: number,
    ringIdx: number,
  ): { dr: number; dy: number } {
    const theta = (k / CROSS_SECTION_POINTS) * Math.PI * 2;
    // Taut faceted modulation (0.88..1.12) rather than lumpy worm
    const normNoise = (seg.profile.ridgeNoise[k] - 0.72) / 0.56;
    const ridge = 0.88 + Math.max(0, Math.min(1, normNoise)) * 0.24;
    const jag =
      jaggedFactor > 0
        ? (hash1D(seg.profile.fractureSeed + k * 13 + ringIdx, 557) - 0.5) * jaggedFactor
        : 0;

    const dr =
      Math.cos(theta) * BASE_RADIAL_HALF * seg.profile.widthFactor * scaleR * ridge + jag * 0.16;
    const dy =
      Math.sin(theta) * BASE_VERTICAL_HALF * seg.profile.thicknessFactor * scaleY * ridge +
      seg.profile.asymmetry * 0.08 * Math.cos(theta) +
      jag * 0.14;
    return { dr, dy };
  }

  private buildSegmentGeometry(
    seg: SegmentState,
    leftSeg: SegmentState,
    rightSeg: SegmentState,
    isSectionalTarget: boolean,
    radialThicknessMultiplier: number,
  ): THREE.BufferGeometry {
    const solidMass = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
    const massScale =
      Math.max(0.28, Math.min(1.1, Math.sqrt(solidMass / seg.targetMass))) *
      radialThicknessMultiplier;
    const leftSolid = leftSeg.shapedMass + leftSeg.connectedMass + leftSeg.stabilizedMass;
    const leftMassScale =
      Math.max(0.28, Math.min(1.1, Math.sqrt(leftSolid / leftSeg.targetMass))) *
      radialThicknessMultiplier;
    const rightSolid = rightSeg.shapedMass + rightSeg.connectedMass + rightSeg.stabilizedMass;
    const rightMassScale =
      Math.max(0.28, Math.min(1.1, Math.sqrt(rightSolid / rightSeg.targetMass))) *
      radialThicknessMultiplier;
    const span = seg.angleEnd - seg.angleStart;

    const cov = isSectionalTarget
      ? Math.min(0.5, seg.coverage)
      : Math.max(0.08, Math.min(1, seg.coverage));
    let startAng = seg.angleStart;
    let endAng = seg.angleEnd;

    if (isSectionalTarget) {
      startAng = seg.angleStart;
      endAng = seg.angleStart + span * 0.5;
    } else if (seg.seamLeftClosed && !seg.seamRightClosed) {
      startAng = seg.angleStart;
      endAng = seg.angleStart + span * cov;
    } else if (!seg.seamLeftClosed && seg.seamRightClosed) {
      endAng = seg.angleEnd;
      startAng = seg.angleEnd - span * cov;
    } else if (!seg.seamLeftClosed && !seg.seamRightClosed) {
      const mid = (seg.angleStart + seg.angleEnd) * 0.5;
      startAng = mid - span * cov * 0.5;
      endAng = mid + span * cov * 0.5;
    }

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const ringCount = RINGS_PER_SEGMENT + 1;
    const ptsPerRing = CROSS_SECTION_POINTS + 1;

    for (let r = 0; r < ringCount; r++) {
      const t = r / RINGS_PER_SEGMENT;
      const ang = startAng + (endAng - startAng) * t;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);

      let endScale = 1.0;
      let jagged = 0.0;
      if (r === 0 && !seg.seamLeftClosed) {
        endScale = 0.78;
        jagged = 0.45;
      } else if (r === RINGS_PER_SEGMENT && !seg.seamRightClosed && !isSectionalTarget) {
        endScale = 0.78;
        jagged = 0.45;
      }

      for (let k = 0; k <= CROSS_SECTION_POINTS; k++) {
        const kk = k % CROSS_SECTION_POINTS;
        let pt = this.computeCrossSectionPoint(
          seg,
          kk,
          massScale * endScale,
          massScale * endScale,
          jagged,
          r,
        );
        if (r === 0 && seg.seamLeftClosed) {
          const lp = this.computeCrossSectionPoint(
            leftSeg,
            kk,
            leftMassScale,
            leftMassScale,
            0,
            RINGS_PER_SEGMENT,
          );
          pt = { dr: (pt.dr + lp.dr) * 0.5, dy: (pt.dy + lp.dy) * 0.5 };
        } else if (r === RINGS_PER_SEGMENT && seg.seamRightClosed && !isSectionalTarget) {
          const rp = this.computeCrossSectionPoint(rightSeg, kk, rightMassScale, rightMassScale, 0, 0);
          pt = { dr: (pt.dr + rp.dr) * 0.5, dy: (pt.dy + rp.dy) * 0.5 };
        }
        const rad = RING_RADIUS + pt.dr;
        positions.push(cosA * rad, pt.dy, sinA * rad);
        uvs.push((seg.index + t) * 0.25, k / CROSS_SECTION_POINTS);
      }
    }

    for (let r = 0; r < RINGS_PER_SEGMENT; r++) {
      for (let k = 0; k < CROSS_SECTION_POINTS; k++) {
        const a = r * ptsPerRing + k;
        const b = (r + 1) * ptsPerRing + k;
        const c = (r + 1) * ptsPerRing + (k + 1);
        const d = r * ptsPerRing + (k + 1);

        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    const addCap = (ringIdx: number, flip: boolean) => {
      const centerIdx = positions.length / 3;
      const ang = ringIdx === 0 ? startAng : endAng;
      positions.push(Math.cos(ang) * RING_RADIUS, 0, Math.sin(ang) * RING_RADIUS);
      uvs.push(0.5, 0.5);

      const base = ringIdx * ptsPerRing;
      for (let k = 0; k < CROSS_SECTION_POINTS; k++) {
        if (flip) {
          indices.push(centerIdx, base + k + 1, base + k);
        } else {
          indices.push(centerIdx, base + k, base + k + 1);
        }
      }
    };

    if (!seg.seamLeftClosed) addCap(0, true);
    if (!seg.seamRightClosed && !isSectionalTarget) addCap(RINGS_PER_SEGMENT, false);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildSectionCapGeometry(seg: SegmentState): THREE.BufferGeometry {
    const solidMass = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
    const massScale = Math.max(0.28, Math.min(1.1, Math.sqrt(solidMass / seg.targetMass)));
    const cutAng = seg.angleStart + (seg.angleEnd - seg.angleStart) * 0.5;
    const cosA = Math.cos(cutAng);
    const sinA = Math.sin(cutAng);

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    positions.push(cosA * RING_RADIUS, 0, sinA * RING_RADIUS);
    uvs.push(0.5, 0.5);

    for (let k = 0; k <= CROSS_SECTION_POINTS; k++) {
      const kk = k % CROSS_SECTION_POINTS;
      const theta = (kk / CROSS_SECTION_POINTS) * Math.PI * 2;
      const { dr, dy } = this.computeCrossSectionPoint(seg, kk, massScale, massScale, 0, 0);
      const rad = RING_RADIUS + dr;
      positions.push(cosA * rad, dy, sinA * rad);
      uvs.push(0.5 + Math.cos(theta) * 0.48, 0.5 + Math.sin(theta) * 0.48);
    }

    for (let k = 1; k <= CROSS_SECTION_POINTS; k++) {
      indices.push(0, k, k + 1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  public dispose(): void {
    for (const slot of this.slots) {
      slot.mesh.geometry.dispose();
      slot.material.dispose();
      slot.innerMesh.geometry.dispose();
    }
    this.innerCoreMat.dispose();
    this.shardInstanced.geometry.dispose();
    (this.shardInstanced.material as THREE.Material).dispose();
    this.sectionCapMesh.geometry.dispose();
    this.sectionCapMat.dispose();
    this.highlightMesh.geometry.dispose();
    (this.highlightMesh.material as THREE.Material).dispose();
    this.textures.albedoMap.dispose();
    this.textures.roughnessMap.dispose();
    this.textures.bumpMap.dispose();
    this.textures.normalMap.dispose();
    this.textures.sectionMap.dispose();
  }
}
